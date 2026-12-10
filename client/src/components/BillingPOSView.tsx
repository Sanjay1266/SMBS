import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  ShoppingCart,
  Smartphone,
  Trash2,
  UserPlus,
  AlertCircle,
} from 'lucide-react';
import { apiFetch, formatAadhaar, formatCurrency, validatePhoneNumber } from '../api';
import type {
  Customer,
  CustomerMatch,
  CustomerSuggestion,
  PaymentMethod,
  Product,
  ProductSuggestion,
  Sale,
  ShopSettings,
} from '../types';
import { InvoiceModal } from './InvoiceModal';
import { ProductThumbnail } from './ProductThumbnail';
import { SearchSuggestInput } from './SearchSuggestInput';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';

interface CartLine {
  product: Product;
  qty: number;
  soldPrice: string;
}

interface BillingPOSViewProps {
  settings: ShopSettings | null;
  realtimeEvent: RealtimeChangeEvent | null;
}

const CATEGORIES = ['ALL', 'Pesticide', 'Insecticide', 'Fertilizer', 'Herbicide', 'Fungicide', 'Seeds', 'Other'];

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function getProductPriceBounds(product: Product) {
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

export function BillingPOSView({ settings, realtimeEvent }: BillingPOSViewProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [cart, setCart] = useState<CartLine[]>([]);

  const [selectedCustomerId, setSelectedCustomerId] = useState<number | ''>('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [walkInMatches, setWalkInMatches] = useState<CustomerMatch[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [useBanaCredit, setUseBanaCredit] = useState(false);
  const [partialPaid, setPartialPaid] = useState('');
  const [discount, setDiscount] = useState('');
  const [billNotes, setBillNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);

  // Quick Add Customer Modal
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAadhaar, setNewCustAadhaar] = useState('');
  const [newCustFarmerId, setNewCustFarmerId] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustNotes, setNewCustNotes] = useState('');
  const [newCustMatches, setNewCustMatches] = useState<CustomerMatch[]>([]);
  const [newCustError, setNewCustError] = useState('');
  const [creatingCustomer, setCreatingCustomer] = useState(false);

  async function loadData() {
    const [prodRes, custRes] = await Promise.all([
      apiFetch<{ products: Product[] }>('/api/products'),
      apiFetch<{ customers: Customer[] }>('/api/customers'),
    ]);
    setProducts(prodRes.products);
    setCustomers(custRes.customers);
  }

  useEffect(() => {
    loadData().catch((err) => setError(err instanceof Error ? err.message : 'Failed to load data'));
  }, []);

  useRealtimeRefresh(realtimeEvent, ['products', 'customers', 'sales'], () => {
    loadData().catch(() => {});
  });

  // Live DB lookup for walk-in phone or name to recommend existing customers
  useEffect(() => {
    if (selectedCustomerId !== '') {
      setWalkInMatches([]);
      return;
    }
    const phoneDigits = walkInPhone.replace(/\D/g, '');
    const trimmedName = walkInName.trim();
    if (phoneDigits.length < 3 && trimmedName.length < 2) {
      setWalkInMatches([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (phoneDigits.length >= 3) params.set('phone', phoneDigits);
        if (trimmedName.length >= 2) params.set('name', trimmedName);
        const res = await apiFetch<{ matches: CustomerMatch[] }>(
          `/api/customers/match?${params.toString()}`
        );
        setWalkInMatches(res.matches);
      } catch {
        setWalkInMatches([]);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [walkInPhone, walkInName, selectedCustomerId]);

  // Live duplicate check inside Quick New Customer modal
  useEffect(() => {
    if (!showNewCustomer) {
      setNewCustMatches([]);
      return;
    }
    const phoneDigits = newCustPhone.replace(/\D/g, '');
    const aadhaarDigits = newCustAadhaar.replace(/\D/g, '');
    const farmer = newCustFarmerId.trim();
    const trimmedName = newCustName.trim();

    if (
      phoneDigits.length < 3 &&
      aadhaarDigits.length < 4 &&
      farmer.length < 2 &&
      trimmedName.length < 2
    ) {
      setNewCustMatches([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (phoneDigits.length >= 3) params.set('phone', phoneDigits);
        if (aadhaarDigits.length >= 4) params.set('aadhaar', aadhaarDigits);
        if (farmer.length >= 2) params.set('farmer_id', farmer);
        if (trimmedName.length >= 2) params.set('name', trimmedName);
        const res = await apiFetch<{ matches: CustomerMatch[] }>(
          `/api/customers/match?${params.toString()}`
        );
        setNewCustMatches(res.matches);
      } catch {
        setNewCustMatches([]);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [showNewCustomer, newCustName, newCustPhone, newCustAadhaar, newCustFarmerId]);

  const fetchProductSuggestions = useCallback(
    async (query: string) => {
      const params = new URLSearchParams({ q: query.trim(), limit: '8' });
      if (category !== 'ALL') params.set('category', category);
      const res = await apiFetch<{ suggestions: ProductSuggestion[] }>(
        `/api/products/suggest?${params.toString()}`
      );
      return res.suggestions;
    },
    [category]
  );

  const fetchCustomerSuggestions = useCallback(async (query: string) => {
    const params = new URLSearchParams({ q: query.trim(), limit: '8' });
    const res = await apiFetch<{ suggestions: CustomerSuggestion[] }>(
      `/api/customers/suggest?${params.toString()}`
    );
    return res.suggestions;
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'ALL' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [products, search, category]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        (c.farmer_id || '').toLowerCase().includes(q) ||
        (c.aadhaar_number || '').includes(q)
    );
  }, [customers, customerSearch]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  function addToCart(product: Product) {
    setError('');
    setSuccessMsg('');
    if (product.stock_qty <= 0) {
      setError(`${product.name} is out of stock.`);
      return;
    }

    setCart((prev) => {
      const existing = prev.find((line) => line.product.id === product.id);
      if (existing) {
        if (existing.qty + 1 > product.stock_qty) {
          setError(`Only ${product.stock_qty} ${product.unit} available for ${product.name}.`);
          return prev;
        }
        return prev.map((line) =>
          line.product.id === product.id ? { ...line, qty: line.qty + 1 } : line
        );
      }
      return [
        ...prev,
        {
          product,
          qty: 1,
          soldPrice: String(product.selling_price),
        },
      ];
    });
  }

  function updateQty(productId: number, nextQty: number) {
    setError('');
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((l) => l.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((l) => {
        if (l.product.id !== productId) return l;
        const clamped = Math.min(nextQty, l.product.stock_qty);
        if (nextQty > l.product.stock_qty) {
          setError(`Max available stock for ${l.product.name} is ${l.product.stock_qty} ${l.product.unit}.`);
        }
        return { ...l, qty: clamped };
      })
    );
  }

  function updateSoldPrice(productId: number, value: string) {
    setCart((prev) =>
      prev.map((l) => (l.product.id === productId ? { ...l, soldPrice: value } : l))
    );
  }

  const subtotal = useMemo(() => {
    return cart.reduce((sum, line) => {
      const rate = Math.max(0, Number(line.soldPrice) || 0);
      return round2(sum + line.qty * rate);
    }, 0);
  }, [cart]);

  const minAllowedBillTotal = useMemo(() => {
    return cart.reduce((sum, line) => {
      const { minAllowed } = getProductPriceBounds(line.product);
      return round2(sum + line.qty * minAllowed);
    }, 0);
  }, [cart]);

  const rawDiscountNum = Number(discount || 0);
  const discountVal = Math.max(0, round2(Number.isFinite(rawDiscountNum) ? rawDiscountNum : 0));
  const maxAllowedDiscount = Math.max(0, round2(subtotal - minAllowedBillTotal));
  const billTotal = Math.max(0, round2(subtotal - Math.min(discountVal, subtotal)));

  const walkInPhoneCheck = useMemo(() => validatePhoneNumber(walkInPhone), [walkInPhone]);
  const newCustPhoneCheck = useMemo(() => validatePhoneNumber(newCustPhone), [newCustPhone]);

  const validationError = useMemo(() => {
    for (const line of cart) {
      const rate = Number(line.soldPrice);
      const { fixedPrice, costPrice, minAllowed, maxAllowed } = getProductPriceBounds(line.product);
      if (
        line.soldPrice === '' ||
        !Number.isFinite(rate) ||
        rate < 0 ||
        (fixedPrice > 0 && rate <= 0)
      ) {
        return `Enter a valid selling rate for ${line.product.name}.`;
      }
      if (rate < minAllowed || rate > maxAllowed) {
        return costPrice > 0 && rate < costPrice
          ? `${line.product.name}: rate ₹${rate} cannot be below DB cost price (₹${costPrice}).`
          : `${line.product.name}: rate ₹${rate} must be within ₹${minAllowed} – ₹${maxAllowed}.`;
      }
    }
    if (discount !== '' && (!Number.isFinite(rawDiscountNum) || rawDiscountNum < 0)) {
      return 'Discount cannot be negative.';
    }
    if (discountVal > subtotal) {
      return `Discount (${formatCurrency(discountVal)}) cannot exceed subtotal (${formatCurrency(subtotal)}).`;
    }
    if (cart.length > 0 && billTotal < minAllowedBillTotal) {
      return `Bill total (${formatCurrency(billTotal)}) cannot go below DB minimum (${formatCurrency(minAllowedBillTotal)}). Max discount: ${formatCurrency(maxAllowedDiscount)}.`;
    }
    if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
      const partialNum = Number(partialPaid || 0);
      if (!Number.isFinite(partialNum) || partialNum <= 0 || partialNum >= billTotal) {
        return `Partial payment must be more than ₹0 and less than ${formatCurrency(billTotal)}.`;
      }
    }
    if (!selectedCustomerId && walkInPhone.trim() && !walkInPhoneCheck.valid) {
      return `Walk-in phone: ${walkInPhoneCheck.error}`;
    }
    return '';
  }, [cart, discount, rawDiscountNum, discountVal, subtotal, billTotal, minAllowedBillTotal, maxAllowedDiscount, paymentMethod, partialPaid, selectedCustomerId, walkInPhone, walkInPhoneCheck]);

  let paidNow = billTotal;
  let creditAdded = 0;

  if (paymentMethod === 'CREDIT') {
    paidNow = 0;
    creditAdded = billTotal;
  } else if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
    const p = Math.min(billTotal, Math.max(0, Number(partialPaid) || 0));
    paidNow = round2(p);
    creditAdded = Math.max(0, round2(billTotal - paidNow));
  }

  function openQuickNewCustomer(prefillFromWalkIn = false) {
    setNewCustError('');
    if (prefillFromWalkIn) {
      setNewCustName(walkInName.trim());
      setNewCustPhone(walkInPhone.trim());
    }
    setShowNewCustomer(true);
  }

  async function handleQuickCreateCustomer(e: FormEvent) {
    e.preventDefault();
    setNewCustError('');

    if (!newCustPhoneCheck.valid) {
      setNewCustError(newCustPhoneCheck.error);
      return;
    }

    const aadhaarDigits = newCustAadhaar.replace(/\D/g, '');
    if (aadhaarDigits && aadhaarDigits.length !== 12) {
      setNewCustError('Aadhaar card number must be exactly 12 digits.');
      return;
    }

    setCreatingCustomer(true);
    try {
      const res = await apiFetch<{ customer: Customer }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: newCustName,
          phone: newCustPhoneCheck.normalized,
          aadhaar_number: aadhaarDigits || null,
          farmer_id: newCustFarmerId.trim() || null,
          address: newCustAddress,
          notes: newCustNotes,
        }),
      });
      setCustomers((prev) => [res.customer, ...prev]);
      setSelectedCustomerId(res.customer.id);
      setWalkInName('');
      setWalkInPhone('');
      setWalkInMatches([]);
      setShowNewCustomer(false);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustAadhaar('');
      setNewCustFarmerId('');
      setNewCustAddress('');
      setNewCustNotes('');
    } catch (err) {
      setNewCustError(err instanceof Error ? err.message : 'Failed to create customer');
    } finally {
      setCreatingCustomer(false);
    }
  }

  const banaCreditAvailable = selectedCustomer ? Math.max(0, round2(selectedCustomer.bana_credit || 0)) : 0;
  const effectiveUseBanaCredit =
    Boolean(selectedCustomer && banaCreditAvailable > 0 && useBanaCredit && creditAdded > 0);
  const banaOffsetOnSale = effectiveUseBanaCredit ? Math.min(banaCreditAvailable, creditAdded) : 0;
  const netAddedToDebt = Math.max(0, round2(creditAdded - banaOffsetOnSale));

  async function handleCheckout() {
    setError('');
    setSuccessMsg('');
    if (cart.length === 0) {
      setError('Add at least one item to the bill.');
      return;
    }
    if (validationError) {
      setError(validationError);
      return;
    }
    if (creditAdded > 0 && !selectedCustomerId) {
      setError('Select or create a customer to record unpaid/credit balance.');
      return;
    }

    const normalizedWalkInPhone = walkInPhone.trim()
      ? walkInPhoneCheck.valid
        ? walkInPhoneCheck.normalized
        : walkInPhone.trim()
      : '';
    const walkInLabel =
      !selectedCustomerId && (walkInName.trim() || normalizedWalkInPhone)
        ? `Walk-in: ${[walkInName.trim(), normalizedWalkInPhone].filter(Boolean).join(' • ')}`
        : '';
    const combinedNotes = [walkInLabel, billNotes.trim()].filter(Boolean).join(' | ');

    setSubmitting(true);
    try {
      const payload = {
        customer_id: selectedCustomerId || null,
        payment_method: paymentMethod,
        paid_amount: paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY' ? paidNow : undefined,
        use_bana_credit: effectiveUseBanaCredit,
        discount_amount: discountVal,
        expected_total: billTotal,
        notes: combinedNotes,
        items: cart.map((line) => ({
          product_id: line.product.id,
          qty: line.qty,
          sold_price: Number(line.soldPrice),
        })),
      };

      const res = await apiFetch<{ sale: Sale }>('/api/sales', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setCompletedSale(res.sale);
      setCart([]);
      setDiscount('');
      setPartialPaid('');
      setUseBanaCredit(false);
      setBillNotes('');
      setWalkInName('');
      setWalkInPhone('');
      setWalkInMatches([]);
      setSuccessMsg(`Bill ${res.sale.invoice_no} completed & stock updated.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete sale');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Billing Counter (POS)</h1>
          <p className="text-sm text-stone-500">
            Select products, adjust selling rate if needed, and bill via Cash, GPay, or Customer Credit.
          </p>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Product Picker */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-stone-200 p-4 shadow-xs space-y-4">
          <SearchSuggestInput<ProductSuggestion>
            value={search}
            onChange={setSearch}
            fetchSuggestions={fetchProductSuggestions}
            onSelect={(item) => {
              const full = products.find((p) => p.id === item.id);
              if (full) {
                addToCart(full);
              } else {
                setSearch(item.name);
              }
            }}
            getKey={(item) => item.id}
            placeholder="Search pesticide, insecticide, fertilizer, brand, or SKU..."
            emptyText="No matching products found in database."
            renderItem={(item) => (
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ProductThumbnail
                    name={item.name}
                    category={item.category}
                    imageUrl={item.image_url}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-stone-900 truncate">{item.name}</div>
                    <div className="text-xs text-stone-500 truncate">
                      {item.category}
                      {item.brand ? ` • ${item.brand}` : ''}
                      {item.pack_size ? ` • ${item.pack_size}` : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-bold text-sm text-emerald-800">
                    {formatCurrency(item.selling_price)}
                  </div>
                  <div
                    className={`text-[11px] font-medium ${
                      item.stock_qty <= 0 ? 'text-red-600' : 'text-stone-500'
                    }`}
                  >
                    {item.stock_qty} {item.unit}
                  </div>
                </div>
              </div>
            )}
          />

          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  category === cat
                    ? 'bg-emerald-700 text-white'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                {cat === 'ALL' ? 'All Items' : cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[60vh] overflow-y-auto pr-1">
            {filteredProducts.map((product) => {
              const outOfStock = product.stock_qty <= 0;
              const lowStock = product.stock_qty > 0 && product.stock_qty <= product.low_stock_threshold;
              return (
                <button
                  key={product.id}
                  onClick={() => addToCart(product)}
                  disabled={outOfStock}
                  className={`text-left p-3.5 rounded-xl border transition flex flex-col justify-between gap-2 ${
                    outOfStock
                      ? 'bg-stone-50 border-stone-200 opacity-50 cursor-not-allowed'
                      : 'bg-white border-stone-200 hover:border-emerald-500 hover:bg-emerald-50/30 cursor-pointer'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {product.category}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          outOfStock
                            ? 'text-red-600'
                            : lowStock
                            ? 'text-amber-700'
                            : 'text-stone-500'
                        }`}
                      >
                        Stock: {product.stock_qty} {product.unit}
                      </span>
                    </div>
                    <div className="flex items-start gap-3 mt-2.5">
                      <ProductThumbnail
                        name={product.name}
                        category={product.category}
                        imageUrl={product.image_url}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-stone-900 text-sm line-clamp-2">
                          {product.name}
                        </div>
                        <div className="text-xs text-stone-500 mt-0.5 truncate">
                          {[product.brand, product.pack_size].filter(Boolean).join(' • ') || product.unit}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                    <span className="font-bold text-emerald-800 text-base">
                      {formatCurrency(product.selling_price)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <Plus className="w-3.5 h-3.5" /> Add
                    </span>
                  </div>
                </button>
              );
            })}
            {filteredProducts.length === 0 && (
              <div className="col-span-full py-10 text-center text-sm text-stone-500">
                No matching products found.
              </div>
            )}
          </div>
        </div>

        {/* Right: Active Bill & Checkout */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-stone-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-stone-200 pb-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-emerald-700" />
              <h2 className="font-semibold text-stone-900">Current Bill ({cart.length} items)</h2>
            </div>
            {cart.length > 0 && (
              <button
                onClick={() => setCart([])}
                className="text-xs text-red-600 hover:text-red-700 font-medium cursor-pointer"
              >
                Clear bill
              </button>
            )}
          </div>

          {/* Customer Selector */}
          <div className="bg-stone-50 rounded-xl p-3.5 border border-stone-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                Customer / Farmer
              </label>
              <button
                type="button"
                onClick={() => openQuickNewCustomer(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Quick New Customer
              </button>
            </div>
            <SearchSuggestInput<CustomerSuggestion>
              value={customerSearch}
              onChange={setCustomerSearch}
              fetchSuggestions={fetchCustomerSuggestions}
              onSelect={(item) => {
                setSelectedCustomerId(item.id);
                setCustomerSearch(item.name);
                setWalkInName('');
                setWalkInPhone('');
                setWalkInMatches([]);
              }}
              getKey={(item) => item.id}
              placeholder="Search by name, phone, Farmer ID, or Aadhaar..."
              emptyText="No matching customers found."
              inputClassName="!py-1.5 !text-xs bg-white"
              renderItem={(item) => (
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-stone-900 truncate">{item.name}</div>
                    <div className="text-[11px] text-stone-500 truncate">
                      {item.phone}
                      {item.farmer_id ? ` • ID: ${item.farmer_id}` : ''}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      item.balance_due > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {item.balance_due > 0 ? `Due: ${formatCurrency(item.balance_due)}` : 'Cleared'}
                  </span>
                </div>
              )}
            />
            <select
              value={selectedCustomerId}
              onChange={(e) => {
                const nextId = e.target.value ? Number(e.target.value) : '';
                setSelectedCustomerId(nextId);
                if (nextId !== '') {
                  setWalkInMatches([]);
                }
              }}
              className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="">Walk-in Customer (Enter phone/name below)</option>
              {filteredCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.phone}
                  {c.farmer_id ? ` [${c.farmer_id}]` : ''}
                  {c.balance_due > 0 ? ` (Due: ${formatCurrency(c.balance_due)})` : ''}
                </option>
              ))}
            </select>

            {selectedCustomer ? (
              <div className="space-y-1 pt-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-600 truncate max-w-[50%]">
                    {selectedCustomer.address || 'No address saved'}
                  </span>
                  <div className="flex items-center gap-2">
                    {selectedCustomer.bana_credit > 0 && (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">
                        bana_credit: {formatCurrency(selectedCustomer.bana_credit)}
                      </span>
                    )}
                    <span
                      className={`font-semibold ${
                        selectedCustomer.balance_due > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      Debt: {formatCurrency(selectedCustomer.balance_due)}
                    </span>
                  </div>
                </div>
                {(selectedCustomer.farmer_id || selectedCustomer.aadhaar_number) && (
                  <div className="flex flex-wrap gap-2 text-[11px] text-stone-500">
                    {selectedCustomer.farmer_id && (
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                        Farmer ID: {selectedCustomer.farmer_id}
                      </span>
                    )}
                    {selectedCustomer.aadhaar_number && (
                      <span className="px-2 py-0.5 rounded bg-white text-stone-700 border border-stone-200">
                        Aadhaar: {formatAadhaar(selectedCustomer.aadhaar_number)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 pt-1 border-t border-stone-200/80">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] uppercase font-semibold text-stone-500 mb-0.5">
                      Walk-in Phone
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={14}
                      value={walkInPhone}
                      onChange={(e) => setWalkInPhone(e.target.value)}
                      placeholder="10-digit mobile (checks DB)..."
                      className={`w-full px-2.5 py-1.5 rounded-lg border bg-white text-xs focus:outline-none focus:ring-2 ${
                        walkInPhone.trim()
                          ? walkInPhoneCheck.valid
                            ? 'border-emerald-400 focus:ring-emerald-600'
                            : 'border-red-300 focus:ring-red-500'
                          : 'border-stone-300 focus:ring-emerald-600'
                      }`}
                    />
                    {walkInPhone.trim() && (
                      <div
                        className={`mt-1 flex items-center gap-1 text-[10px] font-medium ${
                          walkInPhoneCheck.valid ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {walkInPhoneCheck.valid ? (
                          <>
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>Verified ({walkInPhoneCheck.normalized})</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>{walkInPhoneCheck.error}</span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-semibold text-stone-500 mb-0.5">
                      Walk-in Name
                    </label>
                    <input
                      type="text"
                      value={walkInName}
                      onChange={(e) => setWalkInName(e.target.value)}
                      placeholder="Optional buyer name..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                {walkInMatches.length > 0 && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 space-y-1.5">
                    <div className="text-[11px] font-semibold text-emerald-900">
                      Matching customer found in database — select to avoid duplicate entry:
                    </div>
                    <div className="space-y-1 max-h-32 overflow-y-auto">
                      {walkInMatches.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-emerald-200"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-stone-900 truncate">
                              {m.name}{' '}
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 ml-1">
                                {m.match_reason}
                              </span>
                            </div>
                            <div className="text-[11px] text-stone-500 truncate">
                              {m.phone}
                              {m.farmer_id ? ` • ID: ${m.farmer_id}` : ''}
                              {m.balance_due > 0
                                ? ` • Due: ${formatCurrency(m.balance_due)}`
                                : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomerId(m.id);
                              setCustomerSearch(m.name);
                              setWalkInName('');
                              setWalkInPhone('');
                              setWalkInMatches([]);
                            }}
                            className="px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                          >
                            Use Customer
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {walkInMatches.length === 0 &&
                  (walkInPhone.replace(/\D/g, '').length >= 10 || walkInName.trim().length >= 2) && (
                    <div className="flex items-center justify-between text-[11px] text-stone-500 px-1">
                      <span>No matching customer in database.</span>
                      <button
                        type="button"
                        onClick={() => openQuickNewCustomer(true)}
                        className="font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                      >
                        + Save as New Customer
                      </button>
                    </div>
                  )}
              </div>
            )}
          </div>

          {/* Cart Items */}
          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {cart.length === 0 ? (
              <div className="py-8 text-center text-sm text-stone-400 border border-dashed border-stone-200 rounded-xl">
                Click any product on the left to start billing.
              </div>
            ) : (
              cart.map((line) => {
                const rate = Number(line.soldPrice);
                const safeRate = Number.isFinite(rate) && rate >= 0 ? rate : 0;
                const lineTotal = round2(line.qty * safeRate);
                const priceEdited = safeRate !== line.product.selling_price;
                const { fixedPrice, minAllowed, maxAllowed } = getProductPriceBounds(line.product);
                const rateInvalid =
                  line.soldPrice === '' ||
                  !Number.isFinite(rate) ||
                  rate < minAllowed ||
                  rate > maxAllowed ||
                  (fixedPrice > 0 && rate <= 0);

                return (
                  <div
                    key={line.product.id}
                    className={`p-3 rounded-xl border bg-white space-y-2 ${
                      rateInvalid ? 'border-red-300 bg-red-50/30' : 'border-stone-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-stone-900">
                          {line.product.name}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          Fixed Price: {formatCurrency(line.product.selling_price)} / {line.product.unit}
                          {priceEdited && (
                            <span className="ml-1.5 text-amber-700 font-semibold">(Edited)</span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => updateQty(line.product.id, 0)}
                        className="text-stone-400 hover:text-red-600 cursor-pointer p-1"
                        title="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 items-center">
                      <div>
                        <label className="block text-[10px] uppercase text-stone-400 font-semibold">
                          Qty ({line.product.unit})
                        </label>
                        <div className="flex items-center mt-0.5">
                          <button
                            type="button"
                            onClick={() => updateQty(line.product.id, line.qty - 1)}
                            className="p-1.5 border border-stone-300 rounded-l-lg hover:bg-stone-100 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min="0.1"
                            step="any"
                            value={line.qty}
                            onChange={(e) => updateQty(line.product.id, Number(e.target.value))}
                            className="w-full text-center py-1 border-y border-stone-300 text-xs font-semibold focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => updateQty(line.product.id, line.qty + 1)}
                            className="p-1.5 border border-stone-300 rounded-r-lg hover:bg-stone-100 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase text-stone-400 font-semibold">
                          Sell Rate (₹)
                        </label>
                        <input
                          type="number"
                          min={minAllowed}
                          max={maxAllowed}
                          step="any"
                          value={line.soldPrice}
                          onChange={(e) => updateSoldPrice(line.product.id, e.target.value)}
                          className={`w-full mt-0.5 px-2.5 py-1 rounded-lg border text-xs font-semibold focus:outline-none focus:ring-2 ${
                            rateInvalid
                              ? 'border-red-400 text-red-700 focus:ring-red-500'
                              : 'border-stone-300 focus:ring-emerald-600'
                          }`}
                        />
                        <span
                          className={`block text-[10px] mt-0.5 ${
                            rateInvalid ? 'text-red-600 font-semibold' : 'text-stone-400'
                          }`}
                        >
                          Range: {formatCurrency(minAllowed)}–{formatCurrency(maxAllowed)}
                        </span>
                      </div>

                      <div className="text-right">
                        <span className="block text-[10px] uppercase text-stone-400 font-semibold">
                          Line Total
                        </span>
                        <span className="font-bold text-sm text-stone-900">
                          {formatCurrency(lineTotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Payment Method */}
          <div className="space-y-2.5 pt-2 border-t border-stone-200">
            <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
              Payment Mode
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('CASH')}
                className={`py-2 px-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer ${
                  paymentMethod === 'CASH'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                }`}
              >
                <Banknote className="w-4 h-4" />
                Cash
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('GPAY')}
                className={`py-2 px-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer ${
                  paymentMethod === 'GPAY'
                    ? 'bg-sky-700 text-white border-sky-700'
                    : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                }`}
              >
                <Smartphone className="w-4 h-4" />
                GPay
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('CREDIT')}
                className={`py-2 px-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer ${
                  paymentMethod === 'CREDIT'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                Pay Later
              </button>
            </div>
            {selectedCustomer && selectedCustomer.bana_credit > 0 && (
              <label className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-xs text-emerald-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useBanaCredit}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setUseBanaCredit(checked);
                    if (checked && (paymentMethod === 'CASH' || paymentMethod === 'GPAY')) {
                      setPaymentMethod('CREDIT');
                    }
                  }}
                  className="mt-0.5 rounded border-emerald-400 text-emerald-700"
                />
                <span>
                  Adjust from Farmer&apos;s <code className="font-mono font-semibold">bana_credit</code> (
                  <strong>{formatCurrency(selectedCustomer.bana_credit)}</strong> available)
                  {creditAdded === 0 && useBanaCredit ? ' — switched to Pay Later/Adjust mode.' : '.'}
                </span>
              </label>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('PARTIAL_CASH')}
                className={`py-1.5 px-2 rounded-lg border text-xs font-medium cursor-pointer ${
                  paymentMethod === 'PARTIAL_CASH'
                    ? 'bg-amber-50 border-amber-500 text-amber-800 font-semibold'
                    : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                }`}
              >
                Partial Cash + Balance
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('PARTIAL_GPAY')}
                className={`py-1.5 px-2 rounded-lg border text-xs font-medium cursor-pointer ${
                  paymentMethod === 'PARTIAL_GPAY'
                    ? 'bg-amber-50 border-amber-500 text-amber-800 font-semibold'
                    : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
                }`}
              >
                Partial GPay + Balance
              </button>
            </div>

            {(paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') && (
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Amount Paid Now ({paymentMethod === 'PARTIAL_CASH' ? 'Cash' : 'GPay'})
                </label>
                <input
                  type="number"
                  min="0"
                  max={billTotal}
                  step="any"
                  value={partialPaid}
                  onChange={(e) => setPartialPaid(e.target.value)}
                  placeholder="Enter amount paid now"
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-stone-500 mb-1">Extra Discount (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-1.5 rounded-lg border border-stone-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-stone-500 mb-1">Note (optional)</label>
                <input
                  type="text"
                  value={billNotes}
                  onChange={(e) => setBillNotes(e.target.value)}
                  placeholder="Crop / remark..."
                  className="w-full px-3 py-1.5 rounded-lg border border-stone-300 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Totals */}
          <div className="bg-stone-50 rounded-xl p-4 border border-stone-200 space-y-1.5 text-sm">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>
            {discountVal > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span>-{formatCurrency(discountVal)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold text-stone-900 pt-1.5 border-t border-stone-200">
              <span>Bill Total</span>
              <span>{formatCurrency(billTotal)}</span>
            </div>
            <div className="flex justify-between text-xs text-emerald-700 font-semibold">
              <span>Paying Now</span>
              <span>{formatCurrency(paidNow)}</span>
            </div>
            {creditAdded > 0 && (
              <div className="flex justify-between text-xs text-amber-700 font-semibold">
                <span>Unpaid Amount on Bill</span>
                <span>{formatCurrency(creditAdded)}</span>
              </div>
            )}
            {banaOffsetOnSale > 0 && (
              <div className="flex justify-between text-xs text-indigo-700 font-semibold">
                <span>Adjusted via bana_credit</span>
                <span>-{formatCurrency(banaOffsetOnSale)}</span>
              </div>
            )}
            {selectedCustomer && creditAdded > 0 && (
              <div className="flex justify-between text-xs text-stone-600 pt-1 border-t border-stone-200">
                <span>New Item Debt for {selectedCustomer.name}</span>
                <span className="font-bold text-amber-800">
                  {formatCurrency(selectedCustomer.balance_due + netAddedToDebt)}
                </span>
              </div>
            )}
          </div>

          {validationError && cart.length > 0 && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={submitting || cart.length === 0 || Boolean(validationError)}
            onClick={handleCheckout}
            className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold shadow-sm transition cursor-pointer"
          >
            {submitting ? 'Saving Bill...' : `Complete Sale • ${formatCurrency(billTotal)}`}
          </button>
        </div>
      </div>

      {/* Quick Add Customer Modal */}
      {showNewCustomer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-stone-900">New Farmer / Customer</h3>
            {newCustError && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-sm">
                {newCustError}
              </div>
            )}
            {newCustMatches.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1.5">
                <div className="text-xs font-semibold text-amber-900">
                  Existing customer match found in database:
                </div>
                {newCustMatches.slice(0, 3).map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-amber-200 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-stone-900 truncate">
                        {m.name} ({m.match_reason})
                      </div>
                      <div className="text-[11px] text-stone-500 truncate">
                        {m.phone}
                        {m.farmer_id ? ` • ID: ${m.farmer_id}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId(m.id);
                        setCustomerSearch(m.name);
                        setShowNewCustomer(false);
                        setWalkInName('');
                        setWalkInPhone('');
                      }}
                      className="px-2.5 py-1 rounded-md bg-emerald-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Use Existing
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={handleQuickCreateCustomer} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Farmer / Buyer Name"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Phone Number *</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={14}
                  required
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 ${
                    newCustPhone.trim()
                      ? newCustPhoneCheck.valid
                        ? 'border-emerald-400 focus:ring-emerald-600'
                        : 'border-red-300 focus:ring-red-500'
                      : 'border-stone-300 focus:ring-emerald-600'
                  }`}
                  placeholder="10-digit mobile number"
                />
                {newCustPhone.trim() && (
                  <div
                    className={`mt-1 flex items-center gap-1 text-xs font-medium ${
                      newCustPhoneCheck.valid ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {newCustPhoneCheck.valid ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Verified 10-digit mobile ({newCustPhoneCheck.normalized})</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{newCustPhoneCheck.error}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Aadhaar Card Number
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={14}
                    value={newCustAadhaar}
                    onChange={(e) => setNewCustAadhaar(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                    placeholder="12-digit Aadhaar"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Farmer ID
                  </label>
                  <input
                    type="text"
                    value={newCustFarmerId}
                    onChange={(e) => setNewCustFarmerId(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm uppercase"
                    placeholder="e.g. FM-1024"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Address / Village</label>
                <textarea
                  rows={2}
                  value={newCustAddress}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Village, street, landmark..."
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={newCustNotes}
                  onChange={(e) => setNewCustNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Crop details or remark"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCustomer(false)}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-sm font-medium text-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingCustomer}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  {creatingCustomer ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {completedSale && (
        <InvoiceModal
          sale={completedSale}
          settings={settings}
          onClose={() => setCompletedSale(null)}
        />
      )}
    </div>
  );
}
