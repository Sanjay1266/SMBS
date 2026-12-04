const express = require('express');

function createDashboardRouter(db) {
  const router = express.Router();

  router.get('/dashboard', (_req, res) => {
    const todaySales = db
      .prepare(`
        SELECT
          COUNT(*) AS bill_count,
          COALESCE(SUM(total_amount), 0) AS total_sales,
          COALESCE(SUM(cash_paid), 0) AS cash_collected,
          COALESCE(SUM(gpay_paid), 0) AS gpay_collected,
          COALESCE(SUM(credit_amount), 0) AS credit_given
        FROM sales
        WHERE date(created_at, 'localtime') = date('now', 'localtime')
      `)
      .get();

    const todayDebtPayments = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS cash_settled,
          COALESCE(SUM(CASE WHEN payment_method = 'GPAY' THEN amount ELSE 0 END), 0) AS gpay_settled,
          COALESCE(SUM(amount), 0) AS total_settled
        FROM customer_payments
        WHERE date(created_at, 'localtime') = date('now', 'localtime')
      `)
      .get();

    const overallStats = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM products WHERE is_active = 1) AS active_products,
          (SELECT COALESCE(SUM(stock_qty * cost_price), 0) FROM products WHERE is_active = 1) AS inventory_cost_value,
          (SELECT COALESCE(SUM(stock_qty * selling_price), 0) FROM products WHERE is_active = 1) AS inventory_retail_value,
          (SELECT COUNT(*) FROM products WHERE is_active = 1 AND stock_qty <= low_stock_threshold) AS low_stock_count,
          (SELECT COUNT(*) FROM customers) AS total_customers,
          (SELECT COUNT(*) FROM customers WHERE balance_due > 0) AS customers_with_balance,
          (SELECT COALESCE(SUM(balance_due), 0) FROM customers) AS total_outstanding_balance
      `)
      .get();

    const lowStockProducts = db
      .prepare(`
        SELECT id, name, category, brand, unit, pack_size, stock_qty, low_stock_threshold, selling_price
        FROM products
        WHERE is_active = 1 AND stock_qty <= low_stock_threshold
        ORDER BY stock_qty ASC, name ASC
        LIMIT 12
      `)
      .all();

    const expiringSoon = db
      .prepare(`
        SELECT id, name, category, batch_no, expiry_date, stock_qty, unit
        FROM products
        WHERE is_active = 1
          AND expiry_date != ''
          AND date(expiry_date) <= date('now', '+90 days')
        ORDER BY date(expiry_date) ASC
        LIMIT 10
      `)
      .all();

    const topDebtors = db
      .prepare(`
        SELECT id, name, phone, address, balance_due, last_purchase_at
        FROM customers
        WHERE balance_due > 0
        ORDER BY balance_due DESC
        LIMIT 8
      `)
      .all();

    const recentSales = db
      .prepare(`
        SELECT s.*, c.name AS customer_name, c.phone AS customer_phone
        FROM sales s
        LEFT JOIN customers c ON c.id = s.customer_id
        ORDER BY s.created_at DESC, s.id DESC
        LIMIT 8
      `)
      .all();

    return res.json({
      today: {
        ...todaySales,
        ...todayDebtPayments,
      },
      overview: overallStats,
      lowStockProducts,
      expiringSoon,
      topDebtors,
      recentSales,
    });
  });

  return router;
}

module.exports = { createDashboardRouter };
