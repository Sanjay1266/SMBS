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
import { useToast } from '../context/ToastContext';
import { EmptyState, GlassCard, StatusBadge } from './ui/GlassPrimitives';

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
  const { pushToast } = useToast();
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
      setBillNotes('');
      setWalkInName('');
      setWalkInPhone('');
      setWalkInMatches([]);
      setSuccessMsg(`Bill ${res.sale.invoice_no} completed & stock updated.`);
      pushToast({
        tone: 'success',
        title: `Bill ${res.sale.invoice_no} Completed`,
        message: `${formatCurrency(res.sale.total_amount)} (${res.sale.payment_method})`,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete sale');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Billing Counter (POS)
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Select agro products, verify rate bounds, and bill via Cash, GPay, or Customer Credit.
          </p>
        </div>
        <StatusBadge
          tone={cart.length > 0 ? 'success' : 'neutral'}
          label={`${products.filter((p) => p.stock_qty > 0).length} items ready to bill`}
        />
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-4 py-3 rounded-xl text-sm">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 bg-[var(--status-success-bg)] border border-[var(--status-success-border)] text-[var(--status-success-text)] px-4 py-3 rounded-xl text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Product Picker */}
        <GlassCard className="xl:col-span-7 p-4 sm:p-5 space-y-4">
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
                    <div className="font-semibold text-sm text-[var(--text-primary)] truncate">
                      {item.name}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] truncate">
                      {item.category}
                      {item.brand ? ` • ${item.brand}` : ''}
                      {item.pack_size ? ` • ${item.pack_size}` : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="font-bold text-sm text-[var(--accent-emerald)]">
                    {formatCurrency(item.selling_price)}
                  </div>
                  <div
                    className={`text-[11px] font-medium ${
                      item.stock_qty <= 0 ? 'text-[var(--status-danger-text)]' : 'text-[var(--text-muted)]'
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
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer border ${
                  category === cat
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-emerald)] border-[var(--border-accent)]'
                    : 'bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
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
                  className={`text-left p-3.5 rounded-xl border transition flex flex-col justify-between gap-2.5 ${
                    outOfStock
                      ? 'bg-[var(--bg-glass-hover)]/40 border-[var(--border-subtle)] opacity-45 cursor-not-allowed'
                      : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft)]/50 cursor-pointer'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)]">
                        {product.category}
                      </span>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          outOfStock
                            ? 'text-[var(--status-danger-text)]'
                            : lowStock
                            ? 'text-[var(--status-warn-text)]'
                            : 'text-[var(--text-muted)]'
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
                        <div className="font-semibold text-[var(--text-primary)] text-sm line-clamp-2">
                          {product.name}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                          {[product.brand, product.pack_size].filter(Boolean).join(' • ') || product.unit}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                    <span className="font-bold text-[var(--accent-emerald)] text-base tabular-nums">
                      {formatCurrency(product.selling_price)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)]">
                      <Plus className="w-3.5 h-3.5 text-[var(--accent-emerald)]" /> Add
                    </span>
                  </div>
                </button>
              );
            })}
            {filteredProducts.length === 0 && (
              <div className="col-span-full">
                <EmptyState
                  icon={<ShoppingCart className="w-5 h-5" />}
                  title="No matching products"
                  description="Adjust your category chip or search query."
                />
              </div>
            )}
          </div>
        </GlassCard>

        {/* Right: Active Bill & Checkout */}
        <GlassCard className="xl:col-span-5 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-[var(--accent-emerald)]" />
              <h2 className="font-semibold text-[var(--text-primary)]">
                Current Bill ({cart.length} items)
              </h2>
            </div>
            {cart.length > 0 && (
              <button
                onClick={() => setCart([])}
                className="text-xs text-[var(--status-danger-text)] hover:underline font-medium cursor-pointer"
              >
                Clear bill
              </button>
            )}
          </div>

          {/* Customer Selector */}
          <div className="bg-[var(--bg-glass-hover)] rounded-xl p-3.5 border border-[var(--border-subtle)] space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Customer / Farmer
              </label>
              <button
                type="button"
                onClick={() => openQuickNewCustomer(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-emerald)] hover:underline cursor-pointer"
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
              inputClassName="!py-1.5 !text-xs"
              renderItem={(item) => (
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {item.phone}
                      {item.farmer_id ? ` • ID: ${item.farmer_id}` : ''}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 tabular-nums ${
                      item.balance_due > 0
                        ? 'text-[var(--status-warn-text)]'
                        : 'text-[var(--status-success-text)]'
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
              className="glass-select w-full px-3 py-2 rounded-xl text-sm"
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
              <div className="space-y-1.5 pt-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)] truncate max-w-[60%]">
                    {selectedCustomer.address || 'No address saved'}
                  </span>
                  <span
                    className={`font-semibold tabular-nums ${
                      selectedCustomer.balance_due > 0
                        ? 'text-[var(--status-warn-text)]'
                        : 'text-[var(--status-success-text)]'
                    }`}
                  >
                    Existing Balance: {formatCurrency(selectedCustomer.balance_due)}
                  </span>
                </div>
                {(selectedCustomer.farmer_id || selectedCustomer.aadhaar_number) && (
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    {selectedCustomer.farmer_id && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)] font-mono">
                        Farmer ID: {selectedCustomer.farmer_id}
                      </span>
                    )}
                    {selectedCustomer.aadhaar_number && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-charcoal)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-mono">
                        Aadhaar: {formatAadhaar(selectedCustomer.aadhaar_number)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] uppercase font-semibold text-[var(--text-muted)] mb-1">
                      Walk-in Phone
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={14}
                      value={walkInPhone}
                      onChange={(e) => setWalkInPhone(e.target.value)}
                      placeholder="10-digit mobile..."
                      className="glass-input w-full px-2.5 py-1.5 rounded-lg text-xs font-mono"
                    />
                    {walkInPhone.trim() && (
                      <div
                        className={`mt-1 flex items-center gap-1 text-[10px] font-medium ${
                          walkInPhoneCheck.valid
                            ? 'text-[var(--status-success-text)]'
                            : 'text-[var(--status-danger-text)]'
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
                    <label className="block text-[10px] uppercase font-semibold text-[var(--text-muted)] mb-1">
                      Walk-in Name
                    </label>
                    <input
                      type="text"
                      value={walkInName}
                      onChange={(e) => setWalkInName(e.target.value)}
                      placeholder="Optional buyer name..."
                      className="glass-input w-full px-2.5 py-1.5 rounded-lg text-xs"
                    />
                  </div>
                </div>

                {walkInMatches.length > 0 && (
                  <div className="bg-[var(--status-success-bg)] border border-[var(--status-success-border)] rounded-xl p-2.5 space-y-1.5">
                    <div className="text-[11px] font-semibold text-[var(--status-success-text)]">
                      Matching customer found in database — select to avoid duplicate entry:
                    </div>
                    <div className="space-y-1 max-h-32 overflow-y-auto">
                      {walkInMatches.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-2 bg-[var(--bg-charcoal)] rounded-lg px-2.5 py-1.5 border border-[var(--border-subtle)]"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                              {m.name}{' '}
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-emerald)] ml-1">
                                {m.match_reason}
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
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
                            className="px-2.5 py-1 rounded-lg bg-[var(--accent-forest)] hover:brightness-110 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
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
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] px-1">
                      <span>No matching customer in database.</span>
                      <button
                        type="button"
                        onClick={() => openQuickNewCustomer(true)}
                        className="font-semibold text-[var(--accent-emerald)] hover:underline cursor-pointer"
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
              <div className="py-8 text-center text-sm text-[var(--text-muted)] border border-dashed border-[var(--border-subtle)] rounded-xl">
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
                    className={`p-3 rounded-xl border space-y-2.5 ${
                      rateInvalid
                        ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-glass-hover)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-[var(--text-primary)]">
                          {line.product.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Fixed Price: {formatCurrency(line.product.selling_price)} / {line.product.unit}
                          {priceEdited && (
                            <span className="ml-1.5 text-[var(--status-warn-text)] font-semibold">
                              (Edited)
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => updateQty(line.product.id, 0)}
                        className="text-[var(--text-muted)] hover:text-[var(--status-danger-text)] cursor-pointer p-1"
                        title="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 items-start">
                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-muted)] font-semibold">
                          Qty ({line.product.unit})
                        </label>
                        <div className="flex items-center mt-1">
                          <button
                            type="button"
                            onClick={() => updateQty(line.product.id, line.qty - 1)}
                            className="p-1.5 border border-[var(--border-subtle)] bg-[var(--bg-charcoal)] text-[var(--text-secondary)] rounded-l-lg hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min="0.1"
                            step="any"
                            value={line.qty}
                            onChange={(e) => updateQty(line.product.id, Number(e.target.value))}
                            className="w-full text-center py-1 border-y border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-primary)] text-xs font-semibold focus:outline-none tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => updateQty(line.product.id, line.qty + 1)}
                            className="p-1.5 border border-[var(--border-subtle)] bg-[var(--bg-charcoal)] text-[var(--text-secondary)] rounded-r-lg hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-muted)] font-semibold">
                          Sell Rate (₹)
                        </label>
                        <input
                          type="number"
                          min={minAllowed}
                          max={maxAllowed}
                          step="any"
                          value={line.soldPrice}
                          onChange={(e) => updateSoldPrice(line.product.id, e.target.value)}
                          className={`glass-input w-full mt-1 px-2.5 py-1 rounded-lg text-xs font-semibold tabular-nums ${
                            rateInvalid ? 'border-[var(--status-danger-border)] text-[var(--status-danger-text)]' : ''
                          }`}
                        />
                        <span
                          className={`block text-[10px] mt-0.5 tabular-nums ${
                            rateInvalid
                              ? 'text-[var(--status-danger-text)] font-semibold'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          Range: {formatCurrency(minAllowed)}–{formatCurrency(maxAllowed)}
                        </span>
                      </div>

                      <div className="text-right">
                        <span className="block text-[10px] uppercase text-[var(--text-muted)] font-semibold">
                          Line Total
                        </span>
                        <span className="font-bold text-sm text-[var(--text-primary)] tabular-nums mt-1 inline-block">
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
          <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
            <label className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Payment Mode
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('CASH')}
                className={`py-2 px-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer transition-all ${
                  paymentMethod === 'CASH'
                    ? 'bg-[var(--status-success-bg)] text-[var(--status-success-text)] border-[var(--status-success-border)]'
                    : 'bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Banknote className="w-4 h-4" />
                Cash
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('GPAY')}
                className={`py-2 px-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer transition-all ${
                  paymentMethod === 'GPAY'
                    ? 'bg-[var(--status-info-bg)] text-[var(--status-info-text)] border-[var(--status-info-border)]'
                    : 'bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Smartphone className="w-4 h-4" />
                GPay
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('CREDIT')}
                className={`py-2 px-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer transition-all ${
                  paymentMethod === 'CREDIT'
                    ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn-text)] border-[var(--status-warn-border)]'
                    : 'bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                Pay Later
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('PARTIAL_CASH')}
                className={`py-1.5 px-2 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                  paymentMethod === 'PARTIAL_CASH'
                    ? 'bg-[var(--status-warn-bg)] border-[var(--status-warn-border)] text-[var(--status-warn-text)]'
                    : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                Partial Cash + Balance
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('PARTIAL_GPAY')}
                className={`py-1.5 px-2 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                  paymentMethod === 'PARTIAL_GPAY'
                    ? 'bg-[var(--status-warn-bg)] border-[var(--status-warn-border)] text-[var(--status-warn-text)]'
                    : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                Partial GPay + Balance
              </button>
            </div>

            {(paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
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
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm tabular-nums"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">
                  Extra Discount (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  placeholder="0"
                  className="glass-input w-full px-3 py-1.5 rounded-xl text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Note (optional)</label>
                <input
                  type="text"
                  value={billNotes}
                  onChange={(e) => setBillNotes(e.target.value)}
                  placeholder="Crop / remark..."
                  className="glass-input w-full px-3 py-1.5 rounded-xl text-sm"
                />
              </div>
            </div>
          </div>

          {/* Totals */}
          <div className="bg-[var(--bg-glass-hover)] rounded-xl p-4 border border-[var(--border-subtle)] space-y-1.5 text-sm tabular-nums">
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>Subtotal</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>
            {discountVal > 0 && (
              <div className="flex justify-between text-[var(--accent-emerald)]">
                <span>Discount</span>
                <span>-{formatCurrency(discountVal)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold text-[var(--text-primary)] pt-1.5 border-t border-[var(--border-subtle)]">
              <span>Bill Total</span>
              <span>{formatCurrency(billTotal)}</span>
            </div>
            <div className="flex justify-between text-xs text-[var(--status-success-text)] font-semibold">
              <span>Paying Now</span>
              <span>{formatCurrency(paidNow)}</span>
            </div>
            {creditAdded > 0 && (
              <div className="flex justify-between text-xs text-[var(--status-warn-text)] font-semibold">
                <span>Added to Customer Balance</span>
                <span>{formatCurrency(creditAdded)}</span>
              </div>
            )}
            {selectedCustomer && creditAdded > 0 && (
              <div className="flex justify-between text-xs text-[var(--text-secondary)] pt-1 border-t border-[var(--border-subtle)]">
                <span>New Total Balance for {selectedCustomer.name}</span>
                <span className="font-bold text-[var(--status-warn-text)]">
                  {formatCurrency(selectedCustomer.balance_due + creditAdded)}
                </span>
              </div>
            )}
          </div>

          {validationError && cart.length > 0 && (
            <div className="flex items-center gap-2 bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-3 py-2 rounded-xl text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={submitting || cart.length === 0 || Boolean(validationError)}
            onClick={handleCheckout}
            className="w-full py-3 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-45 text-white font-semibold transition cursor-pointer"
          >
            {submitting ? 'Saving Bill...' : `Complete Sale • ${formatCurrency(billTotal)}`}
          </button>
        </GlassCard>
      </div>

      {/* Quick Add Customer Modal */}
      {showNewCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-panel-elevated rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-[var(--text-primary)]">New Farmer / Customer</h3>
            {newCustError && (
              <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-3 py-2 rounded-xl text-sm">
                {newCustError}
              </div>
            )}
            {newCustMatches.length > 0 && (
              <div className="bg-[var(--status-warn-bg)] border border-[var(--status-warn-border)] rounded-xl p-3 space-y-1.5">
                <div className="text-xs font-semibold text-[var(--status-warn-text)]">
                  Existing customer match found in database:
                </div>
                {newCustMatches.slice(0, 3).map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 bg-[var(--bg-charcoal)] rounded-lg px-2.5 py-1.5 border border-[var(--border-subtle)] text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--text-primary)] truncate">
                        {m.name} ({m.match_reason})
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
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
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent-forest)] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Use Existing
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={handleQuickCreateCustomer} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm"
                  placeholder="Farmer / Buyer Name"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Phone Number *
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={14}
                  required
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm font-mono"
                  placeholder="10-digit mobile number"
                />
                {newCustPhone.trim() && (
                  <div
                    className={`mt-1 flex items-center gap-1 text-xs font-medium ${
                      newCustPhoneCheck.valid
                        ? 'text-[var(--status-success-text)]'
                        : 'text-[var(--status-danger-text)]'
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
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Aadhaar Card Number
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={14}
                    value={newCustAadhaar}
                    onChange={(e) => setNewCustAadhaar(e.target.value)}
                    className="glass-input w-full px-3 py-2 rounded-xl text-sm font-mono"
                    placeholder="12-digit Aadhaar"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Farmer ID
                  </label>
                  <input
                    type="text"
                    value={newCustFarmerId}
                    onChange={(e) => setNewCustFarmerId(e.target.value.toUpperCase())}
                    className="glass-input w-full px-3 py-2 rounded-xl text-sm uppercase font-mono"
                    placeholder="e.g. FM-1024"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Address / Village
                </label>
                <textarea
                  rows={2}
                  value={newCustAddress}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm"
                  placeholder="Village, street, landmark..."
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={newCustNotes}
                  onChange={(e) => setNewCustNotes(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm"
                  placeholder="Crop details or remark"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCustomer(false)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingCustomer}
                  className="px-4 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 text-white text-sm font-semibold cursor-pointer"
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
