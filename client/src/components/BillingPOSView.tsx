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
import { apiFetch, formatCurrency } from '../api';
import type {
  Customer,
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

export function BillingPOSView({ settings, realtimeEvent }: BillingPOSViewProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [cart, setCart] = useState<CartLine[]>([]);

  const [selectedCustomerId, setSelectedCustomerId] = useState<number | ''>('');
  const [customerSearch, setCustomerSearch] = useState('');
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
  const [newCustAddress, setNewCustAddress] = useState('');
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
        c.address.toLowerCase().includes(q)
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
      return sum + line.qty * rate;
    }, 0);
  }, [cart]);

  const discountVal = Math.min(subtotal, Math.max(0, Number(discount) || 0));
  const billTotal = Math.max(0, Math.round((subtotal - discountVal) * 100) / 100);

  let paidNow = billTotal;
  let creditAdded = 0;

  if (paymentMethod === 'CREDIT') {
    paidNow = 0;
    creditAdded = billTotal;
  } else if (paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY') {
    const p = Math.min(billTotal, Math.max(0, Number(partialPaid) || 0));
    paidNow = Math.round(p * 100) / 100;
    creditAdded = Math.max(0, Math.round((billTotal - paidNow) * 100) / 100);
  }

  async function handleQuickCreateCustomer(e: FormEvent) {
    e.preventDefault();
    setNewCustError('');
    setCreatingCustomer(true);
    try {
      const res = await apiFetch<{ customer: Customer }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: newCustName,
          phone: newCustPhone,
          address: newCustAddress,
        }),
      });
      setCustomers((prev) => [res.customer, ...prev]);
      setSelectedCustomerId(res.customer.id);
      setShowNewCustomer(false);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustAddress('');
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
    if (creditAdded > 0 && !selectedCustomerId) {
      setError('Select or create a customer to record unpaid/credit balance.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        customer_id: selectedCustomerId || null,
        payment_method: paymentMethod,
        paid_amount: paymentMethod === 'PARTIAL_CASH' || paymentMethod === 'PARTIAL_GPAY' ? paidNow : undefined,
        discount_amount: discountVal,
        notes: billNotes,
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
                Customer
              </label>
              <button
                type="button"
                onClick={() => setShowNewCustomer(true)}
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
              }}
              getKey={(item) => item.id}
              placeholder="Search customer by name or phone..."
              emptyText="No matching customers found."
              inputClassName="!py-1.5 !text-xs bg-white"
              renderItem={(item) => (
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-stone-900 truncate">{item.name}</div>
                    <div className="text-[11px] text-stone-500 truncate">{item.phone}</div>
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
              onChange={(e) => setSelectedCustomerId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="">Walk-in Customer (Cash / GPay only)</option>
              {filteredCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.phone}
                  {c.balance_due > 0 ? ` (Due: ${formatCurrency(c.balance_due)})` : ''}
                </option>
              ))}
            </select>
            {selectedCustomer && (
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-stone-600 truncate max-w-[60%]">
                  {selectedCustomer.address || 'No address saved'}
                </span>
                <span
                  className={`font-semibold ${
                    selectedCustomer.balance_due > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  Existing Balance: {formatCurrency(selectedCustomer.balance_due)}
                </span>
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
                const rate = Math.max(0, Number(line.soldPrice) || 0);
                const lineTotal = line.qty * rate;
                const priceEdited = rate !== line.product.selling_price;

                return (
                  <div
                    key={line.product.id}
                    className="p-3 rounded-xl border border-stone-200 bg-white space-y-2"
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
                          min="0"
                          step="any"
                          value={line.soldPrice}
                          onChange={(e) => updateSoldPrice(line.product.id, e.target.value)}
                          className="w-full mt-0.5 px-2.5 py-1 rounded-lg border border-stone-300 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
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
                <span>Added to Customer Balance</span>
                <span>{formatCurrency(creditAdded)}</span>
              </div>
            )}
            {selectedCustomer && creditAdded > 0 && (
              <div className="flex justify-between text-xs text-stone-600 pt-1 border-t border-stone-200">
                <span>New Total Balance for {selectedCustomer.name}</span>
                <span className="font-bold text-amber-800">
                  {formatCurrency(selectedCustomer.balance_due + creditAdded)}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={submitting || cart.length === 0}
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
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-stone-900">New Customer</h3>
            {newCustError && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-sm">
                {newCustError}
              </div>
            )}
            <form onSubmit={handleQuickCreateCustomer} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Farmer / Buyer Name"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Phone Number *</label>
                <input
                  type="text"
                  required
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="10-digit mobile number"
                />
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
