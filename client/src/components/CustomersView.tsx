import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Banknote,
  CheckCircle2,
  Edit3,
  MapPin,
  Phone,
  Receipt,
  Scale,
  ShoppingBag,
  Smartphone,
  UserPlus,
  Wallet,
} from 'lucide-react';
import {
  apiFetch,
  formatAadhaar,
  formatCurrency,
  formatDateTime,
  paymentMethodLabel,
  validatePhoneNumber,
} from '../api';
import type {
  BananaIntake,
  BananaSettlement,
  Customer,
  CustomerMatch,
  CustomerPayment,
  CustomerSuggestion,
  Sale,
  ShopSettings,
} from '../types';
import { InvoiceModal } from './InvoiceModal';
import { SearchSuggestInput } from './SearchSuggestInput';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';

interface CustomerDetailResponse {
  customer: Customer;
  lastPurchase: Sale | null;
  sales: Sale[];
  payments: CustomerPayment[];
  bananaIntakes?: BananaIntake[];
  bananaSettlements?: BananaSettlement[];
}

interface CustomersViewProps {
  initialCustomerId?: number | null;
  settings: ShopSettings | null;
  realtimeEvent: RealtimeChangeEvent | null;
}

export function CustomersView({ initialCustomerId, settings, realtimeEvent }: CustomersViewProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [onlyWithBalance, setOnlyWithBalance] = useState(false);
  const [onlyWithBanaCredit, setOnlyWithBanaCredit] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(initialCustomerId || null);
  const [detail, setDetail] = useState<CustomerDetailResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Create / Edit Customer Modal
  const [showCustModal, setShowCustModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [custModalError, setCustModalError] = useState('');
  const [custMatches, setCustMatches] = useState<CustomerMatch[]>([]);
  const [custForm, setCustForm] = useState({
    name: '',
    phone: '',
    aadhaar_number: '',
    farmer_id: '',
    address: '',
    notes: '',
  });

  // Custom partial payment toggle (optional, single-stretch full settlement is primary)
  const [showCustomPay, setShowCustomPay] = useState(false);
  const [customAmount, setCustomAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [settling, setSettling] = useState(false);
  const [customConvertAmt, setCustomConvertAmt] = useState('');
  const [showCustomConvert, setShowCustomConvert] = useState(false);

  const [invoiceSale, setInvoiceSale] = useState<Sale | null>(null);

  const fetchCustomerSuggestions = useCallback(async (query: string) => {
    const params = new URLSearchParams({ q: query.trim(), limit: '8' });
    const res = await apiFetch<{ suggestions: CustomerSuggestion[] }>(
      `/api/customers/suggest?${params.toString()}`
    );
    return res.suggestions;
  }, []);

  async function loadCustomers(searchOverride?: string) {
    setLoadingList(true);
    try {
      const activeSearch = searchOverride !== undefined ? searchOverride : search;
      const params = new URLSearchParams();
      if (activeSearch.trim()) params.set('search', activeSearch.trim());
      if (onlyWithBalance) params.set('onlyWithBalance', '1');
      if (onlyWithBanaCredit) params.set('onlyWithBanaCredit', '1');
      const res = await apiFetch<{ customers: Customer[] }>(`/api/customers?${params.toString()}`);
      setCustomers(res.customers);
      if (res.customers.length > 0 && !selectedId) {
        setSelectedId(res.customers[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load customers');
    } finally {
      setLoadingList(false);
    }
  }

  async function loadDetail(id: number) {
    setLoadingDetail(true);
    try {
      const res = await apiFetch<CustomerDetailResponse>(`/api/customers/${id}`);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load customer ledger');
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    loadCustomers();
  }, [onlyWithBalance, onlyWithBanaCredit]);

  useEffect(() => {
    if (initialCustomerId) setSelectedId(initialCustomerId);
  }, [initialCustomerId]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId]);

  useRealtimeRefresh(
    realtimeEvent,
    ['customers', 'sales', 'customer_payments', 'banana_intakes', 'banana_settlements'],
    () => {
      loadCustomers();
      if (selectedId) loadDetail(selectedId);
    }
  );

  useEffect(() => {
    if (!showCustModal) {
      setCustMatches([]);
      return;
    }
    const phoneDigits = custForm.phone.replace(/\D/g, '');
    const aadhaarDigits = custForm.aadhaar_number.replace(/\D/g, '');
    const farmer = custForm.farmer_id.trim();
    const trimmedName = custForm.name.trim();

    if (
      phoneDigits.length < 3 &&
      aadhaarDigits.length < 4 &&
      farmer.length < 2 &&
      trimmedName.length < 2
    ) {
      setCustMatches([]);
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
        setCustMatches(
          res.matches.filter((m) => !editingCustomer || m.id !== editingCustomer.id)
        );
      } catch {
        setCustMatches([]);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [
    showCustModal,
    editingCustomer,
    custForm.name,
    custForm.phone,
    custForm.aadhaar_number,
    custForm.farmer_id,
  ]);

  function openAddModal() {
    setEditingCustomer(null);
    setCustModalError('');
    setCustForm({
      name: '',
      phone: '',
      aadhaar_number: '',
      farmer_id: '',
      address: '',
      notes: '',
    });
    setShowCustModal(true);
  }

  function openEditModal(c: Customer) {
    setEditingCustomer(c);
    setCustModalError('');
    setCustForm({
      name: c.name,
      phone: c.phone,
      aadhaar_number: c.aadhaar_number || '',
      farmer_id: c.farmer_id || '',
      address: c.address,
      notes: c.notes,
    });
    setShowCustModal(true);
  }

  const custPhoneCheck = validatePhoneNumber(custForm.phone);

  async function handleSaveCustomer(e: FormEvent) {
    e.preventDefault();
    setCustModalError('');

    if (!custPhoneCheck.valid) {
      setCustModalError(custPhoneCheck.error);
      return;
    }

    const aadhaarDigits = custForm.aadhaar_number.replace(/\D/g, '');
    if (aadhaarDigits && aadhaarDigits.length !== 12) {
      setCustModalError('Aadhaar card number must be exactly 12 digits.');
      return;
    }

    const payload = {
      name: custForm.name,
      phone: custPhoneCheck.normalized,
      aadhaar_number: aadhaarDigits || null,
      farmer_id: custForm.farmer_id.trim() || null,
      address: custForm.address,
      notes: custForm.notes,
    };

    try {
      if (editingCustomer) {
        await apiFetch(`/api/customers/${editingCustomer.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        const res = await apiFetch<{ customer: Customer }>('/api/customers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSelectedId(res.customer.id);
      }
      setShowCustModal(false);
      await loadCustomers();
      if (editingCustomer && selectedId === editingCustomer.id) {
        await loadDetail(editingCustomer.id);
      }
    } catch (err) {
      setCustModalError(err instanceof Error ? err.message : 'Failed to save customer');
    }
  }

  async function handleSettleBalance(method: 'CASH' | 'GPAY', settleFull: boolean) {
    if (!detail) return;
    setError('');
    setSuccessMsg('');
    setSettling(true);
    try {
      const payload: Record<string, unknown> = {
        payment_method: method,
        settle_full: settleFull,
        note: payNote,
      };
      if (!settleFull) {
        payload.amount = Number(customAmount);
      }
      const res = await apiFetch<{ customer: Customer; payment: CustomerPayment }>(
        `/api/customers/${detail.customer.id}/pay`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setSuccessMsg(
        `Received ${formatCurrency(res.payment.amount)} via ${method}. Remaining balance: ${formatCurrency(
          res.customer.balance_due
        )}.`
      );
      setShowCustomPay(false);
      setCustomAmount('');
      setPayNote('');
      await Promise.all([loadCustomers(), loadDetail(detail.customer.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment settlement failed');
    } finally {
      setSettling(false);
    }
  }

  async function handleConvertBanaCreditToDebt(fullApplicable: boolean) {
    if (!detail) return;
    setError('');
    setSuccessMsg('');
    setSettling(true);
    try {
      const maxConvert = Math.min(detail.customer.bana_credit, detail.customer.balance_due);
      const amountToApply = fullApplicable ? maxConvert : Number(customConvertAmt || 0);
      const res = await apiFetch<{ customer: Customer; settlement: BananaSettlement }>(
        `/api/banana/farmers/${detail.customer.id}/apply-credit-to-debt`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: amountToApply,
            note: payNote,
          }),
        }
      );
      setPayNote('');
      setCustomConvertAmt('');
      setShowCustomConvert(false);
      setSuccessMsg(
        `Converted ${formatCurrency(res.settlement.amount)} from bana_credit to settle item debt. Remaining bana_credit: ${formatCurrency(res.customer.bana_credit)} | Item Debt: ${formatCurrency(res.customer.balance_due)}.`
      );
      await loadCustomers();
      await loadDetail(detail.customer.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert bana_credit to debt');
    } finally {
      setSettling(false);
    }
  }

  async function handleBananaPayout(method: 'CASH' | 'GPAY') {
    if (!detail) return;
    setError('');
    setSuccessMsg('');
    setSettling(true);
    try {
      const res = await apiFetch<{ customer: Customer; settlement: BananaSettlement }>(
        `/api/banana/farmers/${detail.customer.id}/payout`,
        {
          method: 'POST',
          body: JSON.stringify({
            payment_method: method,
            settle_full: true,
            note: payNote,
          }),
        }
      );
      setPayNote('');
      setSuccessMsg(
        `Paid ${formatCurrency(res.settlement.amount)} (${method}) to ${detail.customer.name} from bana_credit.`
      );
      await loadCustomers();
      await loadDetail(detail.customer.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record banana payout');
    } finally {
      setSettling(false);
    }
  }

  async function openInvoice(saleId: number) {
    try {
      const res = await apiFetch<{ sale: Sale }>(`/api/sales/${saleId}`);
      setInvoiceSale(res.sale);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load invoice');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Customers &amp; Credit Ledger</h1>
          <p className="text-sm text-stone-500">
            Track customer details, inspect what they bought last, and settle their remaining balance in one attempt.
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold shadow-sm cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          Add Customer
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Customers Directory */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
          <div className="p-4 border-b border-stone-200 space-y-3">
            <div className="flex gap-2">
              <SearchSuggestInput<CustomerSuggestion>
                className="flex-1"
                inputClassName="!py-2"
                value={search}
                onChange={setSearch}
                fetchSuggestions={fetchCustomerSuggestions}
                onSelect={(item) => {
                  setSearch(item.name);
                  setSelectedId(item.id);
                  loadCustomers(item.name);
                }}
                onEnterWithoutSelection={() => loadCustomers()}
                getKey={(item) => item.id}
                placeholder="Name, phone, Farmer ID, Aadhaar, or address..."
                emptyText="No matching customers found in database."
                renderItem={(item) => (
                  <div className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-stone-900 truncate">{item.name}</div>
                      <div className="text-[11px] text-stone-500 truncate">
                        {item.phone}
                        {item.farmer_id ? ` • ID: ${item.farmer_id}` : ''}
                        {item.address ? ` • ${item.address}` : ''}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        item.balance_due > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {item.balance_due > 0 ? formatCurrency(item.balance_due) : 'Cleared'}
                    </span>
                  </div>
                )}
              />
              <button
                onClick={() => loadCustomers()}
                className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-stone-700 cursor-pointer"
              >
                Find
              </button>
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithBalance}
                  onChange={(e) => setOnlyWithBalance(e.target.checked)}
                  className="rounded border-stone-300 text-emerald-700"
                />
                Unpaid item balance
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-emerald-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithBanaCredit}
                  onChange={(e) => setOnlyWithBanaCredit(e.target.checked)}
                  className="rounded border-emerald-300 text-emerald-700"
                />
                Has bana_credit
              </label>
            </div>
          </div>

          <div className="divide-y divide-stone-100 max-h-[68vh] overflow-y-auto">
            {loadingList ? (
              <div className="p-6 text-sm text-stone-500 text-center">Loading customers...</div>
            ) : customers.length === 0 ? (
              <div className="p-6 text-sm text-stone-500 text-center">No customers found.</div>
            ) : (
              customers.map((c) => {
                const isSelected = c.id === selectedId;
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      setSuccessMsg('');
                      setSelectedId(c.id);
                    }}
                    className={`w-full p-4 text-left transition cursor-pointer ${
                      isSelected ? 'bg-emerald-50/80 border-l-4 border-l-emerald-700' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-stone-900 text-sm">{c.name}</div>
                        <div className="text-xs text-stone-500 mt-0.5">
                          {c.phone}
                          {c.farmer_id && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-semibold">
                              {c.farmer_id}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`text-sm font-bold ${
                            c.balance_due > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatCurrency(c.balance_due)}
                        </div>
                        <div className="text-[10px] uppercase text-stone-400">
                          {c.balance_due > 0 ? 'Item Debt' : 'Cleared'}
                        </div>
                        {c.bana_credit > 0 && (
                          <div className="mt-1 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            bana_credit: {formatCurrency(c.bana_credit)}
                          </div>
                        )}
                      </div>
                    </div>
                    {c.last_items_summary && (
                      <div className="mt-2 text-xs text-stone-500 truncate">
                        Last bought: <span className="text-stone-700">{c.last_items_summary}</span>
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Customer Detail, Last Purchase & Single-Stretch Settlement */}
        <div className="lg:col-span-7 space-y-5">
          {!selectedId || !detail ? (
            <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center text-stone-500 text-sm">
              {loadingDetail ? 'Loading customer details...' : 'Select a customer to view their profile, last purchase, and balance.'}
            </div>
          ) : (
            <>
              {/* Profile + Balance Summary */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-xl font-bold text-stone-900">{detail.customer.name}</h2>
                      <button
                        onClick={() => openEditModal(detail.customer)}
                        className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-500 cursor-pointer"
                        title="Edit customer details"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 mt-1.5 text-sm text-stone-600">
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-stone-400" />
                        {detail.customer.phone}
                      </span>
                      {detail.customer.address && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-stone-400" />
                          {detail.customer.address}
                        </span>
                      )}
                    </div>
                    {(detail.customer.farmer_id || detail.customer.aadhaar_number) && (
                      <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
                        {detail.customer.farmer_id && (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                            Farmer ID: {detail.customer.farmer_id}
                          </span>
                        )}
                        {detail.customer.aadhaar_number && (
                          <span className="px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-700 border border-stone-200 font-medium">
                            Aadhaar: {formatAadhaar(detail.customer.aadhaar_number)}
                          </span>
                        )}
                      </div>
                    )}
                    {detail.customer.notes && (
                      <p className="text-xs text-stone-500 mt-1.5">{detail.customer.notes}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <div
                      className={`px-4 py-3 rounded-xl border text-right ${
                        detail.customer.balance_due > 0
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-stone-50 border-stone-200'
                      }`}
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-600">
                        Item Debt to Receive
                      </div>
                      <div
                        className={`text-xl font-bold mt-0.5 ${
                          detail.customer.balance_due > 0 ? 'text-amber-800' : 'text-stone-800'
                        }`}
                      >
                        {formatCurrency(detail.customer.balance_due)}
                      </div>
                    </div>
                    <div
                      className={`px-4 py-3 rounded-xl border text-right ${
                        detail.customer.bana_credit > 0
                          ? 'bg-emerald-50 border-emerald-300'
                          : 'bg-stone-50 border-stone-200'
                      }`}
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                        bana_credit Payable
                      </div>
                      <div className="text-xl font-bold mt-0.5 text-emerald-800">
                        {formatCurrency(detail.customer.bana_credit)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-3 border-t border-stone-100 text-center">
                  <div className="bg-stone-50 rounded-xl p-2.5">
                    <div className="text-[11px] text-stone-500">Total Purchased</div>
                    <div className="font-bold text-stone-900 text-sm">
                      {formatCurrency(detail.customer.total_purchased)}
                    </div>
                  </div>
                  <div className="bg-stone-50 rounded-xl p-2.5">
                    <div className="text-[11px] text-stone-500">Total Paid</div>
                    <div className="font-bold text-emerald-700 text-sm">
                      {formatCurrency(detail.customer.total_paid)}
                    </div>
                  </div>
                  <div className="bg-stone-50 rounded-xl p-2.5">
                    <div className="text-[11px] text-stone-500">Last Purchase</div>
                    <div className="font-semibold text-stone-800 text-xs mt-0.5">
                      {formatDateTime(detail.customer.last_purchase_at)}
                    </div>
                  </div>
                </div>

                {/* Convert bana_credit to Item Debt or Pay Farmer */}
                {detail.customer.bana_credit > 0 && (
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-emerald-950 font-semibold text-sm">
                        <Scale className="w-4 h-4 text-emerald-700" />
                        <span>
                          Farmer <code className="font-mono">bana_credit</code>:{' '}
                          {formatCurrency(detail.customer.bana_credit)}
                        </span>
                      </div>
                      {detail.customer.balance_due > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const maxConv = Math.min(
                              detail.customer.bana_credit,
                              detail.customer.balance_due
                            );
                            setCustomConvertAmt(String(maxConv));
                            setShowCustomConvert((v) => !v);
                          }}
                          className="text-xs font-medium text-indigo-800 underline cursor-pointer"
                        >
                          {showCustomConvert ? 'Hide custom amount' : 'Convert partial amount?'}
                        </button>
                      )}
                    </div>

                    {detail.customer.balance_due > 0 && (
                      <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3 space-y-2">
                        <div className="text-xs text-indigo-900">
                          This farmer also owes{' '}
                          <strong>{formatCurrency(detail.customer.balance_due)}</strong> on agro items.
                          Convert up to{' '}
                          <strong>
                            {formatCurrency(
                              Math.min(detail.customer.bana_credit, detail.customer.balance_due)
                            )}
                          </strong>{' '}
                          from <code>bana_credit</code> directly to clear that debt:
                        </div>
                        {!showCustomConvert ? (
                          <button
                            type="button"
                            disabled={settling}
                            onClick={() => handleConvertBanaCreditToDebt(true)}
                            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            Convert{' '}
                            {formatCurrency(
                              Math.min(detail.customer.bana_credit, detail.customer.balance_due)
                            )}{' '}
                            bana_credit → Item Debt
                          </button>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="number"
                              min="1"
                              max={Math.min(
                                detail.customer.bana_credit,
                                detail.customer.balance_due
                              )}
                              step="any"
                              value={customConvertAmt}
                              onChange={(e) => setCustomConvertAmt(e.target.value)}
                              className="flex-1 min-w-[140px] px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-xs"
                              placeholder="Amount to convert"
                            />
                            <button
                              type="button"
                              disabled={settling}
                              onClick={() => handleConvertBanaCreditToDebt(false)}
                              className="px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Apply Conversion
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={settling}
                        onClick={() => handleBananaPayout('CASH')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        Pay Full {formatCurrency(detail.customer.bana_credit)} (Cash)
                      </button>
                      <button
                        type="button"
                        disabled={settling}
                        onClick={() => handleBananaPayout('GPAY')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        Pay Full (GPay)
                      </button>
                    </div>
                  </div>
                )}

                {/* Single-Stretch / Single-Attempt Full Balance Settlement */}
                {detail.customer.balance_due > 0 && (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                        <Wallet className="w-4 h-4" />
                        Settle Full Remaining Balance in One Attempt
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCustomPay((v) => !v)}
                        className="text-xs font-medium text-amber-800 underline cursor-pointer"
                      >
                        {showCustomPay ? 'Hide partial option' : 'Need partial amount?'}
                      </button>
                    </div>

                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder="Optional payment note (e.g. GPay ref # or settled at shop)"
                      className="w-full px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs"
                    />

                    {!showCustomPay ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={settling}
                          onClick={() => handleSettleBalance('CASH', true)}
                          className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer shadow-xs"
                        >
                          <Banknote className="w-4 h-4" />
                          Pay Full {formatCurrency(detail.customer.balance_due)} (Cash)
                        </button>
                        <button
                          type="button"
                          disabled={settling}
                          onClick={() => handleSettleBalance('GPAY', true)}
                          className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer shadow-xs"
                        >
                          <Smartphone className="w-4 h-4" />
                          Pay Full {formatCurrency(detail.customer.balance_due)} (GPay)
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max={detail.customer.balance_due}
                          step="any"
                          value={customAmount}
                          onChange={(e) => setCustomAmount(e.target.value)}
                          placeholder={`Amount (max ${detail.customer.balance_due})`}
                          className="flex-1 min-w-[140px] px-3 py-2 rounded-xl border border-amber-300 bg-white text-sm"
                        />
                        <button
                          type="button"
                          disabled={settling}
                          onClick={() => handleSettleBalance('CASH', false)}
                          className="px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Receive Cash
                        </button>
                        <button
                          type="button"
                          disabled={settling}
                          onClick={() => handleSettleBalance('GPAY', false)}
                          className="px-3.5 py-2 rounded-xl bg-sky-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Receive GPay
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* What They Bought Last */}
              <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 text-emerald-700" />
                    <h3 className="font-semibold text-stone-900">What They Bought Last</h3>
                  </div>
                  {detail.lastPurchase && (
                    <button
                      onClick={() => openInvoice(detail.lastPurchase!.id)}
                      className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                    >
                      View / Print Bill ({detail.lastPurchase.invoice_no})
                    </button>
                  )}
                </div>

                {!detail.lastPurchase ? (
                  <p className="text-sm text-stone-500">This customer has not purchased any items yet.</p>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between text-xs text-stone-500 bg-stone-50 px-3.5 py-2 rounded-xl">
                      <span>Date: {formatDateTime(detail.lastPurchase.created_at)}</span>
                      <span>Mode: {paymentMethodLabel(detail.lastPurchase.payment_method)}</span>
                      <span className="font-semibold text-stone-800">
                        Bill Total: {formatCurrency(detail.lastPurchase.total_amount)}
                      </span>
                    </div>
                    <table className="w-full text-sm">
                      <thead className="text-xs uppercase text-stone-400 border-b border-stone-200">
                        <tr>
                          <th className="py-2 text-left">Product</th>
                          <th className="py-2 text-right">Qty</th>
                          <th className="py-2 text-right">Sold Rate</th>
                          <th className="py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {(detail.lastPurchase.items || []).map((item) => (
                          <tr key={item.id}>
                            <td className="py-2 font-medium text-stone-800">{item.product_name}</td>
                            <td className="py-2 text-right text-stone-600">
                              {item.qty} {item.unit}
                            </td>
                            <td className="py-2 text-right text-stone-600">
                              {formatCurrency(item.sold_price)}
                            </td>
                            <td className="py-2 text-right font-semibold text-stone-900">
                              {formatCurrency(item.line_total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Purchase & Payment History */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
                  <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-stone-500" />
                    <h3 className="font-semibold text-stone-900 text-sm">All Purchases</h3>
                  </div>
                  <div className="divide-y divide-stone-100 max-h-60 overflow-y-auto">
                    {detail.sales.length === 0 ? (
                      <div className="p-4 text-xs text-stone-500">No purchases yet.</div>
                    ) : (
                      detail.sales.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => openInvoice(s.id)}
                          className="w-full px-4 py-3 text-left hover:bg-stone-50 flex items-center justify-between cursor-pointer"
                        >
                          <div>
                            <div className="font-mono text-xs font-semibold text-stone-800">
                              {s.invoice_no}
                            </div>
                            <div className="text-[11px] text-stone-500">
                              {formatDateTime(s.created_at)} • {paymentMethodLabel(s.payment_method)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-semibold text-stone-900">
                              {formatCurrency(s.total_amount)}
                            </div>
                            {s.credit_amount > 0 && (
                              <div className="text-[11px] text-amber-700">
                                +{formatCurrency(s.credit_amount)} due
                              </div>
                            )}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
                  <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-emerald-700" />
                    <h3 className="font-semibold text-stone-900 text-sm">Balance Settlements</h3>
                  </div>
                  <div className="divide-y divide-stone-100 max-h-60 overflow-y-auto">
                    {detail.payments.length === 0 ? (
                      <div className="p-4 text-xs text-stone-500">No balance payments recorded yet.</div>
                    ) : (
                      detail.payments.map((p) => (
                        <div key={p.id} className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="text-xs font-semibold text-emerald-800">
                              {p.payment_method} {p.is_full_settlement ? '• Full Settlement' : ''}
                            </div>
                            <div className="text-[11px] text-stone-500">
                              {formatDateTime(p.created_at)}
                            </div>
                            {p.note && <div className="text-[11px] text-stone-400">{p.note}</div>}
                          </div>
                          <div className="font-bold text-emerald-700 text-sm">
                            +{formatCurrency(p.amount)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Banana Weight Supplies & bana_credit Conversions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
                  <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
                    <Scale className="w-4 h-4 text-emerald-700" />
                    <h3 className="font-semibold text-stone-900 text-sm">Banana Weight Supplies</h3>
                  </div>
                  <div className="divide-y divide-stone-100 max-h-56 overflow-y-auto">
                    {!detail.bananaIntakes || detail.bananaIntakes.length === 0 ? (
                      <div className="p-4 text-xs text-stone-500">No banana weight deliveries yet.</div>
                    ) : (
                      detail.bananaIntakes.map((b) => (
                        <div key={b.id} className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="font-mono text-xs font-semibold text-stone-800">
                              {b.receipt_no} • {b.variety}
                            </div>
                            <div className="text-[11px] text-stone-500">
                              {b.net_weight_kg} kg @ {formatCurrency(b.rate_per_kg)}/kg •{' '}
                              {formatDateTime(b.created_at)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-bold text-stone-900">
                              {formatCurrency(b.total_amount)}
                            </div>
                            {b.credited_amount > 0 && (
                              <div className="text-[10px] text-emerald-700 font-semibold">
                                +{formatCurrency(b.credited_amount)} bana_credit
                              </div>
                            )}
                            {b.offset_to_debt > 0 && (
                              <div className="text-[10px] text-indigo-700 font-semibold">
                                -{formatCurrency(b.offset_to_debt)} debt
                              </div>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
                  <div className="px-4 py-3 border-b border-stone-200 flex items-center gap-2">
                    <ArrowRightLeft className="w-4 h-4 text-indigo-700" />
                    <h3 className="font-semibold text-stone-900 text-sm">
                      bana_credit Conversions &amp; Payouts
                    </h3>
                  </div>
                  <div className="divide-y divide-stone-100 max-h-56 overflow-y-auto">
                    {!detail.bananaSettlements || detail.bananaSettlements.length === 0 ? (
                      <div className="p-4 text-xs text-stone-500">
                        No bana_credit conversions or payouts yet.
                      </div>
                    ) : (
                      detail.bananaSettlements.map((bs) => (
                        <div key={bs.id} className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="text-xs font-semibold text-indigo-800">
                              {bs.settlement_type === 'DEBT_OFFSET'
                                ? 'Converted to Item Debt'
                                : bs.settlement_type === 'GPAY_PAYOUT'
                                  ? 'GPay Payout'
                                  : 'Cash Payout'}
                            </div>
                            <div className="text-[11px] text-stone-500">
                              {formatDateTime(bs.created_at)}
                            </div>
                            {bs.note && <div className="text-[11px] text-stone-400">{bs.note}</div>}
                          </div>
                          <div className="font-bold text-indigo-700 text-sm">
                            {formatCurrency(bs.amount)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add/Edit Customer Modal */}
      {showCustModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-stone-900">
              {editingCustomer ? 'Edit Farmer / Customer' : 'Create New Farmer / Customer'}
            </h3>
            {custModalError && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl text-sm">
                {custModalError}
              </div>
            )}
            {custMatches.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1.5">
                <div className="text-xs font-semibold text-amber-900">
                  Existing customer found in database:
                </div>
                {custMatches.slice(0, 3).map((m) => (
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
                        setSelectedId(m.id);
                        setShowCustModal(false);
                      }}
                      className="px-2.5 py-1 rounded-md bg-emerald-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Open Profile
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={handleSaveCustomer} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={custForm.name}
                  onChange={(e) => setCustForm({ ...custForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Full name"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Phone Number *
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={14}
                  required
                  value={custForm.phone}
                  onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-2 ${
                    custForm.phone.trim()
                      ? custPhoneCheck.valid
                        ? 'border-emerald-400 focus:ring-emerald-600'
                        : 'border-red-300 focus:ring-red-500'
                      : 'border-stone-300 focus:ring-emerald-600'
                  }`}
                  placeholder="10-digit mobile number"
                />
                {custForm.phone.trim() && (
                  <div
                    className={`mt-1 flex items-center gap-1 text-xs font-medium ${
                      custPhoneCheck.valid ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {custPhoneCheck.valid ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Verified 10-digit mobile ({custPhoneCheck.normalized})</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{custPhoneCheck.error}</span>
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
                    value={custForm.aadhaar_number}
                    onChange={(e) =>
                      setCustForm({ ...custForm, aadhaar_number: e.target.value })
                    }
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
                    value={custForm.farmer_id}
                    onChange={(e) =>
                      setCustForm({ ...custForm, farmer_id: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm uppercase"
                    placeholder="e.g. FM-1024"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Address</label>
                <textarea
                  rows={2}
                  value={custForm.address}
                  onChange={(e) => setCustForm({ ...custForm, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Village, street, landmark..."
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={custForm.notes}
                  onChange={(e) => setCustForm({ ...custForm, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="Crop details or payment preference"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustModal(false)}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-sm font-medium text-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  {editingCustomer ? 'Save Changes' : 'Create Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {invoiceSale && (
        <InvoiceModal
          sale={invoiceSale}
          settings={settings}
          onClose={() => setInvoiceSale(null)}
        />
      )}
    </div>
  );
}
