const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');

const DEFAULT_DATA_DIR = path.resolve(__dirname, '../../data');
const SUPABASE_SCHEMA_PATH = path.resolve(__dirname, '../../supabase/schema.sql');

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

function toPgSql(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

const PG_ID_INSERT_TABLES = new Set([
  'admins',
  'products',
  'stock_movements',
  'customers',
  'sales',
  'sale_items',
  'customer_payments',
  'banana_intakes',
  'banana_intake_items',
  'banana_settlements',
]);

function maybeAddReturningId(sql) {
  const match = sql.match(/^\s*INSERT\s+INTO\s+(?:public\.)?([a-zA-Z_][a-zA-Z0-9_]*)/i);
  if (!match) return sql;
  const tableName = match[1].toLowerCase();
  if (!PG_ID_INSERT_TABLES.has(tableName) || /\bRETURNING\b/i.test(sql)) {
    return sql;
  }
  return `${sql.trim().replace(/;$/, '')} RETURNING id`;
}

function wrapSqliteClient(sqliteDb) {
  return {
    dialect: 'sqlite',
    async get(sql, ...params) {
      return sqliteDb.prepare(sql).get(...params);
    },
    async all(sql, ...params) {
      return sqliteDb.prepare(sql).all(...params);
    },
    async run(sql, ...params) {
      const info = sqliteDb.prepare(sql).run(...params);
      return {
        lastInsertRowid: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : undefined,
        changes: Number(info.changes || 0),
      };
    },
    async exec(sql) {
      sqliteDb.exec(sql);
    },
  };
}

function createSqliteAdapter(dbPathOverride) {
  const { DatabaseSync } = require('node:sqlite');
  const dbPath = dbPathOverride || process.env.SMBS_DB_PATH || path.join(DEFAULT_DATA_DIR, 'smbs.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA foreign_keys = ON;');

  sqliteDb.exec(`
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
      shop_name TEXT NOT NULL DEFAULT 'Sri Murugan Agro Agencies',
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
      image_url TEXT NOT NULL DEFAULT '',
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
      aadhaar_number TEXT,
      farmer_id TEXT,
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      balance_due REAL NOT NULL DEFAULT 0 CHECK (balance_due >= 0),
      bana_credit REAL NOT NULL DEFAULT 0 CHECK (bana_credit >= 0),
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

    CREATE TABLE IF NOT EXISTS banana_intakes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      bill_date TEXT NOT NULL DEFAULT '',
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      variety TEXT NOT NULL DEFAULT 'Banana',
      bunches INTEGER NOT NULL DEFAULT 0 CHECK (bunches >= 0),
      gross_weight_kg REAL NOT NULL DEFAULT 0 CHECK (gross_weight_kg >= 0),
      deduction_kg REAL NOT NULL DEFAULT 0 CHECK (deduction_kg >= 0),
      net_weight_kg REAL NOT NULL CHECK (net_weight_kg > 0),
      rate_per_kg REAL NOT NULL CHECK (rate_per_kg > 0),
      total_amount REAL NOT NULL CHECK (total_amount >= 0),
      payment_method TEXT NOT NULL CHECK (payment_method IN ('BANA_CREDIT', 'DEBT_OFFSET', 'CASH', 'GPAY', 'PARTIAL_CASH', 'PARTIAL_GPAY')),
      paid_now REAL NOT NULL DEFAULT 0 CHECK (paid_now >= 0),
      offset_to_debt REAL NOT NULL DEFAULT 0 CHECK (offset_to_debt >= 0),
      credited_amount REAL NOT NULL DEFAULT 0 CHECK (credited_amount >= 0),
      notes TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES admins(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS banana_intake_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      intake_id INTEGER NOT NULL REFERENCES banana_intakes(id) ON DELETE CASCADE,
      variety TEXT NOT NULL DEFAULT 'Banana',
      bunches INTEGER NOT NULL DEFAULT 0 CHECK (bunches >= 0),
      gross_weight_kg REAL NOT NULL DEFAULT 0 CHECK (gross_weight_kg >= 0),
      deduction_kg REAL NOT NULL DEFAULT 0 CHECK (deduction_kg >= 0),
      net_weight_kg REAL NOT NULL CHECK (net_weight_kg > 0),
      rate_per_kg REAL NOT NULL CHECK (rate_per_kg > 0),
      line_total REAL NOT NULL CHECK (line_total >= 0)
    );

    CREATE TABLE IF NOT EXISTS banana_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      settlement_type TEXT NOT NULL CHECK (settlement_type IN ('DEBT_OFFSET', 'CASH_PAYOUT', 'GPAY_PAYOUT')),
      amount REAL NOT NULL CHECK (amount > 0),
      sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
      intake_id INTEGER REFERENCES banana_intakes(id) ON DELETE SET NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES admins(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_banana_intake_items_intake ON banana_intake_items(intake_id);
    CREATE INDEX IF NOT EXISTS idx_banana_intakes_customer ON banana_intakes(customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_banana_intakes_bill_date ON banana_intakes(bill_date DESC);
    CREATE INDEX IF NOT EXISTS idx_banana_intakes_created_at ON banana_intakes(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_banana_settlements_customer ON banana_settlements(customer_id, created_at DESC);
  `);

  const productCols = sqliteDb.prepare('PRAGMA table_info(products)').all();
  if (!productCols.some((c) => c.name === 'image_url')) {
    sqliteDb.exec("ALTER TABLE products ADD COLUMN image_url TEXT NOT NULL DEFAULT '';");
  }

  const customerCols = sqliteDb.prepare('PRAGMA table_info(customers)').all();
  if (!customerCols.some((c) => c.name === 'aadhaar_number')) {
    sqliteDb.exec('ALTER TABLE customers ADD COLUMN aadhaar_number TEXT;');
  }
  if (!customerCols.some((c) => c.name === 'farmer_id')) {
    sqliteDb.exec('ALTER TABLE customers ADD COLUMN farmer_id TEXT;');
  }
  if (!customerCols.some((c) => c.name === 'bana_credit')) {
    sqliteDb.exec('ALTER TABLE customers ADD COLUMN bana_credit REAL NOT NULL DEFAULT 0;');
  }
  const bananaCols = sqliteDb.prepare('PRAGMA table_info(banana_intakes)').all();
  if (!bananaCols.some((c) => c.name === 'bill_date')) {
    sqliteDb.exec("ALTER TABLE banana_intakes ADD COLUMN bill_date TEXT NOT NULL DEFAULT '';");
  }
  const bananaSettleCols = sqliteDb.prepare('PRAGMA table_info(banana_settlements)').all();
  if (!bananaSettleCols.some((c) => c.name === 'intake_id')) {
    sqliteDb.exec('ALTER TABLE banana_settlements ADD COLUMN intake_id INTEGER;');
  }
  sqliteDb.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_aadhaar_unique
      ON customers(aadhaar_number) WHERE aadhaar_number IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_farmer_id_unique
      ON customers(farmer_id) WHERE farmer_id IS NOT NULL;
  `);

  const base = wrapSqliteClient(sqliteDb);
  const adapter = {
    ...base,
    rawSqlite: sqliteDb,
    async transaction(fn) {
      sqliteDb.exec('BEGIN IMMEDIATE');
      try {
        const res = await fn(base);
        sqliteDb.exec('COMMIT');
        return res;
      } catch (err) {
        try {
          sqliteDb.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    },
    async close() {
      sqliteDb.close();
    },
  };

  seedDefaultsSync(sqliteDb);
  return adapter;
}

function wrapPgRunner(runner) {
  return {
    dialect: 'postgres',
    async get(sql, ...params) {
      const res = await runner.query(toPgSql(sql), params);
      return res.rows[0];
    },
    async all(sql, ...params) {
      const res = await runner.query(toPgSql(sql), params);
      return res.rows;
    },
    async run(sql, ...params) {
      const preparedSql = maybeAddReturningId(toPgSql(sql));
      const res = await runner.query(preparedSql, params);
      return {
        lastInsertRowid: res.rows[0]?.id !== undefined ? Number(res.rows[0].id) : undefined,
        changes: Number(res.rowCount || 0),
      };
    },
    async exec(sql) {
      await runner.query(sql);
    },
  };
}

function buildPoolConfig(connectionString) {
  const isLocal =
    connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  const ssl = isLocal ? false : { rejectUnauthorized: false };

  const match = connectionString.match(/^postgres(?:ql)?:\/\/([^:]+):(.+)@([^@/]+)\/([^?]+)(?:\?(.*))?$/);
  if (match) {
    const [, user, rawPass, hostPort, database] = match;
    const [host, portStr] = hostPort.split(':');
    let password = rawPass;
    if (/%[0-9A-Fa-f]{2}/.test(rawPass)) {
      try {
        password = decodeURIComponent(rawPass);
      } catch {
        password = rawPass;
      }
    }
    return {
      user,
      password,
      host,
      port: portStr ? Number(portStr) : 5432,
      database,
      ssl,
    };
  }

  return { connectionString, ssl };
}

async function createPostgresDatabase(connectionString) {
  const pool = new Pool(buildPoolConfig(connectionString));

  // Ensure schema exists on Supabase Postgres
  if (fs.existsSync(SUPABASE_SCHEMA_PATH)) {
    const schemaSql = fs.readFileSync(SUPABASE_SCHEMA_PATH, 'utf8');
    await pool.query(schemaSql);
  }

  const base = wrapPgRunner(pool);
  const adapter = {
    ...base,
    pool,
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const txRunner = wrapPgRunner(client);
        const result = await fn(txRunner);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };

  await seedDefaultsAsync(adapter);
  return adapter;
}

function getStarterProducts() {
  return [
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
}

function seedDefaultsSync(sqliteDb) {
  const adminCount = sqliteDb.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
  let adminId = null;
  if (adminCount === 0) {
    const envUser = String(process.env.SMBS_ADMIN_USER || 'admin').trim();
    const envPass = String(process.env.SMBS_ADMIN_PASS || '');
    if (envUser && envPass) {
      const info = sqliteDb
        .prepare('INSERT INTO admins (username, display_name, password_hash) VALUES (?, ?, ?)')
        .run(envUser, 'Shop Admin', hashPassword(envPass));
      adminId = Number(info.lastInsertRowid);
    }
  } else {
    adminId = sqliteDb.prepare('SELECT id FROM admins ORDER BY id ASC LIMIT 1').get().id;
  }

  sqliteDb.prepare('INSERT OR IGNORE INTO shop_settings (id) VALUES (1)').run();

  if (process.env.SMBS_SEED_DEMO !== '1') {
    return;
  }

  const productCount = sqliteDb.prepare('SELECT COUNT(*) AS count FROM products').get().count;
  if (productCount === 0) {
    const insertProd = sqliteDb.prepare(`
      INSERT INTO products (
        name, category, brand, sku, unit, pack_size, batch_no, expiry_date,
        cost_price, selling_price, stock_qty, low_stock_threshold
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertMove = sqliteDb.prepare(`
      INSERT INTO stock_movements (
        product_id, movement_type, qty_change, qty_after, unit_cost,
        reference_type, supplier_or_note, created_by
      ) VALUES (?, 'IN', ?, ?, ?, 'OPENING_STOCK', 'Initial shop inventory', ?)
    `);

    for (const p of getStarterProducts()) {
      const res = insertProd.run(
        p.name, p.category, p.brand, p.sku, p.unit, p.pack_size,
        p.batch_no, p.expiry_date, p.cost_price, p.selling_price,
        p.stock_qty, p.low_stock_threshold
      );
      insertMove.run(Number(res.lastInsertRowid), p.stock_qty, p.stock_qty, p.cost_price, adminId);
    }
  }

  const customerCount = sqliteDb.prepare('SELECT COUNT(*) AS count FROM customers').get().count;
  if (customerCount === 0) {
    sqliteDb.prepare(`
      INSERT INTO customers (name, phone, address, notes)
      VALUES
        ('Sample Customer 1', '9000000001', 'Plot 14, Demo Road', 'Sample credit account'),
        ('Sample Customer 2', '9000000002', 'Main Market Area', 'Sample GPay buyer')
    `).run();
  }
}

async function seedDefaultsAsync(db) {
  const adminRow = await db.get('SELECT COUNT(*) AS count FROM admins');
  let adminId = null;
  if (Number(adminRow.count) === 0) {
    const envUser = String(process.env.SMBS_ADMIN_USER || 'admin').trim();
    const envPass = String(process.env.SMBS_ADMIN_PASS || '');
    if (envUser && envPass) {
      const info = await db.run(
        'INSERT INTO admins (username, display_name, password_hash) VALUES (?, ?, ?)',
        envUser,
        'Shop Admin',
        hashPassword(envPass)
      );
      adminId = info.lastInsertRowid;
    }
  } else {
    const first = await db.get('SELECT id FROM admins ORDER BY id ASC LIMIT 1');
    adminId = first?.id || null;
  }

  await db.run('INSERT INTO shop_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING');

  if (process.env.SMBS_SEED_DEMO !== '1') {
    return;
  }

  const prodRow = await db.get('SELECT COUNT(*) AS count FROM products');
  if (Number(prodRow.count) === 0) {
    for (const p of getStarterProducts()) {
      const res = await db.run(
        `INSERT INTO products (
          name, category, brand, sku, unit, pack_size, batch_no, expiry_date,
          cost_price, selling_price, stock_qty, low_stock_threshold
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.name, p.category, p.brand, p.sku, p.unit, p.pack_size,
        p.batch_no, p.expiry_date, p.cost_price, p.selling_price,
        p.stock_qty, p.low_stock_threshold
      );
      await db.run(
        `INSERT INTO stock_movements (
          product_id, movement_type, qty_change, qty_after, unit_cost,
          reference_type, supplier_or_note, created_by
        ) VALUES (?, 'IN', ?, ?, ?, 'OPENING_STOCK', 'Initial shop inventory', ?)`,
        res.lastInsertRowid,
        p.stock_qty,
        p.stock_qty,
        p.cost_price,
        adminId
      );
    }
  }
}

async function initDatabase(dbPathOverride) {
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();
  if (!dbPathOverride && databaseUrl && !databaseUrl.includes('[YOUR-PASSWORD]')) {
    console.log('Connecting SMBS to Supabase PostgreSQL...');
    return createPostgresDatabase(databaseUrl);
  }
  if (!dbPathOverride && process.env.VERCEL) {
    throw new Error(
      'DATABASE_URL environment variable is missing in Vercel Project Settings.'
    );
  }
  return createSqliteAdapter(dbPathOverride);
}

function createDatabase(dbPathOverride) {
  return createSqliteAdapter(dbPathOverride);
}

module.exports = {
  createDatabase,
  createPostgresDatabase,
  initDatabase,
  hashPassword,
  verifyPassword,
};
