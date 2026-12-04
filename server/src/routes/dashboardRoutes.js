const express = require('express');

function createDashboardRouter(db) {
  const router = express.Router();
  const isPg = db.dialect === 'postgres';
  const activeLiteral = isPg ? 'TRUE' : '1';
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

  return router;
}

module.exports = { createDashboardRouter };
