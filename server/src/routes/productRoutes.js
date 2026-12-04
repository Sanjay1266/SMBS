const express = require('express');
const { isSupabaseStorageConfigured, uploadProductImage } = require('../supabaseStorage');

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

function normalizeText(val) {
  return String(val || '').trim().replace(/\s+/g, ' ');
}

function normalizeSku(val) {
  return String(val || '').trim().replace(/\s+/g, '').toUpperCase();
}

function normalizeProduct(p) {
  if (!p) return p;
  return {
    ...p,
    id: Number(p.id),
    cost_price: Number(p.cost_price),
    selling_price: Number(p.selling_price),
    stock_qty: Number(p.stock_qty),
    low_stock_threshold: Number(p.low_stock_threshold),
    is_active: p.is_active ? 1 : 0,
  };
}

function createProductRouter(db) {
  const router = express.Router();
  const isPg = db.dialect === 'postgres';
  const likeOp = isPg ? 'ILIKE' : 'LIKE';
  const activeLiteral = isPg ? 'TRUE' : '1';
  const inactiveVal = isPg ? false : 0;
  const orderByName = isPg ? 'ORDER BY LOWER(name) ASC' : 'ORDER BY name COLLATE NOCASE ASC';

  router.post('/products/upload-image', async (req, res) => {
    if (!isSupabaseStorageConfigured()) {
      return res.status(400).json({
        error: 'Supabase Storage is not configured. Add SUPABASE_SECRET_KEY in .env to enable uploads.',
      });
    }
    try {
      const result = await uploadProductImage({
        filename: req.body?.filename,
        contentType: req.body?.contentType,
        dataBase64: req.body?.dataBase64,
      });
      return res.json(result);
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  router.get('/products/suggest', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const category = String(req.query.category || '').trim();
    const limit = Math.min(20, Math.max(1, Number(req.query.limit || 8)));

    const clauses = [`is_active = ${activeLiteral}`];
    const params = [];

    if (category && category !== 'ALL') {
      clauses.push('category = ?');
      params.push(category);
    }

    if (q) {
      clauses.push(
        `(name ${likeOp} ? OR brand ${likeOp} ? OR sku ${likeOp} ? OR category ${likeOp} ? OR batch_no ${likeOp} ?)`
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }

    const prefix = `${q}%`;
    const orderSql = q
      ? `ORDER BY CASE WHEN name ${likeOp} ? THEN 0 WHEN brand ${likeOp} ? THEN 1 ELSE 2 END, ${
          isPg ? 'LOWER(name) ASC' : 'name COLLATE NOCASE ASC'
        }`
      : `ORDER BY stock_qty DESC, ${isPg ? 'LOWER(name) ASC' : 'name COLLATE NOCASE ASC'}`;
    const orderParams = q ? [prefix, prefix] : [];

    const rows = await db.all(
      `SELECT id, name, category, brand, sku, unit, pack_size, selling_price, stock_qty, low_stock_threshold, image_url
       FROM products
       WHERE ${clauses.join(' AND ')}
       ${orderSql}
       LIMIT ?`,
      ...params,
      ...orderParams,
      limit
    );

    return res.json({ suggestions: rows.map(normalizeProduct) });
  });

  router.get('/products', async (req, res) => {
    const search = String(req.query.search || '').trim();
    const category = String(req.query.category || '').trim();
    const lowStockOnly = req.query.lowStock === '1' || req.query.lowStock === 'true';
    const includeInactive = req.query.includeInactive === '1';

    const clauses = [];
    const params = [];

    if (!includeInactive) {
      clauses.push(`is_active = ${activeLiteral}`);
    }
    if (category && category !== 'ALL') {
      clauses.push('category = ?');
      params.push(category);
    }
    if (search) {
      clauses.push(
        `(name ${likeOp} ? OR brand ${likeOp} ? OR sku ${likeOp} ? OR batch_no ${likeOp} ?)`
      );
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    if (lowStockOnly) {
      clauses.push('stock_qty <= low_stock_threshold');
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const products = await db.all(`SELECT * FROM products ${whereSql} ${orderByName}`, ...params);

    return res.json({ products: products.map(normalizeProduct) });
  });

  async function findProductConflict({ name, packSize, unit, sku }, excludeId = null) {
    const idGuard = excludeId !== null ? ' AND id != ?' : '';
    const idParams = excludeId !== null ? [excludeId] : [];

    if (sku) {
      const skuMatch = await db.get(
        `SELECT * FROM products WHERE is_active = ${activeLiteral} AND LOWER(sku) = LOWER(?)${idGuard}`,
        sku,
        ...idParams
      );
      if (skuMatch) {
        return {
          duplicateField: 'sku',
          error: `SKU "${sku}" is already assigned to "${skuMatch.name}".`,
          existingProduct: normalizeProduct(skuMatch),
        };
      }
    }

    const sameProduct = await db.get(
      `SELECT * FROM products
       WHERE is_active = ${activeLiteral}
         AND LOWER(name) = LOWER(?)
         AND LOWER(pack_size) = LOWER(?)
         AND LOWER(unit) = LOWER(?)${idGuard}`,
      name,
      packSize,
      unit,
      ...idParams
    );
    if (sameProduct) {
      const packLabel = [packSize, unit].filter(Boolean).join(' ');
      return {
        duplicateField: 'name',
        error: `"${sameProduct.name}" (${packLabel}) already exists with ${sameProduct.stock_qty} ${sameProduct.unit} in stock. Use Restock (+ In) or Edit instead.`,
        existingProduct: normalizeProduct(sameProduct),
      };
    }

    return null;
  }

  router.post('/products', async (req, res) => {
    const body = req.body || {};
    const name = normalizeText(body.name);
    const category = normalizeText(body.category || 'Pesticide');
    const brand = normalizeText(body.brand);
    const sku = normalizeSku(body.sku);
    const unit = normalizeText(body.unit || 'Litre');
    const packSize = normalizeText(body.pack_size);
    const batchNo = normalizeText(body.batch_no);
    const expiryDate = String(body.expiry_date || '').trim();
    const costPrice = round2(body.cost_price ?? 0);
    const sellingPrice = round2(body.selling_price ?? NaN);
    const initialStock = round2(body.stock_qty ?? 0);
    const lowStockThreshold = round2(body.low_stock_threshold ?? 5);
    const imageUrl = String(body.image_url || '').trim();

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

    const conflict = await findProductConflict({ name, packSize, unit, sku });
    if (conflict) {
      return res.status(409).json(conflict);
    }

    const created = await db.transaction(async (tx) => {
      const info = await tx.run(
        `INSERT INTO products (
          name, category, brand, sku, unit, pack_size, batch_no, expiry_date,
          cost_price, selling_price, stock_qty, low_stock_threshold, image_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        Number.isFinite(lowStockThreshold) && lowStockThreshold >= 0 ? lowStockThreshold : 5,
        imageUrl
      );

      const productId = info.lastInsertRowid;
      if (initialStock > 0) {
        await tx.run(
          `INSERT INTO stock_movements (
            product_id, movement_type, qty_change, qty_after, unit_cost,
            reference_type, supplier_or_note, created_by
          ) VALUES (?, 'IN', ?, ?, ?, 'OPENING_STOCK', 'Initial stock added on product creation', ?)`,
          productId,
          initialStock,
          initialStock,
          costPrice,
          req.admin.id
        );
      }

      return tx.get('SELECT * FROM products WHERE id = ?', productId);
    });

    return res.status(201).json({ product: normalizeProduct(created) });
  });

  router.put('/products/:id', async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM products WHERE id = ?', id);
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    const body = req.body || {};
    const name = body.name !== undefined ? normalizeText(body.name) : existing.name;
    const category = body.category !== undefined ? normalizeText(body.category) : existing.category;
    const brand = body.brand !== undefined ? normalizeText(body.brand) : existing.brand;
    const sku = body.sku !== undefined ? normalizeSku(body.sku) : existing.sku;
    const unit = body.unit !== undefined ? normalizeText(body.unit) : existing.unit;
    const packSize = body.pack_size !== undefined ? normalizeText(body.pack_size) : existing.pack_size;
    const batchNo = body.batch_no !== undefined ? normalizeText(body.batch_no) : existing.batch_no;
    const expiryDate = body.expiry_date !== undefined ? String(body.expiry_date).trim() : existing.expiry_date;
    const costPrice = body.cost_price !== undefined ? round2(body.cost_price) : Number(existing.cost_price);
    const sellingPrice = body.selling_price !== undefined ? round2(body.selling_price) : Number(existing.selling_price);
    const lowStockThreshold =
      body.low_stock_threshold !== undefined
        ? round2(body.low_stock_threshold)
        : Number(existing.low_stock_threshold);
    const imageUrl = body.image_url !== undefined ? String(body.image_url).trim() : existing.image_url;
    const isActive =
      body.is_active !== undefined
        ? isPg
          ? Boolean(body.is_active)
          : body.is_active
          ? 1
          : 0
        : existing.is_active;

    if (!name) return res.status(400).json({ error: 'Product name is required.' });
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'Invalid product category.' });
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      return res.status(400).json({ error: 'Valid fixed selling price is required.' });
    }

    const conflict = await findProductConflict({ name, packSize, unit, sku }, id);
    if (conflict) {
      return res.status(409).json(conflict);
    }

    await db.run(
      `UPDATE products
       SET name = ?, category = ?, brand = ?, sku = ?, unit = ?, pack_size = ?,
           batch_no = ?, expiry_date = ?, cost_price = ?, selling_price = ?,
           low_stock_threshold = ?, image_url = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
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
      imageUrl,
      isActive,
      id
    );

    const updated = await db.get('SELECT * FROM products WHERE id = ?', id);
    return res.json({ product: normalizeProduct(updated) });
  });

  router.delete('/products/:id', async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM products WHERE id = ?', id);
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    const usedRow = await db.get('SELECT COUNT(*) AS count FROM sale_items WHERE product_id = ?', id);
    if (Number(usedRow.count) > 0) {
      await db.run(
        'UPDATE products SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        inactiveVal,
        id
      );
      return res.json({ archived: true, message: 'Product has sales history so it was archived instead of deleted.' });
    }

    await db.run('DELETE FROM products WHERE id = ?', id);
    return res.json({ deleted: true });
  });

  router.post('/products/:id/stock', async (req, res) => {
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
      const result = await db.transaction(async (tx) => {
        const product = await tx.get('SELECT * FROM products WHERE id = ?', id);
        if (!product) {
          const err = new Error('Product not found.');
          err.status = 404;
          throw err;
        }

        const nextQty = round2(Number(product.stock_qty) + qty);
        if (nextQty < 0) {
          const err = new Error(`Stock cannot go below zero. Current stock: ${product.stock_qty}`);
          err.status = 400;
          throw err;
        }

        const effectiveCost =
          unitCost !== null && Number.isFinite(unitCost) && unitCost >= 0
            ? unitCost
            : Number(product.cost_price);

        await tx.run(
          'UPDATE products SET stock_qty = ?, cost_price = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          nextQty,
          effectiveCost,
          id
        );

        await tx.run(
          `INSERT INTO stock_movements (
            product_id, movement_type, qty_change, qty_after, unit_cost,
            reference_type, supplier_or_note, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          type,
          qty,
          nextQty,
          effectiveCost,
          type === 'IN' ? 'RESTOCK' : 'MANUAL_ADJUSTMENT',
          note || (type === 'IN' ? 'Stock received' : 'Manual stock adjustment'),
          req.admin.id
        );

        return tx.get('SELECT * FROM products WHERE id = ?', id);
      });

      return res.json({ product: normalizeProduct(result) });
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  router.get('/products/:id/movements', async (req, res) => {
    const id = Number(req.params.id);
    const movements = await db.all(
      `SELECT sm.*, p.name AS product_name, p.unit
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       WHERE sm.product_id = ?
       ORDER BY sm.created_at DESC, sm.id DESC
       LIMIT 100`,
      id
    );
    return res.json({ movements });
  });

  router.get('/inventory/movements', async (req, res) => {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));
    const movements = await db.all(
      `SELECT sm.*, p.name AS product_name, p.category, p.unit
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       ORDER BY sm.created_at DESC, sm.id DESC
       LIMIT ?`,
      limit
    );
    return res.json({ movements });
  });

  return router;
}

module.exports = { createProductRouter };
