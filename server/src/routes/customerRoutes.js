const express = require('express');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function normalizeText(val) {
  return String(val || '').trim().replace(/\s+/g, ' ');
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

function normalizeAadhaar(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return null;
  return digits;
}

function normalizeFarmerId(raw) {
  const cleaned = String(raw || '').trim().replace(/\s+/g, '').toUpperCase();
  if (!cleaned) return null;
  return cleaned;
}

function validateCustomerInput(body, existing = null) {
  const name =
    body.name !== undefined
      ? normalizeText(body.name)
      : existing
      ? existing.name
      : '';
  const phone =
    body.phone !== undefined
      ? normalizePhone(body.phone)
      : existing
      ? normalizePhone(existing.phone)
      : '';
  const aadhaarNumber =
    body.aadhaar_number !== undefined
      ? normalizeAadhaar(body.aadhaar_number)
      : existing
      ? existing.aadhaar_number || null
      : null;
  const farmerId =
    body.farmer_id !== undefined
      ? normalizeFarmerId(body.farmer_id)
      : existing
      ? existing.farmer_id || null
      : null;
  const address =
    body.address !== undefined
      ? normalizeText(body.address)
      : existing
      ? existing.address || ''
      : '';
  const notes =
    body.notes !== undefined
      ? normalizeText(body.notes)
      : existing
      ? existing.notes || ''
      : '';

  if (!name || name.length < 2) {
    return { error: 'Customer name must be at least 2 characters.' };
  }
  if (!phone || !/^[6-9]\d{9}$/.test(phone) || /^(\d)\1{9}$/.test(phone)) {
    return { error: 'Enter a valid 10-digit mobile number starting with 6–9.' };
  }
  if (aadhaarNumber !== null) {
    if (!/^\d{12}$/.test(aadhaarNumber) || /^(\d)\1{11}$/.test(aadhaarNumber)) {
      return { error: 'Aadhaar card number must be a valid 12-digit number.' };
    }
  }
  if (farmerId !== null) {
    if (!/^[A-Z0-9/_-]{3,32}$/.test(farmerId)) {
      return {
        error: 'Farmer ID must be 3–32 characters (letters, numbers, -, _, or /).',
      };
    }
  }

  return {
    data: { name, phone, aadhaarNumber, farmerId, address, notes },
  };
}

function normalizeCustomer(c) {
  if (!c) return c;
  return {
    ...c,
    id: Number(c.id),
    aadhaar_number: c.aadhaar_number || null,
    farmer_id: c.farmer_id || null,
    balance_due: Number(c.balance_due),
    bana_credit: Number(c.bana_credit || 0),
    total_purchased: Number(c.total_purchased),
    total_paid: Number(c.total_paid),
    last_sale_id: c.last_sale_id !== null && c.last_sale_id !== undefined ? Number(c.last_sale_id) : null,
    last_sale_total:
      c.last_sale_total !== null && c.last_sale_total !== undefined ? Number(c.last_sale_total) : null,
  };
}

function normalizeSale(s) {
  if (!s) return s;
  return {
    ...s,
    id: Number(s.id),
    customer_id: s.customer_id !== null && s.customer_id !== undefined ? Number(s.customer_id) : null,
    subtotal: Number(s.subtotal),
    discount_amount: Number(s.discount_amount),
    total_amount: Number(s.total_amount),
    cash_paid: Number(s.cash_paid),
    gpay_paid: Number(s.gpay_paid),
    paid_amount: Number(s.paid_amount),
    credit_amount: Number(s.credit_amount),
  };
}

async function findCustomerConflict(db, { phone, aadhaarNumber, farmerId }, excludeId = null) {
  const idGuard = excludeId !== null ? ' AND id != ?' : '';
  const idParams = excludeId !== null ? [excludeId] : [];

  const phoneMatch = await db.get(
    `SELECT id, name, phone, aadhaar_number, farmer_id, balance_due, bana_credit
     FROM customers WHERE phone = ?${idGuard}`,
    phone,
    ...idParams
  );
  if (phoneMatch) {
    return {
      duplicateField: 'phone',
      error: `Phone number ${phone} is already registered to ${phoneMatch.name}.`,
      existingCustomer: normalizeCustomer({
        ...phoneMatch,
        total_purchased: 0,
        total_paid: 0,
      }),
    };
  }

  if (aadhaarNumber) {
    const aadhaarMatch = await db.get(
      `SELECT id, name, phone, aadhaar_number, farmer_id, balance_due, bana_credit
       FROM customers WHERE aadhaar_number = ?${idGuard}`,
      aadhaarNumber,
      ...idParams
    );
    if (aadhaarMatch) {
      return {
        duplicateField: 'aadhaar_number',
        error: `Aadhaar number is already registered to ${aadhaarMatch.name} (${aadhaarMatch.phone}).`,
        existingCustomer: normalizeCustomer({
          ...aadhaarMatch,
          total_purchased: 0,
          total_paid: 0,
        }),
      };
    }
  }

  if (farmerId) {
    const farmerMatch = await db.get(
      `SELECT id, name, phone, aadhaar_number, farmer_id, balance_due, bana_credit
       FROM customers WHERE farmer_id = ?${idGuard}`,
      farmerId,
      ...idParams
    );
    if (farmerMatch) {
      return {
        duplicateField: 'farmer_id',
        error: `Farmer ID ${farmerId} is already registered to ${farmerMatch.name} (${farmerMatch.phone}).`,
        existingCustomer: normalizeCustomer({
          ...farmerMatch,
          total_purchased: 0,
          total_paid: 0,
        }),
      };
    }
  }

  return null;
}

function createCustomerRouter(db) {
  const router = express.Router();
  const isPg = db.dialect === 'postgres';
  const likeOp = isPg ? 'ILIKE' : 'LIKE';
  const orderName = isPg ? 'LOWER(name) ASC' : 'name COLLATE NOCASE ASC';
  const orderCName = isPg ? 'LOWER(c.name) ASC' : 'c.name COLLATE NOCASE ASC';
  const aggExpr = isPg
    ? "STRING_AGG(si.product_name || ' (' || si.qty || ' ' || si.unit || ')', ', ')"
    : "GROUP_CONCAT(si.product_name || ' (' || si.qty || ' ' || si.unit || ')', ', ')";

  router.get('/customers/match', async (req, res) => {
    const rawPhone = normalizePhone(req.query.phone || '');
    const rawName = normalizeText(req.query.name || '');
    const rawAadhaar = normalizeAadhaar(req.query.aadhaar || '');
    const rawFarmerId = normalizeFarmerId(req.query.farmer_id || '');

    const matchesById = new Map();
    function addMatches(rows, reason) {
      for (const row of rows) {
        const id = Number(row.id);
        if (!matchesById.has(id)) {
          matchesById.set(id, {
            id,
            name: row.name,
            phone: row.phone,
            aadhaar_number: row.aadhaar_number || null,
            farmer_id: row.farmer_id || null,
            address: row.address || '',
            balance_due: Number(row.balance_due),
            bana_credit: Number(row.bana_credit || 0),
            match_reason: reason,
          });
        }
      }
    }

    if (rawPhone.length >= 3) {
      const exactPhone = await db.all(
        'SELECT id, name, phone, aadhaar_number, farmer_id, address, balance_due, bana_credit FROM customers WHERE phone = ? LIMIT 5',
        rawPhone
      );
      addMatches(exactPhone, 'Exact Phone');

      const partialPhone = await db.all(
        `SELECT id, name, phone, aadhaar_number, farmer_id, address, balance_due, bana_credit
         FROM customers WHERE phone ${likeOp} ? ORDER BY balance_due DESC, ${orderName} LIMIT 6`,
        `%${rawPhone}%`
      );
      addMatches(partialPhone, 'Phone Match');
    }

    if (rawAadhaar && rawAadhaar.length >= 4) {
      const aadhaarRows = await db.all(
        `SELECT id, name, phone, aadhaar_number, farmer_id, address, balance_due, bana_credit
         FROM customers WHERE aadhaar_number ${likeOp} ? LIMIT 5`,
        `%${rawAadhaar}%`
      );
      addMatches(aadhaarRows, 'Aadhaar Match');
    }

    if (rawFarmerId && rawFarmerId.length >= 2) {
      const farmerRows = await db.all(
        `SELECT id, name, phone, aadhaar_number, farmer_id, address, balance_due, bana_credit
         FROM customers WHERE farmer_id ${likeOp} ? LIMIT 5`,
        `%${rawFarmerId}%`
      );
      addMatches(farmerRows, 'Farmer ID Match');
    }

    if (rawName.length >= 2) {
      const exactName = await db.all(
        `SELECT id, name, phone, aadhaar_number, farmer_id, address, balance_due, bana_credit
         FROM customers WHERE LOWER(name) = LOWER(?) LIMIT 5`,
        rawName
      );
      addMatches(exactName, 'Same Name');

      const similarName = await db.all(
        `SELECT id, name, phone, aadhaar_number, farmer_id, address, balance_due, bana_credit
         FROM customers WHERE name ${likeOp} ? ORDER BY balance_due DESC, ${orderName} LIMIT 6`,
        `%${rawName}%`
      );
      addMatches(similarName, 'Similar Name');
    }

    return res.json({ matches: Array.from(matchesById.values()).slice(0, 8) });
  });

  router.get('/customers/suggest', async (req, res) => {
    const q = normalizeText(req.query.q || '');
    const limit = Math.min(20, Math.max(1, Number(req.query.limit || 8)));

    const clauses = [];
    const params = [];

    if (q) {
      clauses.push(
        `(name ${likeOp} ? OR phone ${likeOp} ? OR address ${likeOp} ? OR COALESCE(aadhaar_number, '') ${likeOp} ? OR COALESCE(farmer_id, '') ${likeOp} ?)`
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const prefix = `${q}%`;
    const orderSql = q
      ? `ORDER BY CASE WHEN name ${likeOp} ? THEN 0 WHEN phone ${likeOp} ? THEN 1 WHEN COALESCE(farmer_id, '') ${likeOp} ? THEN 2 ELSE 3 END, balance_due DESC, ${orderName}`
      : `ORDER BY balance_due DESC, ${orderName}`;
    const orderParams = q ? [prefix, prefix, prefix] : [];

    const rows = await db.all(
      `SELECT id, name, phone, aadhaar_number, farmer_id, address, balance_due, bana_credit
       FROM customers
       ${whereSql}
       ${orderSql}
       LIMIT ?`,
      ...params,
      ...orderParams,
      limit
    );

    return res.json({
      suggestions: rows.map((r) => ({
        ...r,
        id: Number(r.id),
        aadhaar_number: r.aadhaar_number || null,
        farmer_id: r.farmer_id || null,
        balance_due: Number(r.balance_due),
        bana_credit: Number(r.bana_credit || 0),
      })),
    });
  });

  router.get('/customers', async (req, res) => {
    const search = normalizeText(req.query.search || '');
    const onlyWithBalance = req.query.onlyWithBalance === '1' || req.query.onlyWithBalance === 'true';
    const onlyWithBanaCredit =
      req.query.onlyWithBanaCredit === '1' || req.query.onlyWithBanaCredit === 'true';

    const clauses = [];
    const params = [];

    if (search) {
      clauses.push(
        `(c.name ${likeOp} ? OR c.phone ${likeOp} ? OR c.address ${likeOp} ? OR COALESCE(c.aadhaar_number, '') ${likeOp} ? OR COALESCE(c.farmer_id, '') ${likeOp} ?)`
      );
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }
    if (onlyWithBalance) {
      clauses.push('c.balance_due > 0');
    }
    if (onlyWithBanaCredit) {
      clauses.push('c.bana_credit > 0');
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const customers = await db.all(
      `SELECT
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
           SELECT ${aggExpr}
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
       ORDER BY c.balance_due DESC, ${orderCName}`,
      ...params
    );

    return res.json({ customers: customers.map(normalizeCustomer) });
  });

  router.post('/customers', async (req, res) => {
    const validation = validateCustomerInput(req.body || {});
    if (validation.error) {
      return res.status(400).json({ error: validation.error });
    }
    const { name, phone, aadhaarNumber, farmerId, address, notes } = validation.data;

    const conflict = await findCustomerConflict(db, { phone, aadhaarNumber, farmerId });
    if (conflict) {
      return res.status(409).json(conflict);
    }

    try {
      const info = await db.run(
        `INSERT INTO customers (name, phone, aadhaar_number, farmer_id, address, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        name,
        phone,
        aadhaarNumber,
        farmerId,
        address,
        notes
      );

      const customer = await db.get('SELECT * FROM customers WHERE id = ?', info.lastInsertRowid);
      return res.status(201).json({ customer: normalizeCustomer(customer) });
    } catch (err) {
      if (err?.code === '23505' || String(err?.message || '').includes('UNIQUE')) {
        return res.status(409).json({
          error: 'A customer with this phone number, Aadhaar number, or Farmer ID already exists.',
        });
      }
      throw err;
    }
  });

  router.get('/customers/:id', async (req, res) => {
    const id = Number(req.params.id);
    const customer = await db.get('SELECT * FROM customers WHERE id = ?', id);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const sales = await db.all(
      'SELECT * FROM sales WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
      id
    );

    const enrichedSales = [];
    for (const sale of sales) {
      const items = await db.all('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC', sale.id);
      enrichedSales.push({
        ...normalizeSale(sale),
        items: items.map((i) => ({
          ...i,
          id: Number(i.id),
          sale_id: Number(i.sale_id),
          product_id: Number(i.product_id),
          qty: Number(i.qty),
          fixed_price: Number(i.fixed_price),
          sold_price: Number(i.sold_price),
          line_total: Number(i.line_total),
        })),
      });
    }

    const lastPurchase = enrichedSales.length > 0 ? enrichedSales[0] : null;

    const payments = await db.all(
      'SELECT * FROM customer_payments WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
      id
    );

    const bananaIntakes = await db.all(
      'SELECT * FROM banana_intakes WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
      id
    );

    const bananaSettlements = await db.all(
      'SELECT * FROM banana_settlements WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
      id
    );

    return res.json({
      customer: normalizeCustomer(customer),
      lastPurchase,
      sales: enrichedSales,
      payments: payments.map((p) => ({
        ...p,
        id: Number(p.id),
        customer_id: Number(p.customer_id),
        amount: Number(p.amount),
        is_full_settlement: p.is_full_settlement ? 1 : 0,
      })),
      bananaIntakes: bananaIntakes.map((b) => ({
        ...b,
        id: Number(b.id),
        customer_id: Number(b.customer_id),
        bunches: Number(b.bunches || 0),
        gross_weight_kg: Number(b.gross_weight_kg || 0),
        deduction_kg: Number(b.deduction_kg || 0),
        net_weight_kg: Number(b.net_weight_kg || 0),
        rate_per_kg: Number(b.rate_per_kg || 0),
        total_amount: Number(b.total_amount || 0),
        paid_now: Number(b.paid_now || 0),
        offset_to_debt: Number(b.offset_to_debt || 0),
        credited_amount: Number(b.credited_amount || 0),
      })),
      bananaSettlements: bananaSettlements.map((s) => ({
        ...s,
        id: Number(s.id),
        customer_id: Number(s.customer_id),
        sale_id: s.sale_id !== null && s.sale_id !== undefined ? Number(s.sale_id) : null,
        amount: Number(s.amount || 0),
      })),
    });
  });

  router.put('/customers/:id', async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM customers WHERE id = ?', id);
    if (!existing) return res.status(404).json({ error: 'Customer not found.' });

    const validation = validateCustomerInput(req.body || {}, existing);
    if (validation.error) {
      return res.status(400).json({ error: validation.error });
    }
    const { name, phone, aadhaarNumber, farmerId, address, notes } = validation.data;

    const conflict = await findCustomerConflict(db, { phone, aadhaarNumber, farmerId }, id);
    if (conflict) {
      return res.status(409).json(conflict);
    }

    try {
      await db.run(
        `UPDATE customers
         SET name = ?, phone = ?, aadhaar_number = ?, farmer_id = ?, address = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        name,
        phone,
        aadhaarNumber,
        farmerId,
        address,
        notes,
        id
      );

      const updated = await db.get('SELECT * FROM customers WHERE id = ?', id);
      return res.json({ customer: normalizeCustomer(updated) });
    } catch (err) {
      if (err?.code === '23505' || String(err?.message || '').includes('UNIQUE')) {
        return res.status(409).json({
          error: 'Another customer already uses this phone number, Aadhaar number, or Farmer ID.',
        });
      }
      throw err;
    }
  });

  router.post('/customers/:id/pay', async (req, res) => {
    const id = Number(req.params.id);
    const paymentMethod = String(req.body?.payment_method || 'CASH').toUpperCase();
    const settleFull = req.body?.settle_full !== false;
    const requestedAmount = req.body?.amount !== undefined ? round2(req.body.amount) : null;
    const note = normalizeText(req.body?.note || '');

    if (!['CASH', 'GPAY'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Payment method must be CASH or GPAY.' });
    }

    try {
      const result = await db.transaction(async (tx) => {
        const customer = await tx.get('SELECT * FROM customers WHERE id = ?', id);
        if (!customer) {
          const err = new Error('Customer not found.');
          err.status = 404;
          throw err;
        }

        const currentBalance = round2(customer.balance_due);
        if (currentBalance <= 0) {
          const err = new Error('Customer has no remaining balance to pay.');
          err.status = 400;
          throw err;
        }

        const payAmount = settleFull || requestedAmount === null ? currentBalance : requestedAmount;
        if (!Number.isFinite(payAmount) || payAmount <= 0) {
          const err = new Error('Payment amount must be greater than zero.');
          err.status = 400;
          throw err;
        }
        if (payAmount > round2(currentBalance + 0.01)) {
          const err = new Error(`Payment amount cannot exceed remaining balance (${currentBalance}).`);
          err.status = 400;
          throw err;
        }

        const effectivePay = Math.min(payAmount, currentBalance);
        const nextBalance = Math.max(0, round2(currentBalance - effectivePay));
        const nextTotalPaid = round2(Number(customer.total_paid) + effectivePay);
        const isFullBool = nextBalance === 0;
        const isFullDbVal = isPg ? isFullBool : isFullBool ? 1 : 0;

        await tx.run(
          `UPDATE customers
           SET balance_due = ?, total_paid = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          nextBalance,
          nextTotalPaid,
          id
        );

        const payInfo = await tx.run(
          `INSERT INTO customer_payments (
            customer_id, amount, payment_method, is_full_settlement, note, created_by
          ) VALUES (?, ?, ?, ?, ?, ?)`,
          id,
          effectivePay,
          paymentMethod,
          isFullDbVal,
          note ||
            (isFullBool
              ? `Full balance cleared in single attempt via ${paymentMethod}`
              : `Partial payment via ${paymentMethod}`),
          req.admin.id
        );

        const updatedCustomer = await tx.get('SELECT * FROM customers WHERE id = ?', id);
        const payment = await tx.get('SELECT * FROM customer_payments WHERE id = ?', payInfo.lastInsertRowid);

        return {
          customer: normalizeCustomer(updatedCustomer),
          payment: {
            ...payment,
            id: Number(payment.id),
            customer_id: Number(payment.customer_id),
            amount: Number(payment.amount),
            is_full_settlement: payment.is_full_settlement ? 1 : 0,
          },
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
