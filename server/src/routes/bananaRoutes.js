const express = require('express');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function normalizeText(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeIntake(row) {
  if (!row) return row;
  return {
    ...row,
    id: Number(row.id),
    customer_id: Number(row.customer_id),
    bunches: Number(row.bunches || 0),
    gross_weight_kg: Number(row.gross_weight_kg || 0),
    deduction_kg: Number(row.deduction_kg || 0),
    net_weight_kg: Number(row.net_weight_kg || 0),
    rate_per_kg: Number(row.rate_per_kg || 0),
    total_amount: Number(row.total_amount || 0),
    paid_now: Number(row.paid_now || 0),
    offset_to_debt: Number(row.offset_to_debt || 0),
    credited_amount: Number(row.credited_amount || 0),
    customer_balance_due:
      row.customer_balance_due !== null && row.customer_balance_due !== undefined
        ? Number(row.customer_balance_due)
        : undefined,
    customer_bana_credit:
      row.customer_bana_credit !== null && row.customer_bana_credit !== undefined
        ? Number(row.customer_bana_credit)
        : undefined,
  };
}

function normalizeSettlement(row) {
  if (!row) return row;
  return {
    ...row,
    id: Number(row.id),
    customer_id: Number(row.customer_id),
    sale_id: row.sale_id !== null && row.sale_id !== undefined ? Number(row.sale_id) : null,
    amount: Number(row.amount || 0),
  };
}

function normalizeFarmer(c) {
  if (!c) return c;
  return {
    ...c,
    id: Number(c.id),
    aadhaar_number: c.aadhaar_number || null,
    farmer_id: c.farmer_id || null,
    balance_due: Number(c.balance_due || 0),
    bana_credit: Number(c.bana_credit || 0),
    total_purchased: Number(c.total_purchased || 0),
    total_paid: Number(c.total_paid || 0),
  };
}

async function generateReceiptNo(db) {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const row = await db.get(
    'SELECT COUNT(*) AS count FROM banana_intakes WHERE receipt_no LIKE ?',
    `BAN-${datePart}-%`
  );
  const seq = String(Number(row.count) + 1).padStart(3, '0');
  const randomSuffix = Math.floor(10 + Math.random() * 90);
  return `BAN-${datePart}-${seq}-${randomSuffix}`;
}

function createBananaRouter(db) {
  const router = express.Router();
  const isPg = db.dialect === 'postgres';
  const likeOp = isPg ? 'ILIKE' : 'LIKE';
  const todayFilter = isPg
    ? "(created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date"
    : "date(created_at, 'localtime') = date('now', 'localtime')";
  const orderName = isPg ? 'LOWER(name) ASC' : 'name COLLATE NOCASE ASC';

  router.get('/banana/summary', async (_req, res) => {
    const todayIntake = await db.get(`
      SELECT
        COUNT(*) AS intake_count,
        COALESCE(SUM(net_weight_kg), 0) AS total_net_kg,
        COALESCE(SUM(total_amount), 0) AS total_amount,
        COALESCE(SUM(paid_now), 0) AS paid_now,
        COALESCE(SUM(offset_to_debt), 0) AS offset_to_debt,
        COALESCE(SUM(credited_amount), 0) AS credited_amount
      FROM banana_intakes
      WHERE ${todayFilter}
    `);

    const overallIntake = await db.get(`
      SELECT
        COUNT(*) AS intake_count,
        COALESCE(SUM(net_weight_kg), 0) AS total_net_kg,
        COALESCE(SUM(total_amount), 0) AS total_amount,
        COALESCE(SUM(paid_now), 0) AS paid_now,
        COALESCE(SUM(offset_to_debt), 0) AS offset_to_debt,
        COALESCE(SUM(credited_amount), 0) AS credited_amount
      FROM banana_intakes
    `);

    const settlementAgg = await db.get(`
      SELECT
        COALESCE(SUM(CASE WHEN settlement_type = 'DEBT_OFFSET' THEN amount ELSE 0 END), 0) AS total_debt_offset,
        COALESCE(SUM(CASE WHEN settlement_type = 'CASH_PAYOUT' THEN amount ELSE 0 END), 0) AS total_cash_payout,
        COALESCE(SUM(CASE WHEN settlement_type = 'GPAY_PAYOUT' THEN amount ELSE 0 END), 0) AS total_gpay_payout
      FROM banana_settlements
    `);

    const farmerAgg = await db.get(`
      SELECT
        COUNT(CASE WHEN bana_credit > 0 THEN 1 END) AS farmers_with_bana_credit,
        COALESCE(SUM(bana_credit), 0) AS total_bana_credit,
        COALESCE(SUM(balance_due), 0) AS total_item_debt_due
      FROM customers
    `);

    const activeFarmers = await db.all(
      `SELECT id, name, phone, aadhaar_number, farmer_id, address, notes, balance_due, bana_credit, total_purchased, total_paid
       FROM customers
       WHERE bana_credit > 0 OR balance_due > 0
       ORDER BY bana_credit DESC, balance_due DESC, ${orderName}
       LIMIT 50`
    );

    return res.json({
      today: {
        intake_count: Number(todayIntake.intake_count),
        total_net_kg: round2(todayIntake.total_net_kg),
        total_amount: round2(todayIntake.total_amount),
        paid_now: round2(todayIntake.paid_now),
        offset_to_debt: round2(todayIntake.offset_to_debt),
        credited_amount: round2(todayIntake.credited_amount),
      },
      overall: {
        intake_count: Number(overallIntake.intake_count),
        total_net_kg: round2(overallIntake.total_net_kg),
        total_amount: round2(overallIntake.total_amount),
        paid_now: round2(overallIntake.paid_now),
        offset_to_debt: round2(overallIntake.offset_to_debt),
        credited_amount: round2(overallIntake.credited_amount),
        total_debt_offset: round2(settlementAgg.total_debt_offset),
        total_cash_payout: round2(settlementAgg.total_cash_payout),
        total_gpay_payout: round2(settlementAgg.total_gpay_payout),
        farmers_with_bana_credit: Number(farmerAgg.farmers_with_bana_credit),
        total_bana_credit: round2(farmerAgg.total_bana_credit),
        total_item_debt_due: round2(farmerAgg.total_item_debt_due),
      },
      activeFarmers: activeFarmers.map(normalizeFarmer),
    });
  });

  router.get('/banana/intakes', async (req, res) => {
    const customerId = req.query.customer_id ? Number(req.query.customer_id) : null;
    const search = normalizeText(req.query.search || '');
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));

    const clauses = [];
    const params = [];

    if (customerId) {
      clauses.push('bi.customer_id = ?');
      params.push(customerId);
    }
    if (search) {
      clauses.push(
        `(bi.receipt_no ${likeOp} ? OR bi.variety ${likeOp} ? OR c.name ${likeOp} ? OR c.phone ${likeOp} ? OR COALESCE(c.farmer_id, '') ${likeOp} ?)`
      );
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await db.all(
      `SELECT bi.*, c.name AS customer_name, c.phone AS customer_phone,
              c.farmer_id AS customer_farmer_id, c.aadhaar_number AS customer_aadhaar_number,
              c.address AS customer_address, c.balance_due AS customer_balance_due,
              c.bana_credit AS customer_bana_credit
       FROM banana_intakes bi
       JOIN customers c ON c.id = bi.customer_id
       ${whereSql}
       ORDER BY bi.created_at DESC, bi.id DESC
       LIMIT ?`,
      ...params,
      limit
    );

    return res.json({ intakes: rows.map(normalizeIntake) });
  });

  router.get('/banana/intakes/:id', async (req, res) => {
    const id = Number(req.params.id);
    const row = await db.get(
      `SELECT bi.*, c.name AS customer_name, c.phone AS customer_phone,
              c.farmer_id AS customer_farmer_id, c.aadhaar_number AS customer_aadhaar_number,
              c.address AS customer_address, c.balance_due AS customer_balance_due,
              c.bana_credit AS customer_bana_credit
       FROM banana_intakes bi
       JOIN customers c ON c.id = bi.customer_id
       WHERE bi.id = ?`,
      id
    );
    if (!row) return res.status(404).json({ error: 'Banana intake receipt not found.' });
    const settings = await db.get('SELECT * FROM shop_settings WHERE id = 1');
    return res.json({ intake: normalizeIntake(row), settings });
  });

  router.get('/banana/settlements', async (req, res) => {
    const customerId = req.query.customer_id ? Number(req.query.customer_id) : null;
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));

    const whereSql = customerId ? 'WHERE bs.customer_id = ?' : '';
    const params = customerId ? [customerId] : [];
    const rows = await db.all(
      `SELECT bs.*, c.name AS customer_name, c.phone AS customer_phone, c.farmer_id AS customer_farmer_id
       FROM banana_settlements bs
       JOIN customers c ON c.id = bs.customer_id
       ${whereSql}
       ORDER BY bs.created_at DESC, bs.id DESC
       LIMIT ?`,
      ...params,
      limit
    );

    return res.json({ settlements: rows.map(normalizeSettlement) });
  });

  router.post('/banana/intakes', async (req, res) => {
    const body = req.body || {};
    const customerId = Number(body.customer_id);
    if (!customerId || !Number.isFinite(customerId)) {
      return res.status(400).json({ error: 'Select or add a farmer before saving banana weight billing.' });
    }

    const variety = normalizeText(body.variety || 'Banana') || 'Banana';
    const bunches = Math.max(0, Math.round(Number(body.bunches || 0)));
    const rawGross = Number(body.gross_weight_kg || 0);
    const rawDeduction = Number(body.deduction_kg || 0);
    const grossWeightKg = Number.isFinite(rawGross) && rawGross >= 0 ? round2(rawGross) : -1;
    const deductionKg = Number.isFinite(rawDeduction) && rawDeduction >= 0 ? round2(rawDeduction) : -1;

    if (grossWeightKg < 0 || deductionKg < 0) {
      return res.status(400).json({ error: 'Gross weight and deduction cannot be negative.' });
    }

    let netWeightKg = round2(body.net_weight_kg || 0);
    if (grossWeightKg > 0) {
      netWeightKg = round2(grossWeightKg - deductionKg);
    }
    if (!Number.isFinite(netWeightKg) || netWeightKg <= 0) {
      return res.status(400).json({ error: 'Net banana weight (kg) must be greater than zero.' });
    }

    const ratePerKg = round2(body.rate_per_kg || 0);
    if (!Number.isFinite(ratePerKg) || ratePerKg <= 0) {
      return res.status(400).json({ error: 'Rate per kg must be greater than zero.' });
    }

    const totalAmount = round2(netWeightKg * ratePerKg);
    if (body.expected_total !== undefined && body.expected_total !== null) {
      const expectedTotal = round2(body.expected_total);
      if (!Number.isFinite(expectedTotal) || Math.abs(expectedTotal - totalAmount) > 0.05) {
        return res.status(400).json({
          error: `Total mismatch (submitted ₹${expectedTotal}, calculated ₹${totalAmount}). Please verify weight & rate.`,
        });
      }
    }

    const paymentMethod = String(body.payment_method || 'BANA_CREDIT').toUpperCase();
    const validMethods = ['BANA_CREDIT', 'DEBT_OFFSET', 'CASH', 'GPAY', 'PARTIAL_CASH', 'PARTIAL_GPAY'];
    if (!validMethods.includes(paymentMethod)) {
      return res.status(400).json({ error: 'Invalid settlement method for banana billing.' });
    }

    const applyToDebtFlag = Boolean(body.apply_to_debt) || paymentMethod === 'DEBT_OFFSET';
    const notes = normalizeText(body.notes || '');

    try {
      const created = await db.transaction(async (tx) => {
        const customer = await tx.get('SELECT * FROM customers WHERE id = ?', customerId);
        if (!customer) {
          const err = new Error('Selected farmer not found.');
          err.status = 404;
          throw err;
        }

        const currentDebt = round2(customer.balance_due);
        const currentBanaCredit = round2(customer.bana_credit || 0);

        let paidNow = 0;
        if (paymentMethod === 'CASH' || paymentMethod === 'GPAY') {
          paidNow = totalAmount;
        } else if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
          const requestedPaid = round2(body.paid_now || 0);
          if (!Number.isFinite(requestedPaid) || requestedPaid <= 0 || requestedPaid >= totalAmount) {
            const err = new Error(
              `Partial payout must be greater than ₹0 and less than total value (₹${totalAmount}).`
            );
            err.status = 400;
            throw err;
          }
          paidNow = requestedPaid;
        }

        if (paymentMethod === 'DEBT_OFFSET' && currentDebt <= 0) {
          const err = new Error(
            `${customer.name} has ₹0 pending item debt. Choose "Add to bana_credit" or pay Cash/GPay.`
          );
          err.status = 400;
          throw err;
        }

        const unpaidRemainder = Math.max(0, round2(totalAmount - paidNow));
        const offsetToDebt = applyToDebtFlag ? Math.min(currentDebt, unpaidRemainder) : 0;
        const creditedAmount = Math.max(0, round2(unpaidRemainder - offsetToDebt));

        const receiptNo = await generateReceiptNo(tx);
        const intakeInfo = await tx.run(
          `INSERT INTO banana_intakes (
            receipt_no, customer_id, variety, bunches, gross_weight_kg, deduction_kg, net_weight_kg,
            rate_per_kg, total_amount, payment_method, paid_now, offset_to_debt, credited_amount,
            notes, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          receiptNo,
          customerId,
          variety,
          bunches,
          grossWeightKg,
          deductionKg,
          netWeightKg,
          ratePerKg,
          totalAmount,
          paymentMethod,
          paidNow,
          offsetToDebt,
          creditedAmount,
          notes,
          req.admin.id
        );

        const nextDebt = Math.max(0, round2(currentDebt - offsetToDebt));
        const nextBanaCredit = round2(currentBanaCredit + creditedAmount);
        const nextTotalPaid = round2(Number(customer.total_paid || 0) + offsetToDebt);

        await tx.run(
          `UPDATE customers
           SET balance_due = ?, bana_credit = ?, total_paid = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          nextDebt,
          nextBanaCredit,
          nextTotalPaid,
          customerId
        );

        if (offsetToDebt > 0) {
          await tx.run(
            `INSERT INTO banana_settlements (
              customer_id, settlement_type, amount, note, created_by
            ) VALUES (?, 'DEBT_OFFSET', ?, ?, ?)`,
            customerId,
            offsetToDebt,
            `Auto-adjusted toward item debt from ${receiptNo} (${netWeightKg} kg @ ₹${ratePerKg}/kg)`,
            req.admin.id
          );
        }

        const savedIntake = await tx.get(
          `SELECT bi.*, c.name AS customer_name, c.phone AS customer_phone,
                  c.farmer_id AS customer_farmer_id, c.aadhaar_number AS customer_aadhaar_number,
                  c.address AS customer_address, c.balance_due AS customer_balance_due,
                  c.bana_credit AS customer_bana_credit
           FROM banana_intakes bi
           JOIN customers c ON c.id = bi.customer_id
           WHERE bi.id = ?`,
          intakeInfo.lastInsertRowid
        );
        const updatedCustomer = await tx.get('SELECT * FROM customers WHERE id = ?', customerId);

        return {
          intake: normalizeIntake(savedIntake),
          customer: normalizeFarmer(updatedCustomer),
        };
      });

      return res.status(201).json(created);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  // Convert accumulated bana_credit into item debt (balance_due) settlement
  router.post('/banana/farmers/:id/apply-credit-to-debt', async (req, res) => {
    const id = Number(req.params.id);
    const requestedAmount =
      req.body?.amount !== undefined && req.body?.amount !== null && req.body?.amount !== ''
        ? round2(req.body.amount)
        : null;
    const note = normalizeText(req.body?.note || '');

    try {
      const result = await db.transaction(async (tx) => {
        const customer = await tx.get('SELECT * FROM customers WHERE id = ?', id);
        if (!customer) {
          const err = new Error('Farmer not found.');
          err.status = 404;
          throw err;
        }

        const currentBanaCredit = round2(customer.bana_credit || 0);
        const currentDebt = round2(customer.balance_due || 0);

        if (currentBanaCredit <= 0) {
          const err = new Error('Farmer has ₹0 available bana_credit to convert.');
          err.status = 400;
          throw err;
        }
        if (currentDebt <= 0) {
          const err = new Error('Farmer has ₹0 item debt due to offset.');
          err.status = 400;
          throw err;
        }

        const maxApplicable = Math.min(currentBanaCredit, currentDebt);
        const applyAmount = requestedAmount === null ? maxApplicable : requestedAmount;

        if (!Number.isFinite(applyAmount) || applyAmount <= 0) {
          const err = new Error('Conversion amount must be greater than zero.');
          err.status = 400;
          throw err;
        }
        if (applyAmount > round2(maxApplicable + 0.01)) {
          const err = new Error(
            `Cannot apply more than ₹${maxApplicable} (min of bana_credit ₹${currentBanaCredit} and item debt ₹${currentDebt}).`
          );
          err.status = 400;
          throw err;
        }

        const effectiveAmount = Math.min(applyAmount, maxApplicable);
        const nextBanaCredit = Math.max(0, round2(currentBanaCredit - effectiveAmount));
        const nextDebt = Math.max(0, round2(currentDebt - effectiveAmount));
        const nextTotalPaid = round2(Number(customer.total_paid || 0) + effectiveAmount);

        await tx.run(
          `UPDATE customers
           SET bana_credit = ?, balance_due = ?, total_paid = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          nextBanaCredit,
          nextDebt,
          nextTotalPaid,
          id
        );

        const sInfo = await tx.run(
          `INSERT INTO banana_settlements (
            customer_id, settlement_type, amount, note, created_by
          ) VALUES (?, 'DEBT_OFFSET', ?, ?, ?)`,
          id,
          effectiveAmount,
          note || `Converted ₹${effectiveAmount} from bana_credit to settle item debt`,
          req.admin.id
        );

        const updatedCustomer = await tx.get('SELECT * FROM customers WHERE id = ?', id);
        const settlement = await tx.get(
          `SELECT bs.*, c.name AS customer_name, c.phone AS customer_phone, c.farmer_id AS customer_farmer_id
           FROM banana_settlements bs
           JOIN customers c ON c.id = bs.customer_id
           WHERE bs.id = ?`,
          sInfo.lastInsertRowid
        );

        return {
          customer: normalizeFarmer(updatedCustomer),
          settlement: normalizeSettlement(settlement),
        };
      });

      return res.json(result);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  // Cash or GPay payout to farmer from accumulated bana_credit
  router.post('/banana/farmers/:id/payout', async (req, res) => {
    const id = Number(req.params.id);
    const paymentMethod = String(req.body?.payment_method || 'CASH').toUpperCase();
    const settleFull = req.body?.settle_full !== false;
    const requestedAmount =
      req.body?.amount !== undefined && req.body?.amount !== null && req.body?.amount !== ''
        ? round2(req.body.amount)
        : null;
    const note = normalizeText(req.body?.note || '');

    if (!['CASH', 'GPAY'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Payout method must be CASH or GPAY.' });
    }

    try {
      const result = await db.transaction(async (tx) => {
        const customer = await tx.get('SELECT * FROM customers WHERE id = ?', id);
        if (!customer) {
          const err = new Error('Farmer not found.');
          err.status = 404;
          throw err;
        }

        const currentBanaCredit = round2(customer.bana_credit || 0);
        if (currentBanaCredit <= 0) {
          const err = new Error('Farmer has ₹0 bana_credit payable.');
          err.status = 400;
          throw err;
        }

        const payAmount = settleFull || requestedAmount === null ? currentBanaCredit : requestedAmount;
        if (!Number.isFinite(payAmount) || payAmount <= 0) {
          const err = new Error('Payout amount must be greater than zero.');
          err.status = 400;
          throw err;
        }
        if (payAmount > round2(currentBanaCredit + 0.01)) {
          const err = new Error(
            `Payout amount cannot exceed available bana_credit (₹${currentBanaCredit}).`
          );
          err.status = 400;
          throw err;
        }

        const effectivePay = Math.min(payAmount, currentBanaCredit);
        const nextBanaCredit = Math.max(0, round2(currentBanaCredit - effectivePay));

        await tx.run(
          `UPDATE customers
           SET bana_credit = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          nextBanaCredit,
          id
        );

        const settlementType = paymentMethod === 'GPAY' ? 'GPAY_PAYOUT' : 'CASH_PAYOUT';
        const sInfo = await tx.run(
          `INSERT INTO banana_settlements (
            customer_id, settlement_type, amount, note, created_by
          ) VALUES (?, ?, ?, ?, ?)`,
          id,
          settlementType,
          effectivePay,
          note || `Paid ₹${effectivePay} to farmer from bana_credit via ${paymentMethod}`,
          req.admin.id
        );

        const updatedCustomer = await tx.get('SELECT * FROM customers WHERE id = ?', id);
        const settlement = await tx.get(
          `SELECT bs.*, c.name AS customer_name, c.phone AS customer_phone, c.farmer_id AS customer_farmer_id
           FROM banana_settlements bs
           JOIN customers c ON c.id = bs.customer_id
           WHERE bs.id = ?`,
          sInfo.lastInsertRowid
        );

        return {
          customer: normalizeFarmer(updatedCustomer),
          settlement: normalizeSettlement(settlement),
        };
      });

      return res.json(result);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = { createBananaRouter };
