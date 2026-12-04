const express = require('express');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function defaultDateRange() {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now.getTime() - 29 * 86400 * 1000);
  const from = fromDate.toISOString().slice(0, 10);
  return { from, to };
}

function createDashboardRouter(db) {
  const router = express.Router();
  const isPg = db.dialect === 'postgres';
  const activeLiteral = isPg ? 'TRUE' : '1';
  const saleDayExpr = isPg
    ? "((s.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text"
    : "date(s.created_at, 'localtime')";
  const payDayExpr = isPg
    ? "((cp.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text"
    : "date(cp.created_at, 'localtime')";
  const todayFilter = isPg
    ? "(created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date"
    : "date(created_at, 'localtime') = date('now', 'localtime')";
  const expiryClause = isPg
    ? "expiry_date != '' AND expiry_date::date <= (CURRENT_DATE + INTERVAL '90 days') ORDER BY expiry_date::date ASC"
    : "expiry_date != '' AND date(expiry_date) <= date('now', '+90 days') ORDER BY date(expiry_date) ASC";

  router.get('/dashboard', async (_req, res) => {
    const todaySales = await db.get(`
      SELECT
        COUNT(*) AS bill_count,
        COALESCE(SUM(total_amount), 0) AS total_sales,
        COALESCE(SUM(cash_paid), 0) AS cash_collected,
        COALESCE(SUM(gpay_paid), 0) AS gpay_collected,
        COALESCE(SUM(credit_amount), 0) AS credit_given
      FROM sales
      WHERE ${todayFilter}
    `);

    const todayDebtPayments = await db.get(`
      SELECT
        COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS cash_settled,
        COALESCE(SUM(CASE WHEN payment_method = 'GPAY' THEN amount ELSE 0 END), 0) AS gpay_settled,
        COALESCE(SUM(amount), 0) AS total_settled
      FROM customer_payments
      WHERE ${todayFilter}
    `);

    const overallStats = await db.get(`
      SELECT
        (SELECT COUNT(*) FROM products WHERE is_active = ${activeLiteral}) AS active_products,
        (SELECT COALESCE(SUM(stock_qty * cost_price), 0) FROM products WHERE is_active = ${activeLiteral}) AS inventory_cost_value,
        (SELECT COALESCE(SUM(stock_qty * selling_price), 0) FROM products WHERE is_active = ${activeLiteral}) AS inventory_retail_value,
        (SELECT COUNT(*) FROM products WHERE is_active = ${activeLiteral} AND stock_qty <= low_stock_threshold) AS low_stock_count,
        (SELECT COUNT(*) FROM customers) AS total_customers,
        (SELECT COUNT(*) FROM customers WHERE balance_due > 0) AS customers_with_balance,
        (SELECT COALESCE(SUM(balance_due), 0) FROM customers) AS total_outstanding_balance
    `);

    const lowStockProducts = await db.all(`
      SELECT id, name, category, brand, unit, pack_size, stock_qty, low_stock_threshold, selling_price
      FROM products
      WHERE is_active = ${activeLiteral} AND stock_qty <= low_stock_threshold
      ORDER BY stock_qty ASC, name ASC
      LIMIT 12
    `);

    const expiringSoon = await db.all(`
      SELECT id, name, category, batch_no, expiry_date, stock_qty, unit
      FROM products
      WHERE is_active = ${activeLiteral}
        AND ${expiryClause}
      LIMIT 10
    `);

    const topDebtors = await db.all(`
      SELECT id, name, phone, address, balance_due, last_purchase_at
      FROM customers
      WHERE balance_due > 0
      ORDER BY balance_due DESC
      LIMIT 8
    `);

    const recentSales = await db.all(`
      SELECT s.*, c.name AS customer_name, c.phone AS customer_phone
      FROM sales s
      LEFT JOIN customers c ON c.id = s.customer_id
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT 8
    `);

    return res.json({
      today: {
        bill_count: Number(todaySales.bill_count),
        total_sales: Number(todaySales.total_sales),
        cash_collected: Number(todaySales.cash_collected),
        gpay_collected: Number(todaySales.gpay_collected),
        credit_given: Number(todaySales.credit_given),
        cash_settled: Number(todayDebtPayments.cash_settled),
        gpay_settled: Number(todayDebtPayments.gpay_settled),
        total_settled: Number(todayDebtPayments.total_settled),
      },
      overview: {
        active_products: Number(overallStats.active_products),
        inventory_cost_value: Number(overallStats.inventory_cost_value),
        inventory_retail_value: Number(overallStats.inventory_retail_value),
        low_stock_count: Number(overallStats.low_stock_count),
        total_customers: Number(overallStats.total_customers),
        customers_with_balance: Number(overallStats.customers_with_balance),
        total_outstanding_balance: Number(overallStats.total_outstanding_balance),
      },
      lowStockProducts: lowStockProducts.map((p) => ({
        ...p,
        id: Number(p.id),
        stock_qty: Number(p.stock_qty),
        low_stock_threshold: Number(p.low_stock_threshold),
        selling_price: Number(p.selling_price),
      })),
      expiringSoon: expiringSoon.map((p) => ({
        ...p,
        id: Number(p.id),
        stock_qty: Number(p.stock_qty),
      })),
      topDebtors: topDebtors.map((c) => ({
        ...c,
        id: Number(c.id),
        balance_due: Number(c.balance_due),
      })),
      recentSales: recentSales.map((s) => ({
        ...s,
        id: Number(s.id),
        total_amount: Number(s.total_amount),
        credit_amount: Number(s.credit_amount),
      })),
    });
  });

  router.get('/reports/daily', async (req, res) => {
    const defaults = defaultDateRange();
    const allTime = req.query.all === '1' || req.query.all === 'true';
    const from = String(req.query.from || defaults.from).trim();
    const to = String(req.query.to || defaults.to).trim();

    if (!allTime && (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
      return res.status(400).json({ error: 'Dates must use YYYY-MM-DD format.' });
    }

    const saleWhere = allTime ? '' : `WHERE ${saleDayExpr} >= ? AND ${saleDayExpr} <= ?`;
    const payWhere = allTime ? '' : `WHERE ${payDayExpr} >= ? AND ${payDayExpr} <= ?`;
    const dateParams = allTime ? [] : [from, to];

    const salesRows = await db.all(
      `SELECT
         ${saleDayExpr} AS day,
         COUNT(*) AS bill_count,
         COALESCE(SUM(s.subtotal), 0) AS subtotal,
         COALESCE(SUM(s.discount_amount), 0) AS discount_total,
         COALESCE(SUM(s.total_amount), 0) AS total_sales,
         COALESCE(SUM(s.cash_paid), 0) AS cash_sales,
         COALESCE(SUM(s.gpay_paid), 0) AS gpay_sales,
         COALESCE(SUM(s.credit_amount), 0) AS credit_given
       FROM sales s
       ${saleWhere}
       GROUP BY ${saleDayExpr}
       ORDER BY day DESC`,
      ...dateParams
    );

    const profitRows = await db.all(
      `SELECT
         ${saleDayExpr} AS day,
         COALESCE(SUM(si.qty), 0) AS items_qty,
         COALESCE(SUM(si.line_total - (si.qty * COALESCE(p.cost_price, 0))), 0) AS gross_item_profit
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       LEFT JOIN products p ON p.id = si.product_id
       ${saleWhere}
       GROUP BY ${saleDayExpr}`,
      ...dateParams
    );

    const settlementRows = await db.all(
      `SELECT
         ${payDayExpr} AS day,
         COUNT(*) AS settlement_count,
         COALESCE(SUM(CASE WHEN cp.payment_method = 'CASH' THEN cp.amount ELSE 0 END), 0) AS cash_settled,
         COALESCE(SUM(CASE WHEN cp.payment_method = 'GPAY' THEN cp.amount ELSE 0 END), 0) AS gpay_settled,
         COALESCE(SUM(cp.amount), 0) AS total_settled
       FROM customer_payments cp
       ${payWhere}
       GROUP BY ${payDayExpr}`,
      ...dateParams
    );

    const byDay = new Map();
    function ensureDay(day) {
      if (!byDay.has(day)) {
        byDay.set(day, {
          date: day,
          bill_count: 0,
          items_qty: 0,
          subtotal: 0,
          discount_total: 0,
          total_sales: 0,
          cash_sales: 0,
          gpay_sales: 0,
          credit_given: 0,
          settlement_count: 0,
          cash_settled: 0,
          gpay_settled: 0,
          total_settled: 0,
          total_cash_received: 0,
          total_gpay_received: 0,
          total_collected: 0,
          estimated_profit: 0,
        });
      }
      return byDay.get(day);
    }

    for (const r of salesRows) {
      const entry = ensureDay(r.day);
      entry.bill_count = Number(r.bill_count);
      entry.subtotal = round2(r.subtotal);
      entry.discount_total = round2(r.discount_total);
      entry.total_sales = round2(r.total_sales);
      entry.cash_sales = round2(r.cash_sales);
      entry.gpay_sales = round2(r.gpay_sales);
      entry.credit_given = round2(r.credit_given);
    }

    for (const r of profitRows) {
      const entry = ensureDay(r.day);
      entry.items_qty = round2(r.items_qty);
      entry.estimated_profit = round2(Number(r.gross_item_profit) - entry.discount_total);
    }

    for (const r of settlementRows) {
      const entry = ensureDay(r.day);
      entry.settlement_count = Number(r.settlement_count);
      entry.cash_settled = round2(r.cash_settled);
      entry.gpay_settled = round2(r.gpay_settled);
      entry.total_settled = round2(r.total_settled);
    }

    const days = Array.from(byDay.values())
      .map((d) => {
        const totalCashReceived = round2(d.cash_sales + d.cash_settled);
        const totalGpayReceived = round2(d.gpay_sales + d.gpay_settled);
        return {
          ...d,
          total_cash_received: totalCashReceived,
          total_gpay_received: totalGpayReceived,
          total_collected: round2(totalCashReceived + totalGpayReceived),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const summary = days.reduce(
      (acc, d) => ({
        days_with_activity: acc.days_with_activity + 1,
        bill_count: acc.bill_count + d.bill_count,
        total_sales: round2(acc.total_sales + d.total_sales),
        cash_sales: round2(acc.cash_sales + d.cash_sales),
        gpay_sales: round2(acc.gpay_sales + d.gpay_sales),
        credit_given: round2(acc.credit_given + d.credit_given),
        total_settled: round2(acc.total_settled + d.total_settled),
        total_cash_received: round2(acc.total_cash_received + d.total_cash_received),
        total_gpay_received: round2(acc.total_gpay_received + d.total_gpay_received),
        total_collected: round2(acc.total_collected + d.total_collected),
        estimated_profit: round2(acc.estimated_profit + d.estimated_profit),
      }),
      {
        days_with_activity: 0,
        bill_count: 0,
        total_sales: 0,
        cash_sales: 0,
        gpay_sales: 0,
        credit_given: 0,
        total_settled: 0,
        total_cash_received: 0,
        total_gpay_received: 0,
        total_collected: 0,
        estimated_profit: 0,
      }
    );

    return res.json({
      range: { from: allTime ? null : from, to: allTime ? null : to, all: allTime },
      summary,
      days,
    });
  });

  router.get('/reports/day/:date', async (req, res) => {
    const dateStr = String(req.params.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD.' });
    }

    const sales = await db.all(
      `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE ${saleDayExpr} = ?
       ORDER BY s.created_at DESC, s.id DESC`,
      dateStr
    );

    const enrichedSales = [];
    for (const s of sales) {
      const items = await db.all('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC', s.id);
      enrichedSales.push({
        ...s,
        id: Number(s.id),
        subtotal: Number(s.subtotal),
        discount_amount: Number(s.discount_amount),
        total_amount: Number(s.total_amount),
        cash_paid: Number(s.cash_paid),
        gpay_paid: Number(s.gpay_paid),
        paid_amount: Number(s.paid_amount),
        credit_amount: Number(s.credit_amount),
        items: items.map((i) => ({
          ...i,
          id: Number(i.id),
          qty: Number(i.qty),
          fixed_price: Number(i.fixed_price),
          sold_price: Number(i.sold_price),
          line_total: Number(i.line_total),
        })),
      });
    }

    const settlements = await db.all(
      `SELECT cp.*, c.name AS customer_name, c.phone AS customer_phone
       FROM customer_payments cp
       JOIN customers c ON c.id = cp.customer_id
       WHERE ${payDayExpr} = ?
       ORDER BY cp.created_at DESC, cp.id DESC`,
      dateStr
    );

    return res.json({
      date: dateStr,
      sales: enrichedSales,
      settlements: settlements.map((p) => ({
        ...p,
        id: Number(p.id),
        customer_id: Number(p.customer_id),
        amount: Number(p.amount),
        is_full_settlement: p.is_full_settlement ? 1 : 0,
      })),
    });
  });

  return router;
}

module.exports = { createDashboardRouter };
