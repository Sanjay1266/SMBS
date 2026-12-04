const express = require('express');
const { runInTransaction } = require('../db');

const VALID_CATEGORIES = new Set([
  'Pesticide',
  'Insecticide',
  'Fertilizer',
  'Herbicide',
  'Fungicide',
  'Seeds',
  'Other',
]);

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function createProductRouter(db) {
  const router = express.Router();

  router.get('/products', (req, res) => {
    const search = String(req.query.search || '').trim();
    const category = String(req.query.category || '').trim();
    const lowStockOnly = req.query.lowStock === '1' || req.query.lowStock === 'true';
    const includeInactive = req.query.includeInactive === '1';

    const clauses = [];
    const params = [];

    if (!includeInactive) {
      clauses.push('is_active = 1');
    }
    if (category && category !== 'ALL') {
      clauses.push('category = ?');
      params.push(category);
    }
    if (search) {
      clauses.push('(name LIKE ? OR brand LIKE ? OR sku LIKE ? OR batch_no LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    if (lowStockOnly) {
      clauses.push('stock_qty <= low_stock_threshold');
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const products = db
      .prepare(`SELECT * FROM products ${whereSql} ORDER BY name COLLATE NOCASE ASC`)
      .all(...params);

    return res.json({ products });
  });

  router.post('/products', (req, res) => {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const category = String(body.category || 'Pesticide').trim();
    const brand = String(body.brand || '').trim();
    const sku = String(body.sku || '').trim();
    const unit = String(body.unit || 'Litre').trim();
    const packSize = String(body.pack_size || '').trim();
    const batchNo = String(body.batch_no || '').trim();
    const expiryDate = String(body.expiry_date || '').trim();
    const costPrice = round2(body.cost_price ?? 0);
    const sellingPrice = round2(body.selling_price ?? NaN);
    const initialStock = round2(body.stock_qty ?? 0);
    const lowStockThreshold = round2(body.low_stock_threshold ?? 5);

    if (!name) return res.status(400).json({ error: 'Product name is required.' });
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'Invalid product category.' });
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      return res.status(400).json({ error: 'Valid fixed selling price is required.' });
    }
    if (!Number.isFinite(costPrice) || costPrice < 0) {
      return res.status(400).json({ error: 'Cost price cannot be negative.' });
    }
    if (!Number.isFinite(initialStock) || initialStock < 0) {
      return res.status(400).json({ error: 'Initial stock quantity cannot be negative.' });
    }

    const created = runInTransaction(db, () => {
      const info = db
        .prepare(`
          INSERT INTO products (
            name, category, brand, sku, unit, pack_size, batch_no, expiry_date,
            cost_price, selling_price, stock_qty, low_stock_threshold
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          name,
          category,
          brand,
          sku,
          unit,
          packSize,
          batchNo,
          expiryDate,
          costPrice,
          sellingPrice,
          initialStock,
          Number.isFinite(lowStockThreshold) && lowStockThreshold >= 0 ? lowStockThreshold : 5
        );

      const productId = Number(info.lastInsertRowid);
      if (initialStock > 0) {
        db.prepare(`
          INSERT INTO stock_movements (
            product_id, movement_type, qty_change, qty_after, unit_cost,
            reference_type, supplier_or_note, created_by
          ) VALUES (?, 'IN', ?, ?, ?, 'OPENING_STOCK', 'Initial stock added on product creation', ?)
        `).run(productId, initialStock, initialStock, costPrice, req.admin.id);
      }

      return db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    });

    return res.status(201).json({ product: created });
  });

  router.put('/products/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    const body = req.body || {};
    const name = body.name !== undefined ? String(body.name).trim() : existing.name;
    const category = body.category !== undefined ? String(body.category).trim() : existing.category;
    const brand = body.brand !== undefined ? String(body.brand).trim() : existing.brand;
    const sku = body.sku !== undefined ? String(body.sku).trim() : existing.sku;
    const unit = body.unit !== undefined ? String(body.unit).trim() : existing.unit;
    const packSize = body.pack_size !== undefined ? String(body.pack_size).trim() : existing.pack_size;
    const batchNo = body.batch_no !== undefined ? String(body.batch_no).trim() : existing.batch_no;
    const expiryDate = body.expiry_date !== undefined ? String(body.expiry_date).trim() : existing.expiry_date;
    const costPrice = body.cost_price !== undefined ? round2(body.cost_price) : existing.cost_price;
    const sellingPrice = body.selling_price !== undefined ? round2(body.selling_price) : existing.selling_price;
    const lowStockThreshold =
      body.low_stock_threshold !== undefined
        ? round2(body.low_stock_threshold)
        : existing.low_stock_threshold;
    const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;

    if (!name) return res.status(400).json({ error: 'Product name is required.' });
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'Invalid product category.' });
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      return res.status(400).json({ error: 'Valid fixed selling price is required.' });
    }

    db.prepare(`
      UPDATE products
      SET name = ?, category = ?, brand = ?, sku = ?, unit = ?, pack_size = ?,
          batch_no = ?, expiry_date = ?, cost_price = ?, selling_price = ?,
          low_stock_threshold = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      name,
      category,
      brand,
      sku,
      unit,
      packSize,
      batchNo,
      expiryDate,
      costPrice,
      sellingPrice,
      lowStockThreshold,
      isActive,
      id
    );

    const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    return res.json({ product: updated });
  });

  router.delete('/products/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    const usedInSales = db.prepare('SELECT COUNT(*) AS count FROM sale_items WHERE product_id = ?').get(id).count;
    if (usedInSales > 0) {
      db.prepare("UPDATE products SET is_active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
      return res.json({ archived: true, message: 'Product has sales history so it was archived instead of deleted.' });
    }

    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    return res.json({ deleted: true });
  });

  router.post('/products/:id/stock', (req, res) => {
    const id = Number(req.params.id);
    const type = String(req.body?.movement_type || 'IN').toUpperCase();
    const qty = round2(req.body?.quantity ?? NaN);
    const note = String(req.body?.note || '').trim();
    const unitCost = req.body?.unit_cost !== undefined ? round2(req.body.unit_cost) : null;

    if (!['IN', 'ADJUSTMENT'].includes(type)) {
      return res.status(400).json({ error: 'Movement type must be IN or ADJUSTMENT.' });
    }
    if (!Number.isFinite(qty) || qty === 0) {
      return res.status(400).json({ error: 'Non-zero quantity is required.' });
    }
    if (type === 'IN' && qty < 0) {
      return res.status(400).json({ error: 'Stock-In quantity must be positive.' });
    }

    try {
      const result = runInTransaction(db, () => {
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
        if (!product) {
          const err = new Error('Product not found.');
          err.status = 404;
          throw err;
        }

        const nextQty = round2(product.stock_qty + qty);
        if (nextQty < 0) {
          const err = new Error(`Stock cannot go below zero. Current stock: ${product.stock_qty}`);
          err.status = 400;
          throw err;
        }

        const effectiveCost = unitCost !== null && Number.isFinite(unitCost) && unitCost >= 0 ? unitCost : product.cost_price;

        db.prepare(`
          UPDATE products
          SET stock_qty = ?, cost_price = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(nextQty, effectiveCost, id);

        db.prepare(`
          INSERT INTO stock_movements (
            product_id, movement_type, qty_change, qty_after, unit_cost,
            reference_type, supplier_or_note, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          type,
          qty,
          nextQty,
          effectiveCost,
          type === 'IN' ? 'RESTOCK' : 'MANUAL_ADJUSTMENT',
          note || (type === 'IN' ? 'Stock received' : 'Manual stock adjustment'),
          req.admin.id
        );

        return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
      });

      return res.json({ product: result });
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  router.get('/products/:id/movements', (req, res) => {
    const id = Number(req.params.id);
    const movements = db
      .prepare(`
        SELECT sm.*, p.name AS product_name, p.unit
        FROM stock_movements sm
        JOIN products p ON p.id = sm.product_id
        WHERE sm.product_id = ?
        ORDER BY sm.created_at DESC, sm.id DESC
        LIMIT 100
      `)
      .all(id);
    return res.json({ movements });
  });

  router.get('/inventory/movements', (req, res) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));
    const movements = db
      .prepare(`
        SELECT sm.*, p.name AS product_name, p.category, p.unit
        FROM stock_movements sm
        JOIN products p ON p.id = sm.product_id
        ORDER BY sm.created_at DESC, sm.id DESC
        LIMIT ?
      `)
      .all(limit);
    return res.json({ movements });
  });

  return router;
}

module.exports = { createProductRouter };
