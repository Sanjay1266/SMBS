const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DATA_DIR = path.resolve(__dirname, '../../data');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function createDatabase(dbPathOverride) {
  const dbPath = dbPathOverride || process.env.SMBS_DB_PATH || path.join(DEFAULT_DATA_DIR, 'smbs.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shop_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name TEXT NOT NULL DEFAULT 'My Agro Center',
      tagline TEXT NOT NULL DEFAULT 'Pesticides, Insecticides & Fertilizers',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Pesticide', 'Insecticide', 'Fertilizer', 'Herbicide', 'Fungicide', 'Seeds', 'Other')),
      brand TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'Litre',
      pack_size TEXT NOT NULL DEFAULT '',
      batch_no TEXT NOT NULL DEFAULT '',
      expiry_date TEXT NOT NULL DEFAULT '',
      cost_price REAL NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
      selling_price REAL NOT NULL CHECK (selling_price >= 0),
      stock_qty REAL NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
      low_stock_threshold REAL NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      movement_type TEXT NOT NULL CHECK (movement_type IN ('IN', 'OUT', 'ADJUSTMENT')),
      qty_change REAL NOT NULL,
      qty_after REAL NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      reference_type TEXT NOT NULL DEFAULT '',
      reference_id INTEGER,
      supplier_or_note TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES admins(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      balance_due REAL NOT NULL DEFAULT 0 CHECK (balance_due >= 0),
      total_purchased REAL NOT NULL DEFAULT 0,
      total_paid REAL NOT NULL DEFAULT 0,
      last_purchase_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'GPAY', 'CREDIT', 'PARTIAL_CASH', 'PARTIAL_GPAY')),
      cash_paid REAL NOT NULL DEFAULT 0,
      gpay_paid REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      credit_amount REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES admins(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      unit TEXT NOT NULL,
      qty REAL NOT NULL CHECK (qty > 0),
      fixed_price REAL NOT NULL,
      sold_price REAL NOT NULL CHECK (sold_price >= 0),
      line_total REAL NOT NULL CHECK (line_total >= 0)
    );

    CREATE TABLE IF NOT EXISTS customer_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'GPAY')),
      is_full_settlement INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES admins(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_customer_payments_customer ON customer_payments(customer_id, created_at DESC);
  `);

  seedDefaults(db);
  return db;
}

function seedDefaults(db) {
  const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
  let adminId = null;
  if (adminCount === 0) {
    const envUser = String(process.env.SMBS_ADMIN_USER || 'admin').trim();
    const envPass = String(process.env.SMBS_ADMIN_PASS || '');
    if (envUser && envPass) {
      const info = db
        .prepare('INSERT INTO admins (username, display_name, password_hash) VALUES (?, ?, ?)')
        .run(envUser, 'Shop Admin', hashPassword(envPass));
      adminId = Number(info.lastInsertRowid);
    }
  } else {
    adminId = db.prepare('SELECT id FROM admins ORDER BY id ASC LIMIT 1').get().id;
  }

  db.prepare('INSERT OR IGNORE INTO shop_settings (id) VALUES (1)').run();

  if (process.env.SMBS_SEED_DEMO !== '1') {
    return;
  }

  const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
  if (productCount === 0) {
    const starterProducts = [
      {
        name: 'Confidor Super (Imidacloprid 30.5% SC)',
        category: 'Insecticide',
        brand: 'Bayer',
        sku: 'INS-101',
        unit: 'Bottle',
        pack_size: '250 ml',
        batch_no: 'B26-041',
        expiry_date: '2028-03-31',
        cost_price: 420,
        selling_price: 510,
        stock_qty: 28,
        low_stock_threshold: 6,
      },
      {
        name: 'Coragen (Chlorantraniliprole 18.5% SC)',
        category: 'Insecticide',
        brand: 'FMC',
        sku: 'INS-102',
        unit: 'Bottle',
        pack_size: '150 ml',
        batch_no: 'F26-119',
        expiry_date: '2028-06-30',
        cost_price: 1450,
        selling_price: 1680,
        stock_qty: 14,
        low_stock_threshold: 5,
      },
      {
        name: 'NeemAzal Botanical Pesticide',
        category: 'Pesticide',
        brand: 'EID Parry',
        sku: 'PES-201',
        unit: 'Litre',
        pack_size: '1 Litre',
        batch_no: 'P26-088',
        expiry_date: '2027-11-30',
        cost_price: 620,
        selling_price: 750,
        stock_qty: 18,
        low_stock_threshold: 5,
      },
      {
        name: 'IFFCO Nano Urea Liquid',
        category: 'Fertilizer',
        brand: 'IFFCO',
        sku: 'FER-301',
        unit: 'Bottle',
        pack_size: '500 ml',
        batch_no: 'U26-712',
        expiry_date: '2028-09-30',
        cost_price: 205,
        selling_price: 240,
        stock_qty: 45,
        low_stock_threshold: 10,
      },
      {
        name: 'DAP 18-46-0 Granular Fertilizer',
        category: 'Fertilizer',
        brand: 'Coromandel',
        sku: 'FER-302',
        unit: 'Bag',
        pack_size: '50 Kg',
        batch_no: 'D26-504',
        expiry_date: '2029-01-31',
        cost_price: 1280,
        selling_price: 1350,
        stock_qty: 22,
        low_stock_threshold: 8,
      },
      {
        name: 'Roundup (Glyphosate 41% SL)',
        category: 'Herbicide',
        brand: 'Bayer',
        sku: 'HRB-401',
        unit: 'Litre',
        pack_size: '1 Litre',
        batch_no: 'R26-205',
        expiry_date: '2028-04-30',
        cost_price: 390,
        selling_price: 470,
        stock_qty: 4,
        low_stock_threshold: 6,
      },
    ];

    const insertProd = db.prepare(`
      INSERT INTO products (
        name, category, brand, sku, unit, pack_size, batch_no, expiry_date,
        cost_price, selling_price, stock_qty, low_stock_threshold
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (
        product_id, movement_type, qty_change, qty_after, unit_cost,
        reference_type, supplier_or_note, created_by
      ) VALUES (?, 'IN', ?, ?, ?, 'OPENING_STOCK', 'Initial shop inventory', ?)
    `);

    for (const p of starterProducts) {
      const res = insertProd.run(
        p.name, p.category, p.brand, p.sku, p.unit, p.pack_size,
        p.batch_no, p.expiry_date, p.cost_price, p.selling_price,
        p.stock_qty, p.low_stock_threshold
      );
      insertMove.run(Number(res.lastInsertRowid), p.stock_qty, p.stock_qty, p.cost_price, adminId);
    }
  }

  const customerCount = db.prepare('SELECT COUNT(*) AS count FROM customers').get().count;
  if (customerCount === 0) {
    db.prepare(`
      INSERT INTO customers (name, phone, address, notes)
      VALUES
        ('Sample Customer 1', '9000000001', 'Plot 14, Demo Road', 'Sample credit account'),
        ('Sample Customer 2', '9000000002', 'Main Market Area', 'Sample GPay buyer')
    `).run();
  }
}

function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

module.exports = {
  createDatabase,
  hashPassword,
  verifyPassword,
  runInTransaction,
};
