const express = require('express');

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function getProductPriceBounds(product) {
  const fixedPrice = round2(product.selling_price);
  const costPrice = round2(product.cost_price || 0);
  const minAllowed =
    costPrice > 0
      ? Math.min(costPrice, fixedPrice)
      : fixedPrice > 0
      ? round2(fixedPrice * 0.7)
      : 0;
  const maxAllowed = round2(Math.max(fixedPrice * 1.5, fixedPrice + 200));
  return { fixedPrice, costPrice, minAllowed, maxAllowed };
}

function normalizeSaleRow(s) {
  if (!s) return s;
  return {
    ...s,
    id: Number(s.id),
    customer_id: s.customer_id !== null && s.customer_id !== undefined ? Number(s.customer_id) : null,
    subtotal: Number(s.subtotal),
    discount_amount: Number(s.discount_amount),
    total_amount: Number(s.total_amount),
    cash_paid: Number(s.cash_paid),
    gpay_paid: Number(s.gpay_paid),
    paid_amount: Number(s.paid_amount),
    credit_amount: Number(s.credit_amount),
    customer_balance_due:
      s.customer_balance_due !== null && s.customer_balance_due !== undefined
        ? Number(s.customer_balance_due)
        : s.customer_balance_due,
    customer_bana_credit:
      s.customer_bana_credit !== null && s.customer_bana_credit !== undefined
        ? Number(s.customer_bana_credit)
        : s.customer_bana_credit,
  };
}

function normalizeSaleItem(i) {
  return {
    ...i,
    id: Number(i.id),
    sale_id: Number(i.sale_id),
    product_id: Number(i.product_id),
    qty: Number(i.qty),
    fixed_price: Number(i.fixed_price),
    sold_price: Number(i.sold_price),
    line_total: Number(i.line_total),
  };
}

async function generateInvoiceNo(db) {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const row = await db.get(
    'SELECT COUNT(*) AS count FROM sales WHERE invoice_no LIKE ?',
    `INV-${datePart}-%`
  );
  const seq = String(Number(row.count) + 1).padStart(3, '0');
  const randomSuffix = Math.floor(10 + Math.random() * 90);
  return `INV-${datePart}-${seq}-${randomSuffix}`;
}

function createSalesRouter(db) {
  const router = express.Router();
  const activeLiteral = db.dialect === 'postgres' ? 'TRUE' : '1';

  router.get('/sales', async (req, res) => {
    const method = String(req.query.payment_method || '').trim().toUpperCase();
    const customerId = req.query.customer_id ? Number(req.query.customer_id) : null;
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));

    const clauses = [];
    const params = [];

    if (method && method !== 'ALL') {
      clauses.push('s.payment_method = ?');
      params.push(method);
    }
    if (customerId) {
      clauses.push('s.customer_id = ?');
      params.push(customerId);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const sales = await db.all(
      `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       ${whereSql}
       ORDER BY s.created_at DESC, s.id DESC
       LIMIT ?`,
      ...params,
      limit
    );

    const enriched = [];
    for (const s of sales) {
      const items = await db.all('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC', s.id);
      enriched.push({
        ...normalizeSaleRow(s),
        items: items.map(normalizeSaleItem),
      });
    }

    return res.json({ sales: enriched });
  });

  router.get('/sales/:id', async (req, res) => {
    const id = Number(req.params.id);
    const sale = await db.get(
      `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address,
              c.aadhaar_number AS customer_aadhaar_number, c.farmer_id AS customer_farmer_id,
              c.balance_due AS customer_balance_due, c.bana_credit AS customer_bana_credit
       FROM sales s
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.id = ?`,
      id
    );

    if (!sale) return res.status(404).json({ error: 'Sale invoice not found.' });

    const items = await db.all('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC', id);
    const settings = await db.get('SELECT * FROM shop_settings WHERE id = 1');

    return res.json({
      sale: { ...normalizeSaleRow(sale), items: items.map(normalizeSaleItem) },
      settings,
    });
  });

  router.post('/sales', async (req, res) => {
    const body = req.body || {};
    const itemsInput = Array.isArray(body.items) ? body.items : [];
    const customerId = body.customer_id ? Number(body.customer_id) : null;
    const paymentMethod = String(body.payment_method || 'CASH').toUpperCase();
    const discountAmount = Math.max(0, round2(body.discount_amount ?? 0));
    const notes = String(body.notes || '').trim();

    if (itemsInput.length === 0) {
      return res.status(400).json({ error: 'Add at least one item to complete the sale.' });
    }

    if (!['CASH', 'GPAY', 'CREDIT', 'PARTIAL_CASH', 'PARTIAL_GPAY'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Invalid payment method.' });
    }

    try {
      const created = await db.transaction(async (tx) => {
        let customer = null;
        if (customerId !== null) {
          customer = await tx.get('SELECT * FROM customers WHERE id = ?', customerId);
          if (!customer) {
            const err = new Error('Selected customer not found.');
            err.status = 404;
            throw err;
          }
        }

        const requestedQtyByProduct = new Map();
        const preparedItems = [];
        let subtotal = 0;
        let minAllowedBillTotal = 0;

        for (const rawItem of itemsInput) {
          const productId = Number(rawItem.product_id);
          const qty = round2(rawItem.qty ?? 0);
          if (!productId || !Number.isFinite(qty) || qty <= 0) {
            const err = new Error('Each item must have a valid product and positive quantity.');
            err.status = 400;
            throw err;
          }

          const product = await tx.get(
            `SELECT * FROM products WHERE id = ? AND is_active = ${activeLiteral}`,
            productId
          );
          if (!product) {
            const err = new Error(`Product #${productId} not found or inactive.`);
            err.status = 404;
            throw err;
          }

          const availableStock = round2(product.stock_qty);
          const nextTotalRequested = round2((requestedQtyByProduct.get(productId) || 0) + qty);
          if (nextTotalRequested > availableStock) {
            const err = new Error(
              `Insufficient stock for ${product.name}. Available: ${availableStock} ${product.unit}, requested: ${nextTotalRequested}.`
            );
            err.status = 400;
            throw err;
          }
          requestedQtyByProduct.set(productId, nextTotalRequested);

          const { fixedPrice, costPrice, minAllowed, maxAllowed } = getProductPriceBounds(product);
          const soldPrice =
            rawItem.sold_price !== undefined && rawItem.sold_price !== null && rawItem.sold_price !== ''
              ? round2(rawItem.sold_price)
              : fixedPrice;

          if (!Number.isFinite(soldPrice) || soldPrice < 0 || (fixedPrice > 0 && soldPrice <= 0)) {
            const err = new Error(`Selling price for ${product.name} must be greater than zero.`);
            err.status = 400;
            throw err;
          }

          if (soldPrice < minAllowed || soldPrice > maxAllowed) {
            const reason =
              costPrice > 0 && soldPrice < costPrice
                ? `below cost price (₹${costPrice})`
                : `outside database allowed range (₹${minAllowed} – ₹${maxAllowed}, fixed rate ₹${fixedPrice})`;
            const err = new Error(`Invalid selling amount for ${product.name}: ₹${soldPrice} is ${reason}.`);
            err.status = 400;
            throw err;
          }

          const lineTotal = round2(qty * soldPrice);
          subtotal = round2(subtotal + lineTotal);
          minAllowedBillTotal = round2(minAllowedBillTotal + round2(qty * minAllowed));

          preparedItems.push({
            product,
            qty,
            fixedPrice,
            soldPrice,
            lineTotal,
          });
        }

        const rawDiscount = Number(body.discount_amount ?? 0);
        if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
          const err = new Error('Discount amount cannot be negative.');
          err.status = 400;
          throw err;
        }
        if (discountAmount > subtotal) {
          const err = new Error(`Discount (₹${discountAmount}) cannot exceed subtotal (₹${subtotal}).`);
          err.status = 400;
          throw err;
        }

        const effectiveDiscount = discountAmount;
        const totalAmount = Math.max(0, round2(subtotal - effectiveDiscount));

        if (totalAmount < minAllowedBillTotal) {
          const maxAllowedDiscount = Math.max(0, round2(subtotal - minAllowedBillTotal));
          const err = new Error(
            `Bill total after discount (₹${totalAmount}) cannot go below database minimum (₹${minAllowedBillTotal}). Max allowed discount is ₹${maxAllowedDiscount}.`
          );
          err.status = 400;
          throw err;
        }

        if (body.expected_total !== undefined && body.expected_total !== null) {
          const expectedTotal = round2(body.expected_total);
          if (!Number.isFinite(expectedTotal) || Math.abs(expectedTotal - totalAmount) > 0.05) {
            const err = new Error(
              `Bill total mismatch (submitted ₹${expectedTotal}, database computed ₹${totalAmount}). Please refresh and retry.`
            );
            err.status = 400;
            throw err;
          }
        }

        let cashPaid = 0;
        let gpayPaid = 0;
        let paidAmount = 0;
        let creditAmount = 0;

        if (paymentMethod === 'CASH') {
          cashPaid = totalAmount;
          paidAmount = totalAmount;
        } else if (paymentMethod === 'GPAY') {
          gpayPaid = totalAmount;
          paidAmount = totalAmount;
        } else if (paymentMethod === 'CREDIT') {
          creditAmount = totalAmount;
        } else if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
          const partialPaid = round2(body.paid_amount ?? 0);
          if (!Number.isFinite(partialPaid) || partialPaid <= 0 || partialPaid >= totalAmount) {
            const err = new Error(
              `Partial payment amount must be greater than ₹0 and less than bill total (₹${totalAmount}).`
            );
            err.status = 400;
            throw err;
          }
          paidAmount = partialPaid;
          creditAmount = round2(totalAmount - partialPaid);
          if (paymentMethod === 'PARTIAL_CASH') {
            cashPaid = partialPaid;
          } else {
            gpayPaid = partialPaid;
          }
        }

        if (creditAmount > 0 && !customer) {
          const err = new Error('Please select or create a customer to record unpaid/credit balance.');
          err.status = 400;
          throw err;
        }

        const invoiceNo = await generateInvoiceNo(tx);
        const saleInfo = await tx.run(
          `INSERT INTO sales (
            invoice_no, customer_id, subtotal, discount_amount, total_amount,
            payment_method, cash_paid, gpay_paid, paid_amount, credit_amount, notes, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          invoiceNo,
          customer ? Number(customer.id) : null,
          subtotal,
          effectiveDiscount,
          totalAmount,
          paymentMethod,
          cashPaid,
          gpayPaid,
          paidAmount,
          creditAmount,
          notes,
          req.admin.id
        );

        const saleId = saleInfo.lastInsertRowid;

        // Track remaining stock locally in case the same product appears in multiple lines
        const runningStock = new Map();
        for (const item of preparedItems) {
          const prodId = Number(item.product.id);
          const prevStock = runningStock.has(prodId)
            ? runningStock.get(prodId)
            : Number(item.product.stock_qty);
          const nextStock = Math.max(0, round2(prevStock - item.qty));
          runningStock.set(prodId, nextStock);

          await tx.run(
            `INSERT INTO sale_items (
              sale_id, product_id, product_name, unit, qty, fixed_price, sold_price, line_total
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            saleId,
            prodId,
            item.product.name,
            item.product.unit,
            item.qty,
            item.fixedPrice,
            item.soldPrice,
            item.lineTotal
          );

          await tx.run(
            'UPDATE products SET stock_qty = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            nextStock,
            prodId
          );

          await tx.run(
            `INSERT INTO stock_movements (
              product_id, movement_type, qty_change, qty_after, unit_cost,
              reference_type, reference_id, supplier_or_note, created_by
            ) VALUES (?, 'OUT', ?, ?, ?, 'SALE', ?, ?, ?)`,
            prodId,
            -item.qty,
            nextStock,
            Number(item.product.cost_price),
            saleId,
            `Sold via ${invoiceNo}${customer ? ` to ${customer.name}` : ' (Walk-in)'}`,
            req.admin.id
          );
        }

        let banaOffsetApplied = 0;
        if (customer) {
          let nextBalance = round2(Number(customer.balance_due) + creditAmount);
          let nextBanaCredit = round2(Number(customer.bana_credit || 0));
          const nextPurchased = round2(Number(customer.total_purchased) + totalAmount);
          let nextPaid = round2(Number(customer.total_paid) + paidAmount);

          if (Boolean(body.use_bana_credit) && creditAmount > 0 && nextBanaCredit > 0) {
            banaOffsetApplied = Math.min(nextBanaCredit, nextBalance);
            nextBanaCredit = Math.max(0, round2(nextBanaCredit - banaOffsetApplied));
            nextBalance = Math.max(0, round2(nextBalance - banaOffsetApplied));
            nextPaid = round2(nextPaid + banaOffsetApplied);

            if (banaOffsetApplied > 0) {
              await tx.run(
                `INSERT INTO banana_settlements (
                  customer_id, settlement_type, amount, sale_id, note, created_by
                ) VALUES (?, 'DEBT_OFFSET', ?, ?, ?, ?)`,
                Number(customer.id),
                banaOffsetApplied,
                saleId,
                `Applied bana_credit toward fertilizer bill ${invoiceNo}`,
                req.admin.id
              );
            }
          }

          await tx.run(
            `UPDATE customers
             SET balance_due = ?, bana_credit = ?, total_purchased = ?, total_paid = ?,
                 last_purchase_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            nextBalance,
            nextBanaCredit,
            nextPurchased,
            nextPaid,
            Number(customer.id)
          );
        }

        const sale = await tx.get(
          `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address,
                  c.aadhaar_number AS customer_aadhaar_number, c.farmer_id AS customer_farmer_id,
                  c.balance_due AS customer_balance_due, c.bana_credit AS customer_bana_credit
           FROM sales s
           LEFT JOIN customers c ON c.id = s.customer_id
           WHERE s.id = ?`,
          saleId
        );
        const saleItems = await tx.all('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC', saleId);

        return {
          ...normalizeSaleRow(sale),
          banana_offset_applied: banaOffsetApplied,
          items: saleItems.map(normalizeSaleItem),
        };
      });

      return res.status(201).json({ sale: created });
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = { createSalesRouter };
