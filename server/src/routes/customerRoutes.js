const express = require('express');
const { runInTransaction } = require('../db');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function createCustomerRouter(db) {
  const router = express.Router();

  router.get('/customers', (req, res) => {
    const search = String(req.query.search || '').trim();
    const onlyWithBalance = req.query.onlyWithBalance === '1' || req.query.onlyWithBalance === 'true';

    const clauses = [];
    const params = [];

    if (search) {
      clauses.push('(c.name LIKE ? OR c.phone LIKE ? OR c.address LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    if (onlyWithBalance) {
      clauses.push('c.balance_due > 0');
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const customers = db
      .prepare(`
        SELECT
          c.*,
          (
            SELECT s.id FROM sales s
            WHERE s.customer_id = c.id
            ORDER BY s.created_at DESC, s.id DESC
            LIMIT 1
          ) AS last_sale_id,
          (
            SELECT s.invoice_no FROM sales s
            WHERE s.customer_id = c.id
            ORDER BY s.created_at DESC, s.id DESC
            LIMIT 1
          ) AS last_invoice_no,
          (
            SELECT s.total_amount FROM sales s
            WHERE s.customer_id = c.id
            ORDER BY s.created_at DESC, s.id DESC
            LIMIT 1
          ) AS last_sale_total,
          (
            SELECT GROUP_CONCAT(si.product_name || ' (' || si.qty || ' ' || si.unit || ')', ', ')
            FROM sale_items si
            WHERE si.sale_id = (
              SELECT s2.id FROM sales s2
              WHERE s2.customer_id = c.id
              ORDER BY s2.created_at DESC, s2.id DESC
              LIMIT 1
            )
          ) AS last_items_summary
        FROM customers c
        ${whereSql}
        ORDER BY c.balance_due DESC, c.name COLLATE NOCASE ASC
      `)
      .all(...params);

    return res.json({ customers });
  });

  router.post('/customers', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const address = String(req.body?.address || '').trim();
    const notes = String(req.body?.notes || '').trim();

    if (!name) return res.status(400).json({ error: 'Customer name is required.' });
    if (!phone) return res.status(400).json({ error: 'Customer phone number is required.' });

    const duplicate = db.prepare('SELECT id, name FROM customers WHERE phone = ?').get(phone);
    if (duplicate) {
      return res.status(409).json({
        error: `Phone number ${phone} is already registered to ${duplicate.name}.`,
      });
    }

    const info = db
      .prepare('INSERT INTO customers (name, phone, address, notes) VALUES (?, ?, ?, ?)')
      .run(name, phone, address, notes);

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(info.lastInsertRowid));
    return res.status(201).json({ customer });
  });

  router.get('/customers/:id', (req, res) => {
    const id = Number(req.params.id);
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const sales = db
      .prepare('SELECT * FROM sales WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100')
      .all(id);

    const itemStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC');
    const enrichedSales = sales.map((sale) => ({
      ...sale,
      items: itemStmt.all(sale.id),
    }));

    const lastPurchase = enrichedSales.length > 0 ? enrichedSales[0] : null;

    const payments = db
      .prepare('SELECT * FROM customer_payments WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100')
      .all(id);

    return res.json({
      customer,
      lastPurchase,
      sales: enrichedSales,
      payments,
    });
  });

  router.put('/customers/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Customer not found.' });

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : existing.phone;
    const address = req.body?.address !== undefined ? String(req.body.address).trim() : existing.address;
    const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() : existing.notes;

    if (!name) return res.status(400).json({ error: 'Customer name is required.' });
    if (!phone) return res.status(400).json({ error: 'Customer phone number is required.' });

    const duplicate = db.prepare('SELECT id, name FROM customers WHERE phone = ? AND id != ?').get(phone, id);
    if (duplicate) {
      return res.status(409).json({
        error: `Phone number ${phone} is already registered to ${duplicate.name}.`,
      });
    }

    db.prepare(`
      UPDATE customers
      SET name = ?, phone = ?, address = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(name, phone, address, notes, id);

    const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    return res.json({ customer: updated });
  });

  router.post('/customers/:id/pay', (req, res) => {
    const id = Number(req.params.id);
    const paymentMethod = String(req.body?.payment_method || 'CASH').toUpperCase();
    const settleFull = req.body?.settle_full !== false;
    const requestedAmount = req.body?.amount !== undefined ? round2(req.body.amount) : null;
    const note = String(req.body?.note || '').trim();

    if (!['CASH', 'GPAY'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Payment method must be CASH or GPAY.' });
    }

    try {
      const result = runInTransaction(db, () => {
        const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
        if (!customer) {
          const err = new Error('Customer not found.');
          err.status = 404;
          throw err;
        }
        if (customer.balance_due <= 0) {
          const err = new Error('Customer has no remaining balance to pay.');
          err.status = 400;
          throw err;
        }

        const payAmount = settleFull || requestedAmount === null ? round2(customer.balance_due) : requestedAmount;
        if (!Number.isFinite(payAmount) || payAmount <= 0) {
          const err = new Error('Payment amount must be greater than zero.');
          err.status = 400;
          throw err;
        }
        if (payAmount > round2(customer.balance_due + 0.01)) {
          const err = new Error(`Payment amount cannot exceed remaining balance (${customer.balance_due}).`);
          err.status = 400;
          throw err;
        }

        const effectivePay = Math.min(payAmount, round2(customer.balance_due));
        const nextBalance = Math.max(0, round2(customer.balance_due - effectivePay));
        const isFullSettlement = nextBalance === 0 ? 1 : 0;

        db.prepare(`
          UPDATE customers
          SET balance_due = ?,
              total_paid = ROUND(total_paid + ?, 2),
              updated_at = datetime('now')
          WHERE id = ?
        `).run(nextBalance, effectivePay, id);

        const payInfo = db
          .prepare(`
            INSERT INTO customer_payments (
              customer_id, amount, payment_method, is_full_settlement, note, created_by
            ) VALUES (?, ?, ?, ?, ?, ?)
          `)
          .run(
            id,
            effectivePay,
            paymentMethod,
            isFullSettlement,
            note || (isFullSettlement ? `Full balance cleared in single attempt via ${paymentMethod}` : `Partial payment via ${paymentMethod}`),
            req.admin.id
          );

        return {
          customer: db.prepare('SELECT * FROM customers WHERE id = ?').get(id),
          payment: db.prepare('SELECT * FROM customer_payments WHERE id = ?').get(Number(payInfo.lastInsertRowid)),
        };
      });

      return res.json(result);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = { createCustomerRouter };
