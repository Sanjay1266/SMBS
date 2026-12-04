const express = require('express');
const { runInTransaction } = require('../db');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function generateInvoiceNo(db) {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const countToday = db
    .prepare("SELECT COUNT(*) AS count FROM sales WHERE invoice_no LIKE ?")
    .get(`INV-${datePart}-%`).count;
  const seq = String(countToday + 1).padStart(3, '0');
  const randomSuffix = Math.floor(10 + Math.random() * 90);
  return `INV-${datePart}-${seq}-${randomSuffix}`;
}

function createSalesRouter(db) {
  const router = express.Router();

  router.get('/sales', (req, res) => {
    const method = String(req.query.payment_method || '').trim().toUpperCase();
    const customerId = req.query.customer_id ? Number(req.query.customer_id) : null;
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));

    const clauses = [];
    const params = [];

    if (method && method !== 'ALL') {
      clauses.push('s.payment_method = ?');
      params.push(method);
    }
    if (customerId) {
      clauses.push('s.customer_id = ?');
      params.push(customerId);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const sales = db
      .prepare(`
        SELECT s.*, c.name AS customer_name, c.phone AS customer_phone
        FROM sales s
        LEFT JOIN customers c ON c.id = s.customer_id
        ${whereSql}
        ORDER BY s.created_at DESC, s.id DESC
        LIMIT ?
      `)
      .all(...params, limit);

    const itemStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC');
    const enriched = sales.map((s) => ({
      ...s,
      items: itemStmt.all(s.id),
    }));

    return res.json({ sales: enriched });
  });

  router.get('/sales/:id', (req, res) => {
    const id = Number(req.params.id);
    const sale = db
      .prepare(`
        SELECT s.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address, c.balance_due AS customer_balance_due
        FROM sales s
        LEFT JOIN customers c ON c.id = s.customer_id
        WHERE s.id = ?
      `)
      .get(id);

    if (!sale) return res.status(404).json({ error: 'Sale invoice not found.' });

    const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC').all(id);
    const settings = db.prepare('SELECT * FROM shop_settings WHERE id = 1').get();

    return res.json({ sale: { ...sale, items }, settings });
  });

  router.post('/sales', (req, res) => {
    const body = req.body || {};
    const itemsInput = Array.isArray(body.items) ? body.items : [];
    const customerId = body.customer_id ? Number(body.customer_id) : null;
    const paymentMethod = String(body.payment_method || 'CASH').toUpperCase();
    const discountAmount = Math.max(0, round2(body.discount_amount ?? 0));
    const notes = String(body.notes || '').trim();

    if (itemsInput.length === 0) {
      return res.status(400).json({ error: 'Add at least one item to complete the sale.' });
    }

    if (!['CASH', 'GPAY', 'CREDIT', 'PARTIAL_CASH', 'PARTIAL_GPAY'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Invalid payment method.' });
    }

    try {
      const created = runInTransaction(db, () => {
        let customer = null;
        if (customerId !== null) {
          customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
          if (!customer) {
            const err = new Error('Selected customer not found.');
            err.status = 404;
            throw err;
          }
        }

        // Aggregate requested quantities per product so stock validation handles duplicate lines safely.
        const requestedQtyByProduct = new Map();
        const preparedItems = [];
        let subtotal = 0;

        for (const rawItem of itemsInput) {
          const productId = Number(rawItem.product_id);
          const qty = round2(rawItem.qty ?? 0);
          if (!productId || !Number.isFinite(qty) || qty <= 0) {
            const err = new Error('Each item must have a valid product and positive quantity.');
            err.status = 400;
            throw err;
          }

          const product = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(productId);
          if (!product) {
            const err = new Error(`Product #${productId} not found or inactive.`);
            err.status = 404;
            throw err;
          }

          const nextTotalRequested = round2((requestedQtyByProduct.get(productId) || 0) + qty);
          if (nextTotalRequested > round2(product.stock_qty)) {
            const err = new Error(
              `Insufficient stock for ${product.name}. Available: ${product.stock_qty} ${product.unit}, requested: ${nextTotalRequested}.`
            );
            err.status = 400;
            throw err;
          }
          requestedQtyByProduct.set(productId, nextTotalRequested);

          // Allow admin to edit the unit price during billing while preserving the fixed selling_price for audit.
          const soldPrice =
            rawItem.sold_price !== undefined && rawItem.sold_price !== null && rawItem.sold_price !== ''
              ? round2(rawItem.sold_price)
              : round2(product.selling_price);

          if (!Number.isFinite(soldPrice) || soldPrice < 0) {
            const err = new Error(`Invalid selling price for ${product.name}.`);
            err.status = 400;
            throw err;
          }

          const lineTotal = round2(qty * soldPrice);
          subtotal = round2(subtotal + lineTotal);

          preparedItems.push({
            product,
            qty,
            fixedPrice: round2(product.selling_price),
            soldPrice,
            lineTotal,
          });
        }

        const effectiveDiscount = Math.min(discountAmount, subtotal);
        const totalAmount = Math.max(0, round2(subtotal - effectiveDiscount));

        let cashPaid = 0;
        let gpayPaid = 0;
        let paidAmount = 0;
        let creditAmount = 0;

        if (paymentMethod === 'CASH') {
          cashPaid = totalAmount;
          paidAmount = totalAmount;
        } else if (paymentMethod === 'GPAY') {
          gpayPaid = totalAmount;
          paidAmount = totalAmount;
        } else if (paymentMethod === 'CREDIT') {
          creditAmount = totalAmount;
        } else if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
          const partialPaid = round2(body.paid_amount ?? 0);
          if (!Number.isFinite(partialPaid) || partialPaid < 0 || partialPaid > totalAmount) {
            const err = new Error('Partial payment amount must be between 0 and bill total.');
            err.status = 400;
            throw err;
          }
          paidAmount = partialPaid;
          creditAmount = round2(totalAmount - partialPaid);
          if (paymentMethod === 'PARTIAL_CASH') {
            cashPaid = partialPaid;
          } else {
            gpayPaid = partialPaid;
          }
        }

        if (creditAmount > 0 && !customer) {
          const err = new Error('Please select or create a customer to record unpaid/credit balance.');
          err.status = 400;
          throw err;
        }

        const invoiceNo = generateInvoiceNo(db);
        const saleInfo = db
          .prepare(`
            INSERT INTO sales (
              invoice_no, customer_id, subtotal, discount_amount, total_amount,
              payment_method, cash_paid, gpay_paid, paid_amount, credit_amount, notes, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            invoiceNo,
            customer ? customer.id : null,
            subtotal,
            effectiveDiscount,
            totalAmount,
            paymentMethod,
            cashPaid,
            gpayPaid,
            paidAmount,
            creditAmount,
            notes,
            req.admin.id
          );

        const saleId = Number(saleInfo.lastInsertRowid);

        const insertItem = db.prepare(`
          INSERT INTO sale_items (
            sale_id, product_id, product_name, unit, qty, fixed_price, sold_price, line_total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const updateStock = db.prepare(`
          UPDATE products
          SET stock_qty = ROUND(stock_qty - ?, 2), updated_at = datetime('now')
          WHERE id = ?
        `);
        const insertMovement = db.prepare(`
          INSERT INTO stock_movements (
            product_id, movement_type, qty_change, qty_after, unit_cost,
            reference_type, reference_id, supplier_or_note, created_by
          ) VALUES (?, 'OUT', ?, ?, ?, 'SALE', ?, ?, ?)
        `);

        for (const item of preparedItems) {
          insertItem.run(
            saleId,
            item.product.id,
            item.product.name,
            item.product.unit,
            item.qty,
            item.fixedPrice,
            item.soldPrice,
            item.lineTotal
          );

          updateStock.run(item.qty, item.product.id);
          const refreshed = db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(item.product.id);

          insertMovement.run(
            item.product.id,
            -item.qty,
            refreshed.stock_qty,
            item.product.cost_price,
            saleId,
            `Sold via ${invoiceNo}${customer ? ` to ${customer.name}` : ' (Walk-in)'}`,
            req.admin.id
          );
        }

        if (customer) {
          db.prepare(`
            UPDATE customers
            SET balance_due = ROUND(balance_due + ?, 2),
                total_purchased = ROUND(total_purchased + ?, 2),
                total_paid = ROUND(total_paid + ?, 2),
                last_purchase_at = datetime('now'),
                updated_at = datetime('now')
            WHERE id = ?
          `).run(creditAmount, totalAmount, paidAmount, customer.id);
        }

        const sale = db
          .prepare(`
            SELECT s.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address, c.balance_due AS customer_balance_due
            FROM sales s
            LEFT JOIN customers c ON c.id = s.customer_id
            WHERE s.id = ?
          `)
          .get(saleId);
        const saleItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);

        return { ...sale, items: saleItems };
      });

      return res.status(201).json({ sale: created });
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = { createSalesRouter };
