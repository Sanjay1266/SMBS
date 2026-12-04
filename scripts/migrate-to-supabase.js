const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const { createPostgresDatabase } = require('../server/src/db');

async function migrate() {
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (!databaseUrl || databaseUrl.includes('[YOUR-PASSWORD]')) {
    throw new Error('Set your real DATABASE_URL in .env before running migration.');
  }

  const sqlitePath = path.resolve(__dirname, '../data/smbs.db');
  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`Local SQLite DB not found at ${sqlitePath}`);
  }

  const sqlite = new DatabaseSync(sqlitePath);
  const pg = await createPostgresDatabase(databaseUrl);

  try {
    await pg.transaction(async (tx) => {
      // 1. Admins
      const admins = sqlite.prepare('SELECT * FROM admins').all();
      for (const a of admins) {
        await tx.run(
          `INSERT INTO admins (id, username, display_name, password_hash, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (username) DO NOTHING`,
          a.id, a.username, a.display_name, a.password_hash, a.created_at
        );
      }

      // 2. Shop settings
      const settings = sqlite.prepare('SELECT * FROM shop_settings WHERE id = 1').get();
      if (settings) {
        await tx.run(
          `UPDATE shop_settings
           SET shop_name = ?, tagline = ?, address = ?, phone = ?, gstin = ?
           WHERE id = 1`,
          settings.shop_name, settings.tagline, settings.address, settings.phone, settings.gstin
        );
      }

      // 3. Products
      const products = sqlite.prepare('SELECT * FROM products').all();
      for (const p of products) {
        await tx.run(
          `INSERT INTO products (
            id, name, category, brand, sku, unit, pack_size, batch_no, expiry_date,
            cost_price, selling_price, stock_qty, low_stock_threshold, image_url, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO NOTHING`,
          p.id, p.name, p.category, p.brand, p.sku, p.unit, p.pack_size, p.batch_no, p.expiry_date,
          p.cost_price, p.selling_price, p.stock_qty, p.low_stock_threshold, p.image_url || '',
          Boolean(p.is_active), p.created_at, p.updated_at
        );
      }

      // 4. Customers
      const customers = sqlite.prepare('SELECT * FROM customers').all();
      for (const c of customers) {
        await tx.run(
          `INSERT INTO customers (
            id, name, phone, address, notes, balance_due, total_purchased, total_paid, last_purchase_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (phone) DO NOTHING`,
          c.id, c.name, c.phone, c.address, c.notes, c.balance_due, c.total_purchased, c.total_paid,
          c.last_purchase_at || null, c.created_at, c.updated_at
        );
      }

      // 5. Sales & Sale Items
      const sales = sqlite.prepare('SELECT * FROM sales').all();
      for (const s of sales) {
        await tx.run(
          `INSERT INTO sales (
            id, invoice_no, customer_id, subtotal, discount_amount, total_amount,
            payment_method, cash_paid, gpay_paid, paid_amount, credit_amount, notes, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (invoice_no) DO NOTHING`,
          s.id, s.invoice_no, s.customer_id, s.subtotal, s.discount_amount, s.total_amount,
          s.payment_method, s.cash_paid, s.gpay_paid, s.paid_amount, s.credit_amount, s.notes, s.created_by, s.created_at
        );
      }

      const saleItems = sqlite.prepare('SELECT * FROM sale_items').all();
      for (const si of saleItems) {
        await tx.run(
          `INSERT INTO sale_items (id, sale_id, product_id, product_name, unit, qty, fixed_price, sold_price, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`,
          si.id, si.sale_id, si.product_id, si.product_name, si.unit, si.qty, si.fixed_price, si.sold_price, si.line_total
        );
      }

      // 6. Stock Movements & Customer Payments
      const moves = sqlite.prepare('SELECT * FROM stock_movements').all();
      for (const m of moves) {
        await tx.run(
          `INSERT INTO stock_movements (
            id, product_id, movement_type, qty_change, qty_after, unit_cost,
            reference_type, reference_id, supplier_or_note, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO NOTHING`,
          m.id, m.product_id, m.movement_type, m.qty_change, m.qty_after, m.unit_cost,
          m.reference_type, m.reference_id, m.supplier_or_note, m.created_by, m.created_at
        );
      }

      const payments = sqlite.prepare('SELECT * FROM customer_payments').all();
      for (const cp of payments) {
        await tx.run(
          `INSERT INTO customer_payments (
            id, customer_id, sale_id, amount, payment_method, is_full_settlement, note, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO NOTHING`,
          cp.id, cp.customer_id, cp.sale_id, cp.amount, cp.payment_method,
          Boolean(cp.is_full_settlement), cp.note, cp.created_by, cp.created_at
        );
      }

      // Sync IDENTITY sequences after explicit ID inserts
      for (const table of [
        'admins',
        'products',
        'stock_movements',
        'customers',
        'sales',
        'sale_items',
        'customer_payments',
      ]) {
        await tx.exec(
          `SELECT setval(pg_get_serial_sequence('public.${table}', 'id'), COALESCE((SELECT MAX(id) FROM public.${table}), 1), true)`
        );
      }
    });

    console.log('Successfully migrated local SQLite data to Supabase PostgreSQL!');
  } finally {
    sqlite.close();
    await pg.close();
  }
}

migrate().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
