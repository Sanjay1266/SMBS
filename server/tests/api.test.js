const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

process.env.SMBS_SEED_DEMO = '0';
delete process.env.SMBS_ADMIN_USER;
delete process.env.SMBS_ADMIN_PASS;

const { createDatabase } = require('../src/db');
const { createApp } = require('../src/app');

let server;
let appInstance;
let baseUrl;
let db;
let cookieHeader = '';

async function api(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      ...(options.headers || {}),
    },
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) {
    cookieHeader = setCookie.split(';')[0];
  }
  const text = await res.text();
  const contentType = res.headers.get('content-type') || '';
  assert.match(contentType, /application\/json/i);
  const data = text ? JSON.parse(text) : null;
  return { status: res.status, data, contentType };
}

describe('SMBS Agro-Shop Full-Stack API', () => {
  before(async () => {
    db = createDatabase(':memory:');
    appInstance = createApp(db);
    server = http.createServer(appInstance);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (appInstance?.locals?.realtime) {
      await appInstance.locals.realtime.close();
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (db) await db.close();
  });

  it('blocks unauthenticated access, completes first-time admin setup, and logs in admin', async () => {
    const unauth = await api('/api/products');
    assert.equal(unauth.status, 401);

    const statusBefore = await api('/api/auth/status');
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.data.needsSetup, true);

    const setup = await api('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({
        username: 'shopadmin',
        displayName: 'Owner',
        password: 'test-password-123',
      }),
    });
    assert.equal(setup.status, 201);
    assert.equal(setup.data.admin.username, 'shopadmin');

    // Second setup attempt must be forbidden once an admin exists
    const setupAgain = await api('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username: 'attacker', password: 'password123' }),
    });
    assert.equal(setupAgain.status, 403);

    const emptyUser = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: '   ', password: 'test-password-123' }),
    });
    assert.equal(emptyUser.status, 400);
    assert.equal(emptyUser.data.error, 'Username and password are required.');

    const emptyPass = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'shopadmin', password: '' }),
    });
    assert.equal(emptyPass.status, 400);
    assert.equal(emptyPass.data.error, 'Username and password are required.');

    const badUser = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'unknownuser', password: 'test-password-123' }),
    });
    assert.equal(badUser.status, 401);
    assert.equal(badUser.data.error, 'Invalid username or password.');

    const badLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'shopadmin', password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.data.error, 'Invalid username or password.');

    const missingRoute = await api('/api/auth/nonexistent', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(missingRoute.status, 404);
    assert.match(missingRoute.data.error, /Auth endpoint not found/);

    const malformedJsonRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(malformedJsonRes.status, 400);
    assert.match(malformedJsonRes.headers.get('content-type') || '', /application\/json/i);
    const malformedJsonData = await malformedJsonRes.json();
    assert.equal(malformedJsonData.error, 'Invalid JSON request body.');

    const login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'shopadmin', password: 'test-password-123' }),
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.admin.username, 'shopadmin');

    const me = await api('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.admin.username, 'shopadmin');
  });

  it('creates products, records stock-in, creates customer, bills with edited price & credit, and settles in single attempt', async () => {
    // 1. Create a Pesticide product with fixed selling price 500 and initial stock 10
    const prodRes = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Neem Guard 1L',
        category: 'Pesticide',
        brand: 'AgroPure',
        sku: 'neem-01',
        unit: 'Litre',
        pack_size: '1L',
        cost_price: 400,
        selling_price: 500,
        stock_qty: 10,
        low_stock_threshold: 3,
      }),
    });
    assert.equal(prodRes.status, 201);
    const product = prodRes.data.product;
    assert.equal(product.selling_price, 500);
    assert.equal(product.stock_qty, 10);
    assert.equal(product.sku, 'NEEM-01');

    // Duplicate product (same name + pack_size + unit) must be rejected with 409
    const dupProd = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'neem guard 1l',
        category: 'Pesticide',
        unit: 'Litre',
        pack_size: '1L',
        selling_price: 500,
      }),
    });
    assert.equal(dupProd.status, 409);
    assert.equal(dupProd.data.duplicateField, 'name');

    // Duplicate SKU must be rejected with 409
    const dupSku = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Different Product',
        category: 'Pesticide',
        sku: 'NEEM-01',
        unit: 'Litre',
        pack_size: '500ml',
        selling_price: 260,
      }),
    });
    assert.equal(dupSku.status, 409);
    assert.equal(dupSku.data.duplicateField, 'sku');

    // 2. Stock-In +5 units
    const stockIn = await api(`/api/products/${product.id}/stock`, {
      method: 'POST',
      body: JSON.stringify({
        movement_type: 'IN',
        quantity: 5,
        unit_cost: 410,
        note: 'Supplier batch #44',
      }),
    });
    assert.equal(stockIn.status, 200);
    assert.equal(stockIn.data.product.stock_qty, 15);

    // 3. Create customer with name, normalized phone, aadhaar, farmer_id, and validate dedup
    for (const invalidPhone of ['1234567890', '9999999999', '98765']) {
      const badPhoneRes = await api('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Invalid Phone User',
          phone: invalidPhone,
        }),
      });
      assert.equal(badPhoneRes.status, 400);
    }

    const badAadhaar = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Mahesh Yadav',
        phone: '9988776655',
        aadhaar_number: '111111111111',
      }),
    });
    assert.equal(badAadhaar.status, 400);

    const custRes = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Mahesh   Yadav',
        phone: '+91 99887 76655',
        aadhaar_number: '2345 6789 0123',
        farmer_id: ' fm-101 ',
        address: 'Village Greenbelt, Plot 7',
      }),
    });
    assert.equal(custRes.status, 201);
    const customer = custRes.data.customer;
    assert.equal(customer.name, 'Mahesh Yadav');
    assert.equal(customer.phone, '9988776655');
    assert.equal(customer.aadhaar_number, '234567890123');
    assert.equal(customer.farmer_id, 'FM-101');

    // Duplicate phone, aadhaar, or farmer_id must be rejected with 409
    const dupPhone = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Another Buyer', phone: '09988776655' }),
    });
    assert.equal(dupPhone.status, 409);
    assert.equal(dupPhone.data.duplicateField, 'phone');

    const dupAadhaar = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Another Buyer',
        phone: '9111122222',
        aadhaar_number: '234567890123',
      }),
    });
    assert.equal(dupAadhaar.status, 409);
    assert.equal(dupAadhaar.data.duplicateField, 'aadhaar_number');

    const dupFarmerId = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Another Buyer',
        phone: '9111133333',
        farmer_id: 'FM-101',
      }),
    });
    assert.equal(dupFarmerId.status, 409);
    assert.equal(dupFarmerId.data.duplicateField, 'farmer_id');

    // Multiple customers without optional Aadhaar/Farmer ID must succeed (stored as NULL, not '')
    const custNoIds = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Raju Kumar', phone: '9222233333', address: 'East Road' }),
    });
    assert.equal(custNoIds.status, 201);
    assert.equal(custNoIds.data.customer.aadhaar_number, null);
    assert.equal(custNoIds.data.customer.farmer_id, null);

    // Walk-in match lookup by phone or same name
    const matchByPhone = await api('/api/customers/match?phone=9988776655');
    assert.equal(matchByPhone.status, 200);
    assert.equal(matchByPhone.data.matches[0].id, customer.id);
    assert.equal(matchByPhone.data.matches[0].match_reason, 'Exact Phone');

    const matchByName = await api('/api/customers/match?name=mahesh%20yadav');
    assert.equal(matchByName.status, 200);
    assert.equal(matchByName.data.matches[0].id, customer.id);
    assert.equal(matchByName.data.matches[0].match_reason, 'Same Name');

    // 4. DB-enforced amount validation checks on sales (product cost=400, fixed=500)
    const belowCostSale = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        payment_method: 'CASH',
        items: [{ product_id: product.id, qty: 1, sold_price: 350 }],
      }),
    });
    assert.equal(belowCostSale.status, 400);
    assert.match(belowCostSale.data.error, /below cost price/i);

    const aboveMaxSale = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        payment_method: 'CASH',
        items: [{ product_id: product.id, qty: 1, sold_price: 5000 }],
      }),
    });
    assert.equal(aboveMaxSale.status, 400);
    assert.match(aboveMaxSale.data.error, /outside database allowed range/i);

    const excessiveDiscount = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        payment_method: 'CASH',
        discount_amount: 150,
        items: [{ product_id: product.id, qty: 1, sold_price: 500 }],
      }),
    });
    assert.equal(excessiveDiscount.status, 400);
    assert.match(excessiveDiscount.data.error, /below database minimum/i);

    const mismatchTotal = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        payment_method: 'CASH',
        expected_total: 999,
        items: [{ product_id: product.id, qty: 1, sold_price: 500 }],
      }),
    });
    assert.equal(mismatchTotal.status, 400);
    assert.match(mismatchTotal.data.error, /Bill total mismatch/i);

    // 4b. Credit sale (not paid now) with edited unit price 480 instead of fixed 500, qty 2 => 960
    const creditSale = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        payment_method: 'CREDIT',
        expected_total: 960,
        items: [{ product_id: product.id, qty: 2, sold_price: 480 }],
      }),
    });
    assert.equal(creditSale.status, 201);
    assert.equal(creditSale.data.sale.total_amount, 960);
    assert.equal(creditSale.data.sale.credit_amount, 960);
    assert.equal(creditSale.data.sale.items[0].fixed_price, 500);
    assert.equal(creditSale.data.sale.items[0].sold_price, 480);

    // Verify stock automatically dropped from 15 to 13
    const prodCheck1 = await api('/api/products');
    assert.equal(prodCheck1.data.products[0].stock_qty, 13);

    // 5. Partial GPay sale: qty 1 at fixed price 500, paid 200 via GPAY, remaining 300 added to balance
    const partialSale = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        payment_method: 'PARTIAL_GPAY',
        paid_amount: 200,
        items: [{ product_id: product.id, qty: 1 }],
      }),
    });
    assert.equal(partialSale.status, 201);
    assert.equal(partialSale.data.sale.gpay_paid, 200);
    assert.equal(partialSale.data.sale.credit_amount, 300);

    // 6. Inspect customer detail: last purchase and total balance (960 + 300 = 1260)
    const detail = await api(`/api/customers/${customer.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.customer.balance_due, 1260);
    assert.equal(detail.data.lastPurchase.id, partialSale.data.sale.id);
    assert.equal(detail.data.lastPurchase.items[0].product_name, 'Neem Guard 1L');

    // 7. Single-stretch full settlement via CASH
    const settle = await api(`/api/customers/${customer.id}/pay`, {
      method: 'POST',
      body: JSON.stringify({
        payment_method: 'CASH',
        settle_full: true,
      }),
    });
    assert.equal(settle.status, 200);
    assert.equal(settle.data.customer.balance_due, 0);
    assert.equal(settle.data.payment.amount, 1260);
    assert.equal(settle.data.payment.is_full_settlement, 1);

    // 8. Verify dashboard totals & multi-day day-wise sales report
    const dash = await api('/api/dashboard');
    assert.equal(dash.status, 200);
    assert.equal(dash.data.overview.total_outstanding_balance, 0);
    assert.equal(dash.data.today.gpay_collected, 200);
    assert.equal(dash.data.today.cash_settled, 1260);

    // Backdate the first credit sale to a previous day so report groups across 2 distinct days
    await db.run("UPDATE sales SET created_at = '2026-12-01 10:00:00' WHERE id = ?", creditSale.data.sale.id);

    const dailyReport = await api('/api/reports/daily?all=1');
    assert.equal(dailyReport.status, 200);
    assert.equal(dailyReport.data.days.length, 2);
    assert.equal(dailyReport.data.summary.bill_count, 2);
    assert.equal(dailyReport.data.summary.total_sales, 1460);
    assert.equal(dailyReport.data.summary.total_collected, 1460);

    const dec1Row = dailyReport.data.days.find((d) => d.date === '2026-12-01');
    assert.ok(dec1Row);
    assert.equal(dec1Row.bill_count, 1);
    assert.equal(dec1Row.total_sales, 960);
    assert.equal(dec1Row.credit_given, 960);
    assert.equal(dec1Row.estimated_profit, 140); // 2 * (480 - 410)

    const dayDetail = await api('/api/reports/day/2026-12-01');
    assert.equal(dayDetail.status, 200);
    assert.equal(dayDetail.data.sales.length, 1);
    assert.equal(dayDetail.data.sales[0].id, creditSale.data.sale.id);

    // 8b. Banana weight billing -> bana_credit -> item debt conversion, POS offset, & payout
    const badBanana = await api('/api/banana/intakes', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        gross_weight_kg: 100,
        deduction_kg: 120,
        rate_per_kg: 30,
      }),
    });
    assert.equal(badBanana.status, 400);

    // Buy 50 kg net (55 gross - 5 tare) @ Rs.30/kg = Rs.1500 added to bana_credit
    const bananaIn1 = await api('/api/banana/intakes', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        variety: 'Poovan',
        bunches: 12,
        gross_weight_kg: 55,
        deduction_kg: 5,
        rate_per_kg: 30,
        payment_method: 'BANA_CREDIT',
      }),
    });
    assert.equal(bananaIn1.status, 201);
    assert.equal(bananaIn1.data.intake.net_weight_kg, 50);
    assert.equal(bananaIn1.data.intake.total_amount, 1500);
    assert.equal(bananaIn1.data.intake.credited_amount, 1500);
    assert.equal(bananaIn1.data.customer.bana_credit, 1500);

    // Farmer buys Rs.1000 item (2 * 500) using bana_credit inside POS sale
    const saleWithBana = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        payment_method: 'CREDIT',
        use_bana_credit: true,
        items: [{ product_id: product.id, qty: 2 }],
      }),
    });
    assert.equal(saleWithBana.status, 201);
    assert.equal(saleWithBana.data.sale.banana_offset_applied, 1000);
    assert.equal(saleWithBana.data.sale.customer_balance_due, 0);
    assert.equal(saleWithBana.data.sale.customer_bana_credit, 500);

    // Farmer buys another Rs.800 item on CREDIT (balance_due = 800, bana_credit still 500)
    // Wait: buy qty 1 at 500 -> balance_due = 500, bana_credit = 500; then convert 300 bana_credit -> item debt
    const extraDebtSale = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        payment_method: 'CREDIT',
        items: [{ product_id: product.id, qty: 1 }],
      }),
    });
    assert.equal(extraDebtSale.status, 201);
    assert.equal(extraDebtSale.data.sale.customer_balance_due, 500);

    const convertRes = await api(`/api/banana/farmers/${customer.id}/apply-credit-to-debt`, {
      method: 'POST',
      body: JSON.stringify({ amount: 300 }),
    });
    assert.equal(convertRes.status, 200);
    assert.equal(convertRes.data.customer.bana_credit, 200);
    assert.equal(convertRes.data.customer.balance_due, 200);

    // Cash payout of remaining 200 bana_credit
    const payoutRes = await api(`/api/banana/farmers/${customer.id}/payout`, {
      method: 'POST',
      body: JSON.stringify({ payment_method: 'CASH', settle_full: true }),
    });
    assert.equal(payoutRes.status, 200);
    assert.equal(payoutRes.data.customer.bana_credit, 0);

    // Another banana intake with DEBT_OFFSET auto-clears remaining 200 item debt & adds surplus 400 to bana_credit
    const bananaIn2 = await api('/api/banana/intakes', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        variety: 'Robusta (G9)',
        net_weight_kg: 20,
        rate_per_kg: 30,
        payment_method: 'DEBT_OFFSET',
      }),
    });
    assert.equal(bananaIn2.status, 201);
    assert.equal(bananaIn2.data.intake.offset_to_debt, 200);
    assert.equal(bananaIn2.data.intake.credited_amount, 400);
    assert.equal(bananaIn2.data.customer.balance_due, 0);
    assert.equal(bananaIn2.data.customer.bana_credit, 400);

    const bananaSummary = await api('/api/banana/summary');
    assert.equal(bananaSummary.status, 200);
    assert.equal(bananaSummary.data.today.total_net_kg, 70);
    assert.equal(bananaSummary.data.overall.total_bana_credit, 400);
    assert.ok(bananaSummary.data.next_receipt_no.startsWith('BAN-'));

    // Custom bill_date & custom receipt_no, plus duplicate rejection
    const backdatedBanana = await api('/api/banana/intakes', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        bill_date: '2026-12-02',
        receipt_no: 'BAN-CUSTOM-001',
        variety: 'Nendran',
        net_weight_kg: 15,
        rate_per_kg: 40,
        payment_method: 'BANA_CREDIT',
      }),
    });
    assert.equal(backdatedBanana.status, 201);
    assert.equal(backdatedBanana.data.intake.bill_date, '2026-12-02');
    assert.equal(backdatedBanana.data.intake.receipt_no, 'BAN-CUSTOM-001');

    const dupBananaBillNo = await api('/api/banana/intakes', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        bill_date: '2026-12-02',
        receipt_no: 'ban-custom-001',
        net_weight_kg: 10,
        rate_per_kg: 40,
        payment_method: 'BANA_CREDIT',
      }),
    });
    assert.equal(dupBananaBillNo.status, 409);

    const bananaFarmers = await api('/api/banana/farmers');
    assert.equal(bananaFarmers.status, 200);
    assert.ok(bananaFarmers.data.totals.total_farmers >= 1);
    const maheshRow = bananaFarmers.data.farmers.find((f) => f.id === customer.id);
    assert.ok(maheshRow);
    assert.equal(maheshRow.banana_bill_count, 3);

    const farmerBills = await api(`/api/banana/farmers/${customer.id}/bills`);
    assert.equal(farmerBills.status, 200);
    assert.equal(farmerBills.data.bills.length, 3);

    const bananaReport = await api('/api/banana/reports/daily?all=1');
    assert.equal(bananaReport.status, 200);
    assert.ok(bananaReport.data.days.some((d) => d.date === '2026-12-02' && d.bill_count === 1));

    const bananaDayDetail = await api('/api/banana/reports/day/2026-12-02');
    assert.equal(bananaDayDetail.status, 200);
    assert.equal(bananaDayDetail.data.intakes.length, 1);
    assert.equal(bananaDayDetail.data.intakes[0].receipt_no, 'BAN-CUSTOM-001');

    // Search bills by Bill ID, Farmer Name, or Bill Date
    const searchByBillId = await api('/api/banana/intakes?search=BAN-CUSTOM-001');
    assert.equal(searchByBillId.status, 200);
    assert.equal(searchByBillId.data.intakes.length, 1);
    assert.equal(searchByBillId.data.intakes[0].net_weight_kg, 15);

    const searchByDateAndName = await api('/api/banana/intakes?search=Mahesh&bill_date=2026-12-02');
    assert.equal(searchByDateAndName.status, 200);
    assert.equal(searchByDateAndName.data.intakes.length, 1);
    assert.equal(searchByDateAndName.data.intakes[0].total_amount, 600);

    // Multi-variety bill creation & editing an existing bill (updating items + net value + bana_credit)
    const multiVarietyBill = await api('/api/banana/intakes', {
      method: 'POST',
      body: JSON.stringify({
        customer_id: customer.id,
        bill_date: '2026-12-03',
        receipt_no: 'BAN-MULTI-001',
        payment_method: 'BANA_CREDIT',
        items: [
          { variety: 'Poovan', bunches: 5, gross_weight_kg: 33, deduction_kg: 3, rate_per_kg: 30 }, // 30 kg * 30 = 900
          { variety: 'Nendran', bunches: 4, net_weight_kg: 20, rate_per_kg: 45 }, // 20 kg * 45 = 900
        ],
      }),
    });
    assert.equal(multiVarietyBill.status, 201);
    assert.equal(multiVarietyBill.data.intake.items.length, 2);
    assert.equal(multiVarietyBill.data.intake.net_weight_kg, 50);
    assert.equal(multiVarietyBill.data.intake.total_amount, 1800);
    // Previous bana_credit was 400 + 600 (BAN-CUSTOM-001) = 1000, now +1800 = 2800
    assert.equal(multiVarietyBill.data.customer.bana_credit, 2800);

    // Edit BAN-MULTI-001: adjust second line Nendran net_weight from 20 -> 10 (bill shrinks 1800 -> 1350, -450 bana_credit)
    const editedMultiBill = await api(`/api/banana/intakes/${multiVarietyBill.data.intake.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        customer_id: customer.id,
        bill_date: '2026-12-03',
        receipt_no: 'BAN-MULTI-001-REV',
        payment_method: 'BANA_CREDIT',
        items: [
          { variety: 'Poovan', bunches: 5, gross_weight_kg: 33, deduction_kg: 3, rate_per_kg: 30 }, // 900
          { variety: 'Nendran', bunches: 2, net_weight_kg: 10, rate_per_kg: 45 }, // 450
        ],
      }),
    });
    assert.equal(editedMultiBill.status, 200);
    assert.equal(editedMultiBill.data.intake.receipt_no, 'BAN-MULTI-001-REV');
    assert.equal(editedMultiBill.data.intake.items.length, 2);
    assert.equal(editedMultiBill.data.intake.net_weight_kg, 40);
    assert.equal(editedMultiBill.data.intake.total_amount, 1350);
    assert.equal(editedMultiBill.data.customer.bana_credit, 2350);

    // Partial Cash & partial GPay payout of farmer's bana_credit
    const overPayout = await api(`/api/banana/farmers/${customer.id}/payout`, {
      method: 'POST',
      body: JSON.stringify({ payment_method: 'GPAY', settle_full: false, amount: 3000 }),
    });
    assert.equal(overPayout.status, 400);

    const partialCashPayout = await api(`/api/banana/farmers/${customer.id}/payout`, {
      method: 'POST',
      body: JSON.stringify({
        payment_method: 'CASH',
        settle_full: false,
        amount: 500,
        note: 'Partial cash advance',
      }),
    });
    assert.equal(partialCashPayout.status, 200);
    assert.equal(partialCashPayout.data.settlement.settlement_type, 'CASH_PAYOUT');
    assert.equal(partialCashPayout.data.settlement.amount, 500);
    assert.equal(partialCashPayout.data.customer.bana_credit, 1850);

    const partialGpayPayout = await api(`/api/banana/farmers/${customer.id}/payout`, {
      method: 'POST',
      body: JSON.stringify({
        payment_method: 'GPAY',
        settle_full: false,
        amount: 350,
        note: 'Partial GPay transfer',
      }),
    });
    assert.equal(partialGpayPayout.status, 200);
    assert.equal(partialGpayPayout.data.settlement.settlement_type, 'GPAY_PAYOUT');
    assert.equal(partialGpayPayout.data.settlement.amount, 350);
    assert.equal(partialGpayPayout.data.customer.bana_credit, 1500);

    // 9. Verify product image_url update and DB-backed search suggestions
    const imgUpdate = await api(`/api/products/${product.id}`, {
      method: 'PUT',
      body: JSON.stringify({ image_url: 'https://example.com/neem.png' }),
    });
    assert.equal(imgUpdate.status, 200);
    assert.equal(imgUpdate.data.product.image_url, 'https://example.com/neem.png');

    const prodSuggest = await api('/api/products/suggest?q=Neem');
    assert.equal(prodSuggest.status, 200);
    assert.equal(prodSuggest.data.suggestions.length, 1);
    assert.equal(prodSuggest.data.suggestions[0].name, 'Neem Guard 1L');
    assert.equal(prodSuggest.data.suggestions[0].image_url, 'https://example.com/neem.png');

    const custSuggest = await api('/api/customers/suggest?q=9988');
    assert.equal(custSuggest.status, 200);
    assert.equal(custSuggest.data.suggestions.length, 1);
    assert.equal(custSuggest.data.suggestions[0].name, 'Mahesh Yadav');

    // 10. Verify Realtime SSE stream connects when authenticated and reports tables
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/realtime/stream`, {
      headers: { Cookie: cookieHeader },
      signal: sseController.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const firstChunk = await reader.read();
    const text = new TextDecoder().decode(firstChunk.value);
    assert.match(text, /event: connected/);
    assert.match(text, /"products"/);
    sseController.abort();

    // 11. Verify logout clears session and blocks subsequent protected calls
    const logout = await api('/api/auth/logout', { method: 'POST' });
    assert.equal(logout.status, 200);
    assert.equal(logout.data.ok, true);

    const afterLogout = await api('/api/auth/me');
    assert.equal(afterLogout.status, 401);

    // 12. Verify database error returns clean 500 JSON without leaking internals
    const origGet = db.get;
    db.get = async () => {
      throw new Error('FATAL: connection refused to internal-db-host:5432 password=secret');
    };
    try {
      const dbErr = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'shopadmin', password: 'test-password-123' }),
      });
      assert.equal(dbErr.status, 500);
      assert.ok(!dbErr.data.error.includes('internal-db-host'));
      assert.ok(!dbErr.data.error.includes('secret'));
    } finally {
      db.get = origGet;
    }
  });
});
