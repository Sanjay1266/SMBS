const express = require('express');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function normalizeText(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeIntakeItem(item) {
  return {
    id: Number(item.id || 0),
    intake_id: Number(item.intake_id || 0),
    variety: normalizeText(item.variety || 'Banana') || 'Banana',
    bunches: Number(item.bunches || 0),
    gross_weight_kg: round2(item.gross_weight_kg || 0),
    deduction_kg: round2(item.deduction_kg || 0),
    net_weight_kg: round2(item.net_weight_kg || 0),
    rate_per_kg: round2(item.rate_per_kg || 0),
    line_total: round2(item.line_total || 0),
  };
}

function normalizeIntake(row, items = null) {
  if (!row) return row;
  const fallbackItem = {
    id: 0,
    intake_id: Number(row.id),
    variety: normalizeText(row.variety || 'Banana') || 'Banana',
    bunches: Number(row.bunches || 0),
    gross_weight_kg: round2(row.gross_weight_kg || 0),
    deduction_kg: round2(row.deduction_kg || 0),
    net_weight_kg: round2(row.net_weight_kg || 0),
    rate_per_kg: round2(row.rate_per_kg || 0),
    line_total: round2(row.total_amount || 0),
  };
  const resolvedItems =
    Array.isArray(items) && items.length > 0 ? items.map(normalizeIntakeItem) : [fallbackItem];

  return {
    ...row,
    id: Number(row.id),
    bill_date: row.bill_date || String(row.created_at || '').slice(0, 10),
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
    items: resolvedItems,
  };
}

async function enrichIntakesWithItems(db, rows) {
  if (!rows || rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  const placeholders = ids.map(() => '?').join(', ');
  const itemRows = await db.all(
    `SELECT * FROM banana_intake_items WHERE intake_id IN (${placeholders}) ORDER BY id ASC`,
    ...ids
  );
  const byIntake = new Map();
  for (const item of itemRows) {
    const key = Number(item.intake_id);
    if (!byIntake.has(key)) byIntake.set(key, []);
    byIntake.get(key).push(item);
  }
  return rows.map((row) => normalizeIntake(row, byIntake.get(Number(row.id)) || null));
}

function parseAndValidateIntakePayload(body) {
  const customerId = Number(body.customer_id);
  if (!customerId || !Number.isFinite(customerId)) {
    return { error: 'Select or add a farmer before saving banana weight billing.' };
  }

  const rawItems =
    Array.isArray(body.items) && body.items.length > 0
      ? body.items
      : [
          {
            variety: body.variety,
            bunches: body.bunches,
            gross_weight_kg: body.gross_weight_kg,
            deduction_kg: body.deduction_kg,
            net_weight_kg: body.net_weight_kg,
            rate_per_kg: body.rate_per_kg,
          },
        ];

  const preparedItems = [];
  for (let idx = 0; idx < rawItems.length; idx += 1) {
    const line = rawItems[idx] || {};
    const lineLabel = rawItems.length > 1 ? `Line ${idx + 1} (${line.variety || 'Banana'})` : `${line.variety || 'Banana'}`;
    const variety = normalizeText(line.variety || 'Banana') || 'Banana';
    const bunches = Math.max(0, Math.round(Number(line.bunches || 0)));
    const rawGross = Number(line.gross_weight_kg || 0);
    const rawDeduction = Number(line.deduction_kg || 0);
    const grossWeightKg = Number.isFinite(rawGross) && rawGross >= 0 ? round2(rawGross) : -1;
    const deductionKg = Number.isFinite(rawDeduction) && rawDeduction >= 0 ? round2(rawDeduction) : -1;

    if (grossWeightKg < 0 || deductionKg < 0) {
      return { error: `${lineLabel}: Gross weight and deduction cannot be negative.` };
    }

    let netWeightKg = round2(line.net_weight_kg || 0);
    if (grossWeightKg > 0) {
      netWeightKg = round2(grossWeightKg - deductionKg);
    }
    if (!Number.isFinite(netWeightKg) || netWeightKg <= 0) {
      return { error: `${lineLabel}: Net banana weight (kg) must be greater than zero.` };
    }

    const ratePerKg = round2(line.rate_per_kg || 0);
    if (!Number.isFinite(ratePerKg) || ratePerKg <= 0) {
      return { error: `${lineLabel}: Rate per kg must be greater than zero.` };
    }

    const lineTotal = round2(netWeightKg * ratePerKg);
    preparedItems.push({
      variety,
      bunches,
      grossWeightKg,
      deductionKg,
      netWeightKg,
      ratePerKg,
      lineTotal,
    });
  }

  const totalBunches = preparedItems.reduce((sum, i) => sum + i.bunches, 0);
  const totalGrossKg = round2(preparedItems.reduce((sum, i) => sum + i.grossWeightKg, 0));
  const totalDeductionKg = round2(preparedItems.reduce((sum, i) => sum + i.deductionKg, 0));
  const totalNetKg = round2(preparedItems.reduce((sum, i) => sum + i.netWeightKg, 0));
  const totalAmount = round2(preparedItems.reduce((sum, i) => sum + i.lineTotal, 0));
  const effectiveRatePerKg = totalNetKg > 0 ? round2(totalAmount / totalNetKg) : 0;
  const varietySummary = Array.from(new Set(preparedItems.map((i) => i.variety))).join(', ');

  if (body.expected_total !== undefined && body.expected_total !== null) {
    const expectedTotal = round2(body.expected_total);
    if (!Number.isFinite(expectedTotal) || Math.abs(expectedTotal - totalAmount) > 0.05) {
      return {
        error: `Total mismatch (submitted ₹${expectedTotal}, calculated ₹${totalAmount}). Please verify weight & rate.`,
      };
    }
  }

  const paymentMethod = String(body.payment_method || 'BANA_CREDIT').toUpperCase();
  const validMethods = ['BANA_CREDIT', 'DEBT_OFFSET', 'CASH', 'GPAY', 'PARTIAL_CASH', 'PARTIAL_GPAY'];
  if (!validMethods.includes(paymentMethod)) {
    return { error: 'Invalid settlement method for banana billing.' };
  }

  const applyToDebtFlag = Boolean(body.apply_to_debt) || paymentMethod === 'DEBT_OFFSET';
  const notes = normalizeText(body.notes || '');
  const rawBillDate = normalizeText(body.bill_date || '');
  const billDate = rawBillDate || todayIsoLocal();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(billDate)) {
    return { error: 'Bill date must be in YYYY-MM-DD format.' };
  }
  const customReceiptNo = normalizeText(body.receipt_no || '').toUpperCase();
  if (customReceiptNo && customReceiptNo.length < 2) {
    return { error: 'Bill number must be at least 2 characters.' };
  }

  return {
    data: {
      customerId,
      preparedItems,
      varietySummary,
      totalBunches,
      totalGrossKg,
      totalDeductionKg,
      totalNetKg,
      effectiveRatePerKg,
      totalAmount,
      paymentMethod,
      paidNowInput: body.paid_now,
      applyToDebtFlag,
      notes,
      billDate,
      customReceiptNo,
    },
  };
}

function normalizeSettlement(row) {
  if (!row) return row;
  return {
    ...row,
    id: Number(row.id),
    bill_date: row.bill_date || String(row.created_at || '').slice(0, 10),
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

function todayIsoLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function generateReceiptNo(db, billDateStr) {
  const cleanDate =
    billDateStr && /^\d{4}-\d{2}-\d{2}$/.test(billDateStr) ? billDateStr : todayIsoLocal();
  const datePart = cleanDate.replace(/-/g, '');
  const row = await db.get(
    'SELECT COUNT(*) AS count FROM banana_intakes WHERE receipt_no LIKE ?',
    `BAN-${datePart}-%`
  );
  const seq = String(Number(row.count) + 1).padStart(3, '0');
  const randomSuffix = Math.floor(10 + Math.random() * 90);
  return `BAN-${datePart}-${seq}-${randomSuffix}`;
}

function defaultReportRange() {
  const now = new Date();
  const to = todayIsoLocal();
  const fromDate = new Date(now.getTime() - 29 * 86400 * 1000);
  const y = fromDate.getFullYear();
  const m = String(fromDate.getMonth() + 1).padStart(2, '0');
  const d = String(fromDate.getDate()).padStart(2, '0');
  return { from: `${y}-${m}-${d}`, to };
}

function createBananaRouter(db) {
  const router = express.Router();
  const isPg = db.dialect === 'postgres';
  const likeOp = isPg ? 'ILIKE' : 'LIKE';
  const billDayExpr = isPg
    ? "COALESCE(NULLIF(bi.bill_date, ''), ((bi.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text)"
    : "COALESCE(NULLIF(bi.bill_date, ''), date(bi.created_at, 'localtime'))";
  const settleDayExpr = isPg
    ? "((bs.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text"
    : "date(bs.created_at, 'localtime')";
  const todayFilter = isPg
    ? "COALESCE(NULLIF(bill_date, ''), ((created_at AT TIME ZONE 'Asia/Kolkata')::date)::text) = (NOW() AT TIME ZONE 'Asia/Kolkata')::date::text"
    : "COALESCE(NULLIF(bill_date, ''), date(created_at, 'localtime')) = date('now', 'localtime')";
  const orderName = isPg ? 'LOWER(name) ASC' : 'name COLLATE NOCASE ASC';
  const orderCName = isPg ? 'LOWER(c.name) ASC' : 'c.name COLLATE NOCASE ASC';

  router.get('/banana/summary', async (req, res) => {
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

    const nextReceiptNo = await generateReceiptNo(db, req.query?.date);

    return res.json({
      next_receipt_no: nextReceiptNo,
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

  // All farmers with separate banana bill counts, weight supplied, bana_credit, & item debt
  router.get('/banana/farmers', async (req, res) => {
    const search = normalizeText(req.query.search || '');
    const clauses = [];
    const params = [];

    if (search) {
      clauses.push(
        `(c.name ${likeOp} ? OR c.phone ${likeOp} ? OR COALESCE(c.farmer_id, '') ${likeOp} ? OR COALESCE(c.aadhaar_number, '') ${likeOp} ? OR c.address ${likeOp} ?)`
      );
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await db.all(
      `SELECT
         c.*,
         COUNT(bi.id) AS banana_bill_count,
         COALESCE(SUM(bi.net_weight_kg), 0) AS banana_total_kg,
         COALESCE(SUM(bi.total_amount), 0) AS banana_total_amount,
         MAX(COALESCE(NULLIF(bi.bill_date, ''), '')) AS last_banana_bill_date
       FROM customers c
       LEFT JOIN banana_intakes bi ON bi.customer_id = c.id
       ${whereSql}
       GROUP BY c.id
       ORDER BY COUNT(bi.id) DESC, c.bana_credit DESC, c.balance_due DESC, ${orderCName}`,
      ...params
    );

    const farmers = rows.map((r) => ({
      ...normalizeFarmer(r),
      banana_bill_count: Number(r.banana_bill_count || 0),
      banana_total_kg: round2(r.banana_total_kg || 0),
      banana_total_amount: round2(r.banana_total_amount || 0),
      last_banana_bill_date: r.last_banana_bill_date || null,
    }));

    const totals = farmers.reduce(
      (acc, f) => ({
        total_farmers: acc.total_farmers + 1,
        farmers_with_bills: acc.farmers_with_bills + (f.banana_bill_count > 0 ? 1 : 0),
        total_banana_bills: acc.total_banana_bills + f.banana_bill_count,
        total_banana_kg: round2(acc.total_banana_kg + f.banana_total_kg),
        total_bana_credit: round2(acc.total_bana_credit + f.bana_credit),
        total_item_debt_due: round2(acc.total_item_debt_due + f.balance_due),
      }),
      {
        total_farmers: 0,
        farmers_with_bills: 0,
        total_banana_bills: 0,
        total_banana_kg: 0,
        total_bana_credit: 0,
        total_item_debt_due: 0,
      }
    );

    return res.json({ farmers, totals });
  });

  // Separate list of all banana bills + settlements for a single farmer
  router.get('/banana/farmers/:id/bills', async (req, res) => {
    const id = Number(req.params.id);
    const farmer = await db.get('SELECT * FROM customers WHERE id = ?', id);
    if (!farmer) return res.status(404).json({ error: 'Farmer not found.' });

    const bills = await db.all(
      `SELECT bi.*, c.name AS customer_name, c.phone AS customer_phone,
              c.farmer_id AS customer_farmer_id, c.aadhaar_number AS customer_aadhaar_number,
              c.address AS customer_address, c.balance_due AS customer_balance_due,
              c.bana_credit AS customer_bana_credit
       FROM banana_intakes bi
       JOIN customers c ON c.id = bi.customer_id
       WHERE bi.customer_id = ?
       ORDER BY ${billDayExpr} DESC, bi.id DESC
       LIMIT 200`,
      id
    );

    const settlements = await db.all(
      `SELECT bs.*, c.name AS customer_name, c.phone AS customer_phone, c.farmer_id AS customer_farmer_id
       FROM banana_settlements bs
       JOIN customers c ON c.id = bs.customer_id
       WHERE bs.customer_id = ?
       ORDER BY bs.created_at DESC, bs.id DESC
       LIMIT 200`,
      id
    );

    return res.json({
      farmer: normalizeFarmer(farmer),
      bills: await enrichIntakesWithItems(db, bills),
      settlements: settlements.map(normalizeSettlement),
    });
  });

  // Dedicated Day-Wise Reports for Banana Procurement
  router.get('/banana/reports/daily', async (req, res) => {
    const defaults = defaultReportRange();
    const allTime = req.query.all === '1' || req.query.all === 'true';
    const from = String(req.query.from || defaults.from).trim();
    const to = String(req.query.to || defaults.to).trim();

    if (!allTime && (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
      return res.status(400).json({ error: 'Dates must use YYYY-MM-DD format.' });
    }

    const intakeWhere = allTime ? '' : `WHERE ${billDayExpr} >= ? AND ${billDayExpr} <= ?`;
    const settleWhere = allTime ? '' : `WHERE ${settleDayExpr} >= ? AND ${settleDayExpr} <= ?`;
    const dateParams = allTime ? [] : [from, to];

    const intakeRows = await db.all(
      `SELECT
         ${billDayExpr} AS day,
         COUNT(*) AS bill_count,
         COUNT(DISTINCT bi.customer_id) AS farmer_count,
         COALESCE(SUM(bi.bunches), 0) AS total_bunches,
         COALESCE(SUM(bi.net_weight_kg), 0) AS total_net_kg,
         COALESCE(SUM(bi.total_amount), 0) AS total_amount,
         COALESCE(SUM(bi.paid_now), 0) AS paid_now,
         COALESCE(SUM(bi.offset_to_debt), 0) AS offset_to_debt,
         COALESCE(SUM(bi.credited_amount), 0) AS credited_amount
       FROM banana_intakes bi
       ${intakeWhere}
       GROUP BY ${billDayExpr}
       ORDER BY day DESC`,
      ...dateParams
    );

    const settleRows = await db.all(
      `SELECT
         ${settleDayExpr} AS day,
         COUNT(*) AS settlement_count,
         COALESCE(SUM(CASE WHEN bs.settlement_type = 'DEBT_OFFSET' THEN bs.amount ELSE 0 END), 0) AS debt_offset_amount,
         COALESCE(SUM(CASE WHEN bs.settlement_type = 'CASH_PAYOUT' THEN bs.amount ELSE 0 END), 0) AS cash_payout,
         COALESCE(SUM(CASE WHEN bs.settlement_type = 'GPAY_PAYOUT' THEN bs.amount ELSE 0 END), 0) AS gpay_payout
       FROM banana_settlements bs
       ${settleWhere}
       GROUP BY ${settleDayExpr}`,
      ...dateParams
    );

    const byDay = new Map();
    function ensureDay(day) {
      if (!byDay.has(day)) {
        byDay.set(day, {
          date: day,
          bill_count: 0,
          farmer_count: 0,
          total_bunches: 0,
          total_net_kg: 0,
          total_amount: 0,
          paid_now: 0,
          offset_to_debt: 0,
          credited_amount: 0,
          settlement_count: 0,
          cash_payout: 0,
          gpay_payout: 0,
          total_payout: 0,
        });
      }
      return byDay.get(day);
    }

    for (const r of intakeRows) {
      const entry = ensureDay(r.day);
      entry.bill_count = Number(r.bill_count);
      entry.farmer_count = Number(r.farmer_count);
      entry.total_bunches = Number(r.total_bunches || 0);
      entry.total_net_kg = round2(r.total_net_kg);
      entry.total_amount = round2(r.total_amount);
      entry.paid_now = round2(r.paid_now);
      entry.offset_to_debt = round2(r.offset_to_debt);
      entry.credited_amount = round2(r.credited_amount);
    }

    for (const r of settleRows) {
      const entry = ensureDay(r.day);
      entry.settlement_count = Number(r.settlement_count);
      entry.cash_payout = round2(r.cash_payout);
      entry.gpay_payout = round2(r.gpay_payout);
      entry.total_payout = round2(Number(r.cash_payout) + Number(r.gpay_payout));
    }

    const days = Array.from(byDay.values()).sort((a, b) => b.date.localeCompare(a.date));
    const summary = days.reduce(
      (acc, d) => ({
        days_with_activity: acc.days_with_activity + 1,
        bill_count: acc.bill_count + d.bill_count,
        total_bunches: acc.total_bunches + d.total_bunches,
        total_net_kg: round2(acc.total_net_kg + d.total_net_kg),
        total_amount: round2(acc.total_amount + d.total_amount),
        paid_now: round2(acc.paid_now + d.paid_now),
        offset_to_debt: round2(acc.offset_to_debt + d.offset_to_debt),
        credited_amount: round2(acc.credited_amount + d.credited_amount),
        cash_payout: round2(acc.cash_payout + d.cash_payout),
        gpay_payout: round2(acc.gpay_payout + d.gpay_payout),
        total_payout: round2(acc.total_payout + d.total_payout),
      }),
      {
        days_with_activity: 0,
        bill_count: 0,
        total_bunches: 0,
        total_net_kg: 0,
        total_amount: 0,
        paid_now: 0,
        offset_to_debt: 0,
        credited_amount: 0,
        cash_payout: 0,
        gpay_payout: 0,
        total_payout: 0,
      }
    );

    return res.json({
      range: { from: allTime ? null : from, to: allTime ? null : to, all: allTime },
      summary,
      days,
    });
  });

  router.get('/banana/reports/day/:date', async (req, res) => {
    const dateStr = String(req.params.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD.' });
    }

    const intakes = await db.all(
      `SELECT bi.*, c.name AS customer_name, c.phone AS customer_phone,
              c.farmer_id AS customer_farmer_id, c.aadhaar_number AS customer_aadhaar_number,
              c.address AS customer_address, c.balance_due AS customer_balance_due,
              c.bana_credit AS customer_bana_credit
       FROM banana_intakes bi
       JOIN customers c ON c.id = bi.customer_id
       WHERE ${billDayExpr} = ?
       ORDER BY bi.created_at DESC, bi.id DESC`,
      dateStr
    );

    const settlements = await db.all(
      `SELECT bs.*, c.name AS customer_name, c.phone AS customer_phone, c.farmer_id AS customer_farmer_id
       FROM banana_settlements bs
       JOIN customers c ON c.id = bs.customer_id
       WHERE ${settleDayExpr} = ?
       ORDER BY bs.created_at DESC, bs.id DESC`,
      dateStr
    );

    return res.json({
      date: dateStr,
      intakes: await enrichIntakesWithItems(db, intakes),
      settlements: settlements.map(normalizeSettlement),
    });
  });

  router.get('/banana/intakes', async (req, res) => {
    const customerId = req.query.customer_id ? Number(req.query.customer_id) : null;
    const search = normalizeText(req.query.search || '');
    const billDate = String(req.query.bill_date || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));

    if (billDate && !/^\d{4}-\d{2}-\d{2}$/.test(billDate)) {
      return res.status(400).json({ error: 'bill_date must be YYYY-MM-DD.' });
    }
    if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
      return res.status(400).json({ error: 'from/to dates must be YYYY-MM-DD.' });
    }

    const clauses = [];
    const params = [];

    if (customerId) {
      clauses.push('bi.customer_id = ?');
      params.push(customerId);
    }
    if (billDate) {
      clauses.push(`${billDayExpr} = ?`);
      params.push(billDate);
    }
    if (from) {
      clauses.push(`${billDayExpr} >= ?`);
      params.push(from);
    }
    if (to) {
      clauses.push(`${billDayExpr} <= ?`);
      params.push(to);
    }
    if (search) {
      clauses.push(
        `(bi.receipt_no ${likeOp} ? OR bi.variety ${likeOp} ? OR ${billDayExpr} ${likeOp} ? OR c.name ${likeOp} ? OR c.phone ${likeOp} ? OR COALESCE(c.farmer_id, '') ${likeOp} ?)`
      );
      const like = `%${search}%`;
      params.push(like, like, like, like, like, like);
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
       ORDER BY ${billDayExpr} DESC, bi.created_at DESC, bi.id DESC
       LIMIT ?`,
      ...params,
      limit
    );

    return res.json({ intakes: await enrichIntakesWithItems(db, rows) });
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
    const [enriched] = await enrichIntakesWithItems(db, [row]);
    return res.json({ intake: enriched, settings });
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
    const parsed = parseAndValidateIntakePayload(req.body || {});
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const {
      customerId,
      preparedItems,
      varietySummary,
      totalBunches,
      totalGrossKg,
      totalDeductionKg,
      totalNetKg,
      effectiveRatePerKg,
      totalAmount,
      paymentMethod,
      paidNowInput,
      applyToDebtFlag,
      notes,
      billDate,
      customReceiptNo,
    } = parsed.data;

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
          const requestedPaid = round2(paidNowInput || 0);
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

        const receiptNo = customReceiptNo || (await generateReceiptNo(tx, billDate));
        if (customReceiptNo) {
          const dupReceipt = await tx.get(
            'SELECT id FROM banana_intakes WHERE LOWER(receipt_no) = LOWER(?)',
            receiptNo
          );
          if (dupReceipt) {
            const err = new Error(`Bill number ${receiptNo} already exists. Please use a unique bill number.`);
            err.status = 409;
            throw err;
          }
        }
        const intakeInfo = await tx.run(
          `INSERT INTO banana_intakes (
            receipt_no, bill_date, customer_id, variety, bunches, gross_weight_kg, deduction_kg, net_weight_kg,
            rate_per_kg, total_amount, payment_method, paid_now, offset_to_debt, credited_amount,
            notes, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          receiptNo,
          billDate,
          customerId,
          varietySummary,
          totalBunches,
          totalGrossKg,
          totalDeductionKg,
          totalNetKg,
          effectiveRatePerKg,
          totalAmount,
          paymentMethod,
          paidNow,
          offsetToDebt,
          creditedAmount,
          notes,
          req.admin.id
        );

        const intakeId = intakeInfo.lastInsertRowid;
        for (const item of preparedItems) {
          await tx.run(
            `INSERT INTO banana_intake_items (
              intake_id, variety, bunches, gross_weight_kg, deduction_kg, net_weight_kg, rate_per_kg, line_total
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            intakeId,
            item.variety,
            item.bunches,
            item.grossWeightKg,
            item.deductionKg,
            item.netWeightKg,
            item.ratePerKg,
            item.lineTotal
          );
        }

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
              customer_id, settlement_type, amount, intake_id, note, created_by
            ) VALUES (?, 'DEBT_OFFSET', ?, ?, ?, ?)`,
            customerId,
            offsetToDebt,
            intakeId,
            `Auto-adjusted toward item debt from ${receiptNo} (${totalNetKg} kg)`,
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
          intakeId
        );
        const [enrichedIntake] = await enrichIntakesWithItems(tx, [savedIntake]);
        const updatedCustomer = await tx.get('SELECT * FROM customers WHERE id = ?', customerId);

        return {
          intake: enrichedIntake,
          customer: normalizeFarmer(updatedCustomer),
        };
      });

      return res.status(201).json(created);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  // Edit existing banana bill (supports changing varieties, weights, rates, bill_date, bill#, settlement, or farmer)
  router.put('/banana/intakes/:id', async (req, res) => {
    const intakeId = Number(req.params.id);
    if (!intakeId || !Number.isFinite(intakeId)) {
      return res.status(400).json({ error: 'Invalid banana bill ID.' });
    }

    const parsed = parseAndValidateIntakePayload(req.body || {});
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }

    const {
      customerId,
      preparedItems,
      varietySummary,
      totalBunches,
      totalGrossKg,
      totalDeductionKg,
      totalNetKg,
      effectiveRatePerKg,
      totalAmount,
      paymentMethod,
      paidNowInput,
      applyToDebtFlag,
      notes,
      billDate,
      customReceiptNo,
    } = parsed.data;

    try {
      const updated = await db.transaction(async (tx) => {
        const existing = await tx.get('SELECT * FROM banana_intakes WHERE id = ?', intakeId);
        if (!existing) {
          const err = new Error('Banana intake bill not found.');
          err.status = 404;
          throw err;
        }

        const receiptNo = customReceiptNo || existing.receipt_no;
        if (receiptNo.toLowerCase() !== String(existing.receipt_no).toLowerCase()) {
          const dupReceipt = await tx.get(
            'SELECT id FROM banana_intakes WHERE LOWER(receipt_no) = LOWER(?) AND id != ?',
            receiptNo,
            intakeId
          );
          if (dupReceipt) {
            const err = new Error(`Bill number ${receiptNo} already exists.`);
            err.status = 409;
            throw err;
          }
        }

        let paidNow = 0;
        if (paymentMethod === 'CASH' || paymentMethod === 'GPAY') {
          paidNow = totalAmount;
        } else if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
          const requestedPaid = round2(paidNowInput || 0);
          if (!Number.isFinite(requestedPaid) || requestedPaid <= 0 || requestedPaid >= totalAmount) {
            const err = new Error(
              `Partial payout must be greater than ₹0 and less than total value (₹${totalAmount}).`
            );
            err.status = 400;
            throw err;
          }
          paidNow = requestedPaid;
        }

        const oldCustomerId = Number(existing.customer_id);
        const oldCustomer = await tx.get('SELECT * FROM customers WHERE id = ?', oldCustomerId);
        if (!oldCustomer) {
          const err = new Error('Original farmer record not found.');
          err.status = 404;
          throw err;
        }

        const revertedOldDebt = round2(Number(oldCustomer.balance_due) + Number(existing.offset_to_debt || 0));
        const revertedOldTotalPaid = Math.max(
          0,
          round2(Number(oldCustomer.total_paid || 0) - Number(existing.offset_to_debt || 0))
        );
        const revertedOldCredit = round2(
          Number(oldCustomer.bana_credit || 0) - Number(existing.credited_amount || 0)
        );

        let targetBaseDebt;
        let targetBasePaid;
        let targetBaseCredit;
        let targetCustomerName = oldCustomer.name;

        if (customerId !== oldCustomerId) {
          if (revertedOldCredit < 0) {
            const err = new Error(
              `Cannot reassign farmer because ${oldCustomer.name} has already paid out or converted bana_credit from this bill.`
            );
            err.status = 400;
            throw err;
          }
          const newCustomer = await tx.get('SELECT * FROM customers WHERE id = ?', customerId);
          if (!newCustomer) {
            const err = new Error('Selected farmer not found.');
            err.status = 404;
            throw err;
          }
          await tx.run(
            `UPDATE customers
             SET balance_due = ?, bana_credit = ?, total_paid = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            revertedOldDebt,
            revertedOldCredit,
            revertedOldTotalPaid,
            oldCustomerId
          );
          targetBaseDebt = round2(newCustomer.balance_due);
          targetBasePaid = round2(newCustomer.total_paid || 0);
          targetBaseCredit = round2(newCustomer.bana_credit || 0);
          targetCustomerName = newCustomer.name;
        } else {
          targetBaseDebt = revertedOldDebt;
          targetBasePaid = revertedOldTotalPaid;
          targetBaseCredit = revertedOldCredit;
        }

        if (paymentMethod === 'DEBT_OFFSET' && targetBaseDebt <= 0) {
          const err = new Error(
            `${targetCustomerName} has ₹0 pending item debt to offset. Choose "Add to bana_credit" or Cash/GPay.`
          );
          err.status = 400;
          throw err;
        }

        const unpaidRemainder = Math.max(0, round2(totalAmount - paidNow));
        const offsetToDebt = applyToDebtFlag ? Math.min(targetBaseDebt, unpaidRemainder) : 0;
        const creditedAmount = Math.max(0, round2(unpaidRemainder - offsetToDebt));

        const nextDebt = Math.max(0, round2(targetBaseDebt - offsetToDebt));
        const nextBanaCredit = round2(targetBaseCredit + creditedAmount);
        const nextTotalPaid = round2(targetBasePaid + offsetToDebt);

        if (nextBanaCredit < 0) {
          const err = new Error(
            `Cannot reduce credited bana_credit below what ${targetCustomerName} has already converted or paid out.`
          );
          err.status = 400;
          throw err;
        }

        await tx.run(
          `UPDATE customers
           SET balance_due = ?, bana_credit = ?, total_paid = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          nextDebt,
          nextBanaCredit,
          nextTotalPaid,
          customerId
        );

        await tx.run('DELETE FROM banana_settlements WHERE intake_id = ?', intakeId);
        if (offsetToDebt > 0) {
          await tx.run(
            `INSERT INTO banana_settlements (
              customer_id, settlement_type, amount, intake_id, note, created_by
            ) VALUES (?, 'DEBT_OFFSET', ?, ?, ?, ?)`,
            customerId,
            offsetToDebt,
            intakeId,
            `Auto-adjusted toward item debt from ${receiptNo} (${totalNetKg} kg)`,
            req.admin.id
          );
        }

        await tx.run(
          `UPDATE banana_intakes
           SET receipt_no = ?, bill_date = ?, customer_id = ?, variety = ?, bunches = ?,
               gross_weight_kg = ?, deduction_kg = ?, net_weight_kg = ?, rate_per_kg = ?,
               total_amount = ?, payment_method = ?, paid_now = ?, offset_to_debt = ?,
               credited_amount = ?, notes = ?
           WHERE id = ?`,
          receiptNo,
          billDate,
          customerId,
          varietySummary,
          totalBunches,
          totalGrossKg,
          totalDeductionKg,
          totalNetKg,
          effectiveRatePerKg,
          totalAmount,
          paymentMethod,
          paidNow,
          offsetToDebt,
          creditedAmount,
          notes,
          intakeId
        );

        await tx.run('DELETE FROM banana_intake_items WHERE intake_id = ?', intakeId);
        for (const item of preparedItems) {
          await tx.run(
            `INSERT INTO banana_intake_items (
              intake_id, variety, bunches, gross_weight_kg, deduction_kg, net_weight_kg, rate_per_kg, line_total
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            intakeId,
            item.variety,
            item.bunches,
            item.grossWeightKg,
            item.deductionKg,
            item.netWeightKg,
            item.ratePerKg,
            item.lineTotal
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
          intakeId
        );
        const [enrichedIntake] = await enrichIntakesWithItems(tx, [savedIntake]);
        const updatedCustomer = await tx.get('SELECT * FROM customers WHERE id = ?', customerId);

        return {
          intake: enrichedIntake,
          customer: normalizeFarmer(updatedCustomer),
        };
      });

      return res.json(updated);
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
