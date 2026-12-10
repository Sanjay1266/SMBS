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
import { useToast } from '../context/ToastContext';
import { EmptyState, GlassCard, StatusBadge } from './ui/GlassPrimitives';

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
  const { pushToast } = useToast();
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
  const [showCustomBanaPayout, setShowCustomBanaPayout] = useState(false);
  const [customBanaPayoutAmt, setCustomBanaPayoutAmt] = useState('');
  const [banaPayNote, setBanaPayNote] = useState('');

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
    setShowCustomPay(false);
    setCustomAmount('');
    setShowCustomConvert(false);
    setCustomConvertAmt('');
    setShowCustomBanaPayout(false);
    setCustomBanaPayoutAmt('');
    setBanaPayNote('');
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
      pushToast({
        tone: 'success',
        title: `Payment Recorded (${method})`,
        message: `Received ${formatCurrency(res.payment.amount)} from ${res.customer.name}`,
      });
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
      pushToast({
        tone: 'info',
        title: 'bana_credit Converted to Item Debt',
        message: `${formatCurrency(res.settlement.amount)} settled against agro balance`,
      });
      await loadCustomers();
      await loadDetail(detail.customer.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert bana_credit to debt');
    } finally {
      setSettling(false);
    }
  }

  async function handleBananaPayout(method: 'CASH' | 'GPAY', settleFull: boolean) {
    if (!detail) return;
    setError('');
    setSuccessMsg('');
    if (!settleFull) {
      const amt = Number(customBanaPayoutAmt);
      if (!Number.isFinite(amt) || amt <= 0 || amt > detail.customer.bana_credit + 0.01) {
        setError(`Enter a valid partial payout between ₹1 and ${formatCurrency(detail.customer.bana_credit)}.`);
        return;
      }
    }
    setSettling(true);
    try {
      const res = await apiFetch<{ customer: Customer; settlement: BananaSettlement }>(
        `/api/banana/farmers/${detail.customer.id}/payout`,
        {
          method: 'POST',
          body: JSON.stringify({
            payment_method: method,
            settle_full: settleFull,
            amount: settleFull ? undefined : Number(customBanaPayoutAmt),
            note: banaPayNote || payNote,
          }),
        }
      );
      setPayNote('');
      setBanaPayNote('');
      setCustomBanaPayoutAmt('');
      setShowCustomBanaPayout(false);
      setSuccessMsg(
        `Paid ${formatCurrency(res.settlement.amount)} (${method}) to ${detail.customer.name}. Remaining bana_credit: ${formatCurrency(res.customer.bana_credit)}.`
      );
      pushToast({
        tone: 'success',
        title: `Banana Payout Recorded (${method})`,
        message: `${formatCurrency(res.settlement.amount)} paid • Remaining Cr: ${formatCurrency(res.customer.bana_credit)}`,
      });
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
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Customers &amp; Credit Ledger
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Track customer details, inspect what they bought last, and settle their remaining balance or banana credit.
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 text-white text-sm font-semibold cursor-pointer transition-all"
        >
          <UserPlus className="w-4 h-4" />
          Add Customer
        </button>
      </div>

      {error && (
        <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-4 py-3 rounded-xl text-sm flex items-center gap-2">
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Customers Directory */}
        <GlassCard className="lg:col-span-5 overflow-hidden">
          <div className="p-4 border-b border-[var(--border-subtle)] space-y-3">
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
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {item.phone}
                        {item.farmer_id ? ` • ID: ${item.farmer_id}` : ''}
                        {item.address ? ` • ${item.address}` : ''}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 tabular-nums ${
                        item.balance_due > 0
                          ? 'text-[var(--status-warn-text)]'
                          : 'text-[var(--status-success-text)]'
                      }`}
                    >
                      {item.balance_due > 0 ? formatCurrency(item.balance_due) : 'Cleared'}
                    </span>
                  </div>
                )}
              />
              <button
                onClick={() => loadCustomers()}
                className="px-3.5 py-2 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                Find
              </button>
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithBalance}
                  onChange={(e) => setOnlyWithBalance(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#00A86B]"
                />
                Unpaid item balance
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--accent-emerald)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithBanaCredit}
                  onChange={(e) => setOnlyWithBanaCredit(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#00A86B]"
                />
                Has bana_credit
              </label>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] max-h-[68vh] overflow-y-auto">
            {loadingList ? (
              <div className="p-6 text-sm text-[var(--text-muted)] text-center">
                Loading customers...
              </div>
            ) : customers.length === 0 ? (
              <EmptyState
                icon={<Wallet className="w-5 h-5" />}
                title="No customers found"
                description="Try clearing search filters or add a new customer."
              />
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
                      isSelected
                        ? 'bg-[var(--accent-soft)] border-l-4 border-l-[var(--accent-emerald)]'
                        : 'hover:bg-[var(--bg-glass-hover)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[var(--text-primary)] text-sm">
                          {c.name}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] mt-0.5 font-mono">
                          {c.phone}
                          {c.farmer_id && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)] text-[10px] font-semibold">
                              {c.farmer_id}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div
                          className={`text-sm font-bold ${
                            c.balance_due > 0
                              ? 'text-[var(--status-warn-text)]'
                              : 'text-[var(--status-success-text)]'
                          }`}
                        >
                          {formatCurrency(c.balance_due)}
                        </div>
                        <div className="text-[10px] uppercase text-[var(--text-muted)]">
                          {c.balance_due > 0 ? 'Item Debt' : 'Cleared'}
                        </div>
                        {c.bana_credit > 0 && (
                          <div className="mt-1 inline-block px-1.5 py-0.5 rounded bg-[var(--status-success-bg)] border border-[var(--status-success-border)] text-[var(--status-success-text)] text-[10px] font-bold">
                            bana_credit: {formatCurrency(c.bana_credit)}
                          </div>
                        )}
                      </div>
                    </div>
                    {c.last_items_summary && (
                      <div className="mt-2 text-xs text-[var(--text-muted)] truncate">
                        Last bought:{' '}
                        <span className="text-[var(--text-secondary)]">{c.last_items_summary}</span>
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </GlassCard>

        {/* Right: Customer Detail, Last Purchase & Single-Stretch Settlement */}
        <div className="lg:col-span-7 space-y-5">
          {!selectedId || !detail ? (
            <GlassCard className="p-10 text-center text-[var(--text-muted)] text-sm">
              {loadingDetail
                ? 'Loading customer details...'
                : 'Select a customer to view their profile, last purchase, and balance.'}
            </GlassCard>
          ) : (
            <>
              {/* Profile + Balance Summary */}
              <GlassCard className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-xl font-bold text-[var(--text-primary)]">
                        {detail.customer.name}
                      </h2>
                      <button
                        onClick={() => openEditModal(detail.customer)}
                        className="p-1.5 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        title="Edit customer details"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 mt-1.5 text-sm text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1.5 font-mono">
                        <Phone className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                        {detail.customer.phone}
                      </span>
                      {detail.customer.address && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                          {detail.customer.address}
                        </span>
                      )}
                    </div>
                    {(detail.customer.farmer_id || detail.customer.aadhaar_number) && (
                      <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
                        {detail.customer.farmer_id && (
                          <StatusBadge
                            tone="success"
                            label={`Farmer ID: ${detail.customer.farmer_id}`}
                          />
                        )}
                        {detail.customer.aadhaar_number && (
                          <StatusBadge
                            tone="neutral"
                            label={`Aadhaar: ${formatAadhaar(detail.customer.aadhaar_number)}`}
                          />
                        )}
                      </div>
                    )}
                    {detail.customer.notes && (
                      <p className="text-xs text-[var(--text-muted)] mt-2">
                        {detail.customer.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2.5 tabular-nums">
                    <div
                      className={`px-4 py-3 rounded-xl border text-right ${
                        detail.customer.balance_due > 0
                          ? 'bg-[var(--status-warn-bg)] border-[var(--status-warn-border)]'
                          : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                        Item Debt to Receive
                      </div>
                      <div
                        className={`text-xl font-bold mt-0.5 ${
                          detail.customer.balance_due > 0
                            ? 'text-[var(--status-warn-text)]'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {formatCurrency(detail.customer.balance_due)}
                      </div>
                    </div>
                    <div
                      className={`px-4 py-3 rounded-xl border text-right ${
                        detail.customer.bana_credit > 0
                          ? 'bg-[var(--status-success-bg)] border-[var(--status-success-border)]'
                          : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--status-success-text)]">
                        bana_credit Payable
                      </div>
                      <div className="text-xl font-bold mt-0.5 text-[var(--accent-emerald)]">
                        {formatCurrency(detail.customer.bana_credit)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[var(--border-subtle)] text-center tabular-nums">
                  <div className="bg-[var(--bg-glass-hover)] rounded-xl p-2.5 border border-[var(--border-subtle)]">
                    <div className="text-[11px] text-[var(--text-muted)]">Total Purchased</div>
                    <div className="font-bold text-[var(--text-primary)] text-sm mt-0.5">
                      {formatCurrency(detail.customer.total_purchased)}
                    </div>
                  </div>
                  <div className="bg-[var(--bg-glass-hover)] rounded-xl p-2.5 border border-[var(--border-subtle)]">
                    <div className="text-[11px] text-[var(--text-muted)]">Total Paid</div>
                    <div className="font-bold text-[var(--status-success-text)] text-sm mt-0.5">
                      {formatCurrency(detail.customer.total_paid)}
                    </div>
                  </div>
                  <div className="bg-[var(--bg-glass-hover)] rounded-xl p-2.5 border border-[var(--border-subtle)]">
                    <div className="text-[11px] text-[var(--text-muted)]">Last Purchase</div>
                    <div className="font-semibold text-[var(--text-secondary)] text-xs mt-1">
                      {formatDateTime(detail.customer.last_purchase_at)}
                    </div>
                  </div>
                </div>

                {/* Convert bana_credit to Item Debt or Pay Farmer */}
                {detail.customer.bana_credit > 0 && (
                  <div className="bg-[var(--status-success-bg)] border border-[var(--status-success-border)] rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold text-sm">
                        <Scale className="w-4 h-4 text-[var(--accent-emerald)]" />
                        <span>
                          Farmer <code className="font-mono">bana_credit</code>:{' '}
                          <span className="tabular-nums text-[var(--accent-emerald)]">
                            {formatCurrency(detail.customer.bana_credit)}
                          </span>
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
                          className="text-xs font-medium text-[var(--status-info-text)] underline cursor-pointer"
                        >
                          {showCustomConvert ? 'Hide custom amount' : 'Convert partial amount?'}
                        </button>
                      )}
                    </div>

                    {detail.customer.balance_due > 0 && (
                      <div className="bg-[var(--status-info-bg)] border border-[var(--status-info-border)] rounded-xl p-3 space-y-2.5">
                        <div className="text-xs text-[var(--text-primary)]">
                          This farmer also owes{' '}
                          <strong className="tabular-nums">
                            {formatCurrency(detail.customer.balance_due)}
                          </strong>{' '}
                          on agro items. Convert up to{' '}
                          <strong className="tabular-nums">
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
                            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-cyan-700 hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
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
                              className="glass-input flex-1 min-w-[140px] px-3 py-1.5 rounded-lg text-xs tabular-nums"
                              placeholder="Amount to convert"
                            />
                            <button
                              type="button"
                              disabled={settling}
                              onClick={() => handleConvertBanaCreditToDebt(false)}
                              className="px-3 py-1.5 rounded-lg bg-cyan-700 hover:brightness-110 text-white text-xs font-semibold cursor-pointer"
                            >
                              Apply Conversion
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-2.5 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          Cash / GPay Payout
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!showCustomBanaPayout) {
                              setCustomBanaPayoutAmt(String(detail.customer.bana_credit));
                            }
                            setShowCustomBanaPayout((v) => !v);
                          }}
                          className="text-xs font-medium text-[var(--accent-emerald)] underline cursor-pointer"
                        >
                          {showCustomBanaPayout ? 'Hide partial option' : 'Need partial payout?'}
                        </button>
                      </div>

                      {!showCustomBanaPayout ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={settling}
                            onClick={() => handleBananaPayout('CASH', true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            Pay Full {formatCurrency(detail.customer.bana_credit)} (Cash)
                          </button>
                          <button
                            type="button"
                            disabled={settling}
                            onClick={() => handleBananaPayout('GPAY', true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-700 hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            Pay Full (GPay)
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={banaPayNote}
                            onChange={(e) => setBanaPayNote(e.target.value)}
                            placeholder="Optional payout note (e.g. GPay ref #)"
                            className="glass-input w-full px-3 py-1.5 rounded-xl text-xs"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="number"
                              min="1"
                              max={detail.customer.bana_credit}
                              step="any"
                              value={customBanaPayoutAmt}
                              onChange={(e) => setCustomBanaPayoutAmt(e.target.value)}
                              placeholder={`Amount (max ${detail.customer.bana_credit})`}
                              className="glass-input flex-1 min-w-[140px] px-3 py-2 rounded-xl text-sm tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={
                                settling ||
                                !Number.isFinite(Number(customBanaPayoutAmt)) ||
                                Number(customBanaPayoutAmt) <= 0 ||
                                Number(customBanaPayoutAmt) > detail.customer.bana_credit + 0.01
                              }
                              onClick={() => handleBananaPayout('CASH', false)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              Pay Cash
                            </button>
                            <button
                              type="button"
                              disabled={
                                settling ||
                                !Number.isFinite(Number(customBanaPayoutAmt)) ||
                                Number(customBanaPayoutAmt) <= 0 ||
                                Number(customBanaPayoutAmt) > detail.customer.bana_credit + 0.01
                              }
                              onClick={() => handleBananaPayout('GPAY', false)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-700 hover:brightness-110 disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Smartphone className="w-3.5 h-3.5" />
                              Pay GPay
                            </button>
                          </div>
                          {Number(customBanaPayoutAmt) > 0 &&
                            Number(customBanaPayoutAmt) <= detail.customer.bana_credit + 0.01 && (
                              <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                                Remaining bana_credit:{' '}
                                <strong className="text-[var(--accent-emerald)]">
                                  {formatCurrency(
                                    Math.max(
                                      0,
                                      Math.round(
                                        (detail.customer.bana_credit - Number(customBanaPayoutAmt)) *
                                          100
                                      ) / 100
                                    )
                                  )}
                                </strong>
                              </div>
                            )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Single-Stretch / Single-Attempt Full Balance Settlement */}
                {detail.customer.balance_due > 0 && (
                  <div className="bg-[var(--status-warn-bg)] border border-[var(--status-warn-border)] rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[var(--status-warn-text)] font-semibold text-sm">
                        <Wallet className="w-4 h-4" />
                        Settle Full Remaining Balance in One Attempt
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowCustomPay((v) => !v)}
                        className="text-xs font-medium text-[var(--status-warn-text)] underline cursor-pointer"
                      >
                        {showCustomPay ? 'Hide partial option' : 'Need partial amount?'}
                      </button>
                    </div>

                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder="Optional payment note (e.g. GPay ref # or settled at shop)"
                      className="glass-input w-full px-3 py-2 rounded-xl text-xs"
                    />

                    {!showCustomPay ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={settling}
                          onClick={() => handleSettleBalance('CASH', true)}
                          className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                        >
                          <Banknote className="w-4 h-4" />
                          Pay Full {formatCurrency(detail.customer.balance_due)} (Cash)
                        </button>
                        <button
                          type="button"
                          disabled={settling}
                          onClick={() => handleSettleBalance('GPAY', true)}
                          className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-sky-700 hover:brightness-110 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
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
                          className="glass-input flex-1 min-w-[140px] px-3 py-2 rounded-xl text-sm tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={settling}
                          onClick={() => handleSettleBalance('CASH', false)}
                          className="px-3.5 py-2 rounded-xl bg-[var(--accent-forest)] text-white text-xs font-semibold cursor-pointer"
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
              </GlassCard>

              {/* What They Bought Last */}
              <GlassCard className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 text-[var(--accent-emerald)]" />
                    <h3 className="font-semibold text-[var(--text-primary)]">
                      What They Bought Last
                    </h3>
                  </div>
                  {detail.lastPurchase && (
                    <button
                      onClick={() => openInvoice(detail.lastPurchase!.id)}
                      className="text-xs font-semibold text-[var(--accent-emerald)] hover:underline cursor-pointer font-mono"
                    >
                      View / Print Bill ({detail.lastPurchase.invoice_no})
                    </button>
                  )}
                </div>

                {!detail.lastPurchase ? (
                  <p className="text-sm text-[var(--text-muted)]">
                    This customer has not purchased any items yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between text-xs text-[var(--text-secondary)] bg-[var(--bg-glass-hover)] px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] tabular-nums">
                      <span>Date: {formatDateTime(detail.lastPurchase.created_at)}</span>
                      <span>Mode: {paymentMethodLabel(detail.lastPurchase.payment_method)}</span>
                      <span className="font-semibold text-[var(--text-primary)]">
                        Bill Total: {formatCurrency(detail.lastPurchase.total_amount)}
                      </span>
                    </div>
                    <table className="w-full text-sm">
                      <thead className="text-xs uppercase text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                        <tr>
                          <th className="py-2 text-left">Product</th>
                          <th className="py-2 text-right">Qty</th>
                          <th className="py-2 text-right">Sold Rate</th>
                          <th className="py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                        {(detail.lastPurchase.items || []).map((item) => (
                          <tr key={item.id}>
                            <td className="py-2.5 font-medium text-[var(--text-primary)]">
                              {item.product_name}
                            </td>
                            <td className="py-2.5 text-right text-[var(--text-secondary)]">
                              {item.qty} {item.unit}
                            </td>
                            <td className="py-2.5 text-right text-[var(--text-secondary)]">
                              {formatCurrency(item.sold_price)}
                            </td>
                            <td className="py-2.5 text-right font-semibold text-[var(--text-primary)]">
                              {formatCurrency(item.line_total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </GlassCard>

              {/* Purchase & Payment History */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <GlassCard className="overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-[var(--text-muted)]" />
                    <h3 className="font-semibold text-[var(--text-primary)] text-sm">
                      All Purchases
                    </h3>
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] max-h-60 overflow-y-auto">
                    {detail.sales.length === 0 ? (
                      <div className="p-4 text-xs text-[var(--text-muted)]">No purchases yet.</div>
                    ) : (
                      detail.sales.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => openInvoice(s.id)}
                          className="w-full px-4 py-3 text-left hover:bg-[var(--bg-glass-hover)] flex items-center justify-between cursor-pointer"
                        >
                          <div>
                            <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                              {s.invoice_no}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {formatDateTime(s.created_at)} • {paymentMethodLabel(s.payment_method)}
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="text-sm font-semibold text-[var(--text-primary)]">
                              {formatCurrency(s.total_amount)}
                            </div>
                            {s.credit_amount > 0 && (
                              <div className="text-[11px] text-[var(--status-warn-text)]">
                                +{formatCurrency(s.credit_amount)} due
                              </div>
                            )}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </GlassCard>

                <GlassCard className="overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-[var(--accent-emerald)]" />
                    <h3 className="font-semibold text-[var(--text-primary)] text-sm">
                      Balance Settlements
                    </h3>
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] max-h-60 overflow-y-auto">
                    {detail.payments.length === 0 ? (
                      <div className="p-4 text-xs text-[var(--text-muted)]">
                        No balance payments recorded yet.
                      </div>
                    ) : (
                      detail.payments.map((p) => (
                        <div key={p.id} className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="text-xs font-semibold text-[var(--accent-emerald)]">
                              {p.payment_method} {p.is_full_settlement ? '• Full Settlement' : ''}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {formatDateTime(p.created_at)}
                            </div>
                            {p.note && (
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                {p.note}
                              </div>
                            )}
                          </div>
                          <div className="font-bold text-[var(--status-success-text)] text-sm tabular-nums">
                            +{formatCurrency(p.amount)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </GlassCard>
              </div>

              {/* Banana Weight Supplies & bana_credit Conversions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <GlassCard className="overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center gap-2">
                    <Scale className="w-4 h-4 text-[var(--accent-emerald)]" />
                    <h3 className="font-semibold text-[var(--text-primary)] text-sm">
                      Banana Weight Supplies
                    </h3>
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] max-h-56 overflow-y-auto">
                    {!detail.bananaIntakes || detail.bananaIntakes.length === 0 ? (
                      <div className="p-4 text-xs text-[var(--text-muted)]">
                        No banana weight deliveries yet.
                      </div>
                    ) : (
                      detail.bananaIntakes.map((b) => (
                        <div key={b.id} className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                              {b.receipt_no} • {b.variety}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {b.net_weight_kg} kg @ {formatCurrency(b.rate_per_kg)}/kg •{' '}
                              {formatDateTime(b.created_at)}
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="text-sm font-bold text-[var(--text-primary)]">
                              {formatCurrency(b.total_amount)}
                            </div>
                            {b.credited_amount > 0 && (
                              <div className="text-[10px] text-[var(--status-success-text)] font-semibold">
                                +{formatCurrency(b.credited_amount)} bana_credit
                              </div>
                            )}
                            {b.offset_to_debt > 0 && (
                              <div className="text-[10px] text-[var(--status-info-text)] font-semibold">
                                -{formatCurrency(b.offset_to_debt)} debt
                              </div>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </GlassCard>

                <GlassCard className="overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center gap-2">
                    <ArrowRightLeft className="w-4 h-4 text-[var(--status-info-text)]" />
                    <h3 className="font-semibold text-[var(--text-primary)] text-sm">
                      bana_credit Conversions &amp; Payouts
                    </h3>
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] max-h-56 overflow-y-auto">
                    {!detail.bananaSettlements || detail.bananaSettlements.length === 0 ? (
                      <div className="p-4 text-xs text-[var(--text-muted)]">
                        No bana_credit conversions or payouts yet.
                      </div>
                    ) : (
                      detail.bananaSettlements.map((bs) => (
                        <div key={bs.id} className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="text-xs font-semibold text-[var(--status-info-text)]">
                              {bs.settlement_type === 'DEBT_OFFSET'
                                ? 'Converted to Item Debt'
                                : bs.settlement_type === 'GPAY_PAYOUT'
                                  ? 'GPay Payout'
                                  : 'Cash Payout'}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {formatDateTime(bs.created_at)}
                            </div>
                            {bs.note && (
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                {bs.note}
                              </div>
                            )}
                          </div>
                          <div className="font-bold text-[var(--status-info-text)] text-sm tabular-nums">
                            {formatCurrency(bs.amount)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </GlassCard>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add/Edit Customer Modal */}
      {showCustModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-panel-elevated rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-[var(--text-primary)]">
              {editingCustomer ? 'Edit Farmer / Customer' : 'Create New Farmer / Customer'}
            </h3>
            {custModalError && (
              <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-3 py-2 rounded-xl text-sm">
                {custModalError}
              </div>
            )}
            {custMatches.length > 0 && (
              <div className="bg-[var(--status-warn-bg)] border border-[var(--status-warn-border)] rounded-xl p-3 space-y-1.5">
                <div className="text-xs font-semibold text-[var(--status-warn-text)]">
                  Existing customer found in database:
                </div>
                {custMatches.slice(0, 3).map((m) => (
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
                        setSelectedId(m.id);
                        setShowCustModal(false);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent-forest)] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      Open Profile
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={handleSaveCustomer} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={custForm.name}
                  onChange={(e) => setCustForm({ ...custForm, name: e.target.value })}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm"
                  placeholder="Full name"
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
                  value={custForm.phone}
                  onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm font-mono"
                  placeholder="10-digit mobile number"
                />
                {custForm.phone.trim() && (
                  <div
                    className={`mt-1 flex items-center gap-1 text-xs font-medium ${
                      custPhoneCheck.valid
                        ? 'text-[var(--status-success-text)]'
                        : 'text-[var(--status-danger-text)]'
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
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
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
                    value={custForm.farmer_id}
                    onChange={(e) =>
                      setCustForm({ ...custForm, farmer_id: e.target.value.toUpperCase() })
                    }
                    className="glass-input w-full px-3 py-2 rounded-xl text-sm uppercase font-mono"
                    placeholder="e.g. FM-1024"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Address
                </label>
                <textarea
                  rows={2}
                  value={custForm.address}
                  onChange={(e) => setCustForm({ ...custForm, address: e.target.value })}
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
                  value={custForm.notes}
                  onChange={(e) => setCustForm({ ...custForm, notes: e.target.value })}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm"
                  placeholder="Crop details or payment preference"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustModal(false)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 text-white text-sm font-semibold cursor-pointer"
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
