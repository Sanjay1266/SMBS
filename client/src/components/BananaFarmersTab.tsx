import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Banknote,
  CheckCircle2,
  Edit3,
  Printer,
  Receipt,
  Scale,
  Smartphone,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  apiFetch,
  formatAadhaar,
  formatCurrency,
  formatDateTime,
  validatePhoneNumber,
} from '../api';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type {
  BananaFarmerBillsResponse,
  BananaFarmersDirectoryResponse,
  BananaIntake,
  Customer,
  CustomerMatch,
} from '../types';
import { EmptyState, GlassCard, StatusBadge } from './ui/GlassPrimitives';

interface BananaFarmersTabProps {
  realtimeEvent: RealtimeChangeEvent | null;
  onSelectReceipt: (intake: BananaIntake) => void;
  onEditBill: (intake: BananaIntake) => void;
  onFarmerAddedOrUpdated: () => void;
  onConvertCreditToDebt: (farmer: Customer, amount?: number) => Promise<void>;
  onPayoutCredit: (
    farmer: Customer,
    method: 'CASH' | 'GPAY',
    options?: { amount?: number; note?: string }
  ) => Promise<boolean>;
  busyAction: boolean;
}

export function BananaFarmersTab({
  realtimeEvent,
  onSelectReceipt,
  onEditBill,
  onFarmerAddedOrUpdated,
  onConvertCreditToDebt,
  onPayoutCredit,
  busyAction,
}: BananaFarmersTabProps) {
  const [directory, setDirectory] = useState<BananaFarmersDirectoryResponse | null>(null);
  const [search, setSearch] = useState('');
  const [selectedFarmerId, setSelectedFarmerId] = useState<number | null>(null);
  const [farmerDetail, setFarmerDetail] = useState<BananaFarmerBillsResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState('');

  // Inline Add Farmer / User Form
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [aadhaar, setAadhaar] = useState('');
  const [farmerIdCode, setFarmerIdCode] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [matches, setMatches] = useState<CustomerMatch[]>([]);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [savingFarmer, setSavingFarmer] = useState(false);

  const [showPartialConvert, setShowPartialConvert] = useState(false);
  const [partialConvertAmt, setPartialConvertAmt] = useState('');
  const [showPartialPayout, setShowPartialPayout] = useState(false);
  const [partialPayoutAmt, setPartialPayoutAmt] = useState('');
  const [payoutNote, setPayoutNote] = useState('');

  const phoneCheck = useMemo(() => validatePhoneNumber(phone), [phone]);

  const loadDirectory = useCallback(
    async (searchOverride?: string) => {
      setLoadingList(true);
      try {
        const q = (searchOverride !== undefined ? searchOverride : search).trim();
        const params = new URLSearchParams();
        if (q) params.set('search', q);
        const res = await apiFetch<BananaFarmersDirectoryResponse>(
          `/api/banana/farmers?${params.toString()}`
        );
        setDirectory(res);
        setSelectedFarmerId((prev) => {
          if (prev && res.farmers.some((f) => f.id === prev)) return prev;
          return res.farmers[0]?.id ?? null;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load farmers directory');
      } finally {
        setLoadingList(false);
      }
    },
    [search]
  );

  const loadFarmerBills = useCallback(async (id: number) => {
    setLoadingDetail(true);
    try {
      const res = await apiFetch<BananaFarmerBillsResponse>(`/api/banana/farmers/${id}/bills`);
      setFarmerDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load farmer banana bills');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    if (selectedFarmerId) {
      loadFarmerBills(selectedFarmerId);
    } else {
      setFarmerDetail(null);
    }
  }, [selectedFarmerId, loadFarmerBills]);

  useRealtimeRefresh(
    realtimeEvent,
    ['customers', 'banana_intakes', 'banana_settlements', 'sales'],
    () => {
      loadDirectory();
      if (selectedFarmerId) loadFarmerBills(selectedFarmerId);
    }
  );

  useEffect(() => {
    if (!showAddForm) {
      setMatches([]);
      return;
    }
    const phoneDigits = phone.replace(/\D/g, '');
    const aadhaarDigits = aadhaar.replace(/\D/g, '');
    const fId = farmerIdCode.trim();
    const trimmedName = name.trim();
    if (
      phoneDigits.length < 3 &&
      aadhaarDigits.length < 4 &&
      fId.length < 2 &&
      trimmedName.length < 2
    ) {
      setMatches([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (phoneDigits.length >= 3) params.set('phone', phoneDigits);
        if (aadhaarDigits.length >= 4) params.set('aadhaar', aadhaarDigits);
        if (fId.length >= 2) params.set('farmer_id', fId);
        if (trimmedName.length >= 2) params.set('name', trimmedName);
        const res = await apiFetch<{ matches: CustomerMatch[] }>(
          `/api/customers/match?${params.toString()}`
        );
        setMatches(res.matches);
      } catch {
        setMatches([]);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [showAddForm, phone, aadhaar, farmerIdCode, name]);

  async function handleAddFarmerSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setFormSuccess('');
    if (!phoneCheck.valid) {
      setFormError(phoneCheck.error);
      return;
    }
    const aadhaarDigits = aadhaar.replace(/\D/g, '');
    if (aadhaarDigits && aadhaarDigits.length !== 12) {
      setFormError('Aadhaar card number must be exactly 12 digits.');
      return;
    }

    setSavingFarmer(true);
    try {
      const res = await apiFetch<{ customer: Customer }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name,
          phone: phoneCheck.normalized,
          aadhaar_number: aadhaarDigits || null,
          farmer_id: farmerIdCode.trim() || null,
          address,
          notes,
        }),
      });
      setName('');
      setPhone('');
      setAadhaar('');
      setFarmerIdCode('');
      setAddress('');
      setNotes('');
      setShowAddForm(false);
      setFormSuccess(`Added farmer ${res.customer.name} to the shared database.`);
      setSelectedFarmerId(res.customer.id);
      await loadDirectory('');
      onFarmerAddedOrUpdated();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create farmer');
    } finally {
      setSavingFarmer(false);
    }
  }

  const totals = directory?.totals;

  return (
    <div className="space-y-5">
      {/* Totals Summary Bar + Add New Farmer Button */}
      <GlassCard className="p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 tabular-nums">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[var(--accent-emerald)]" />
            <div>
              <div className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                Total Farmers
              </div>
              <div className="text-lg font-bold text-[var(--text-primary)]">
                {totals?.total_farmers ?? 0}{' '}
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  ({totals?.farmers_with_bills ?? 0} with banana bills)
                </span>
              </div>
            </div>
          </div>
          <div className="h-8 w-px bg-[var(--border-subtle)] hidden sm:block" />
          <div>
            <div className="text-xs font-semibold uppercase text-[var(--text-muted)]">
              Total Banana Bills
            </div>
            <div className="text-lg font-bold text-[var(--text-primary)]">
              {totals?.total_banana_bills ?? 0}{' '}
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                ({totals?.total_banana_kg ?? 0} kg)
              </span>
            </div>
          </div>
          <div className="h-8 w-px bg-[var(--border-subtle)] hidden sm:block" />
          <div>
            <div className="text-xs font-semibold uppercase text-[var(--accent-emerald)]">
              Total bana_credit
            </div>
            <div className="text-lg font-bold text-[var(--accent-emerald)]">
              {formatCurrency(totals?.total_bana_credit ?? 0)}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormError('');
            setShowAddForm((v) => !v);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 text-white text-sm font-semibold cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          {showAddForm ? 'Close Add Farmer Form' : 'Add New Farmer / User'}
        </button>
      </GlassCard>

      {error && (
        <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}
      {formSuccess && (
        <div className="bg-[var(--status-success-bg)] border border-[var(--status-success-border)] text-[var(--status-success-text)] px-4 py-3 rounded-xl text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{formSuccess}</span>
        </div>
      )}

      {/* Inline Add New Farmer Form */}
      {showAddForm && (
        <GlassCard className="p-5 border border-[var(--border-accent)]">
          <form onSubmit={handleAddFarmerSubmit} className="space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
              <h3 className="font-bold text-[var(--text-primary)] text-sm">
                Register New Farmer / User (Saved in Shared Database)
              </h3>
            </div>

            {formError && (
              <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-3 py-2 rounded-xl text-sm">
                {formError}
              </div>
            )}

            {matches.length > 0 && (
              <div className="bg-[var(--status-warn-bg)] border border-[var(--status-warn-border)] rounded-xl p-3 space-y-1.5">
                <div className="text-xs font-semibold text-[var(--status-warn-text)]">
                  Matching farmer already in database — click to view their existing bills instead:
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {matches.slice(0, 4).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 bg-[var(--bg-charcoal)] rounded-lg px-2.5 py-1.5 border border-[var(--border-subtle)] text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)] truncate">
                          {m.name} ({m.match_reason})
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate font-mono">
                          {m.phone}
                          {m.farmer_id ? ` • ID: ${m.farmer_id}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFarmerId(m.id);
                          setShowAddForm(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent-forest)] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Open Farmer
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm"
                  placeholder="Farmer full name"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={14}
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm font-mono"
                  placeholder="10-digit mobile number"
                />
                {phone.trim() && (
                  <div
                    className={`mt-1 flex items-center gap-1 text-[11px] font-medium ${
                      phoneCheck.valid
                        ? 'text-[var(--status-success-text)]'
                        : 'text-[var(--status-danger-text)]'
                    }`}
                  >
                    {phoneCheck.valid ? (
                      <>
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>Verified ({phoneCheck.normalized})</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span>{phoneCheck.error}</span>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Farmer ID
                </label>
                <input
                  type="text"
                  value={farmerIdCode}
                  onChange={(e) => setFarmerIdCode(e.target.value.toUpperCase())}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm uppercase font-mono"
                  placeholder="e.g. FM-1024"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Aadhaar Card Number
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={14}
                  value={aadhaar}
                  onChange={(e) => setAadhaar(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm font-mono"
                  placeholder="12-digit Aadhaar"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Village / Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm"
                  placeholder="Village, street, landmark"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="glass-input w-full px-3 py-2 rounded-xl text-sm"
                  placeholder="Banana farm / variety note"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingFarmer}
                className="px-4 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingFarmer ? 'Saving Farmer...' : 'Save Farmer to Database'}
              </button>
            </div>
          </form>
        </GlassCard>
      )}

      {/* Split Directory: All Farmers Left + Selected Farmer's Banana Bills & Conversions Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <GlassCard className="lg:col-span-5 overflow-hidden">
          <div className="p-4 border-b border-[var(--border-subtle)] space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search farmer name, phone, Farmer ID, Aadhaar..."
                className="glass-input flex-1 px-3 py-2 rounded-xl text-xs"
              />
              <button
                type="button"
                onClick={() => loadDirectory()}
                className="px-3.5 py-2 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                Find
              </button>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] max-h-[68vh] overflow-y-auto">
            {loadingList ? (
              <div className="p-6 text-sm text-[var(--text-muted)] text-center">
                Loading farmers...
              </div>
            ) : !directory || directory.farmers.length === 0 ? (
              <EmptyState
                icon={<Users className="w-5 h-5" />}
                title="No farmers found"
                description="Add a new farmer or broaden your search query."
              />
            ) : (
              directory.farmers.map((f) => {
                const isSelected = f.id === selectedFarmerId;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setShowPartialConvert(false);
                      setShowPartialPayout(false);
                      setPartialPayoutAmt('');
                      setPayoutNote('');
                      setSelectedFarmerId(f.id);
                    }}
                    className={`w-full p-4 text-left transition cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--accent-soft)] border-l-4 border-l-[var(--accent-emerald)]'
                        : 'hover:bg-[var(--bg-glass-hover)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)] text-sm truncate">
                          {f.name}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] mt-0.5 font-mono">
                          {f.phone}
                          {f.farmer_id ? ` • ${f.farmer_id}` : ''}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                          <span className="px-2 py-0.5 rounded-full bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)] tabular-nums">
                            {f.banana_bill_count} banana bills ({f.banana_total_kg} kg)
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-1 tabular-nums">
                        {f.bana_credit > 0 && (
                          <div className="px-2 py-0.5 rounded-full bg-[var(--status-success-bg)] border border-[var(--status-success-border)] text-[var(--status-success-text)] text-[11px] font-bold">
                            Cr: {formatCurrency(f.bana_credit)}
                          </div>
                        )}
                        {f.balance_due > 0 && (
                          <div className="px-2 py-0.5 rounded-full bg-[var(--status-warn-bg)] border border-[var(--status-warn-border)] text-[var(--status-warn-text)] text-[11px] font-bold">
                            Debt: {formatCurrency(f.balance_due)}
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </GlassCard>

        <div className="lg:col-span-7 space-y-4">
          {!selectedFarmerId || !farmerDetail ? (
            <GlassCard className="p-10 text-center text-sm text-[var(--text-muted)]">
              {loadingDetail
                ? 'Loading farmer banana ledger & bills...'
                : 'Select a farmer on the left to inspect all banana bills and convert bana_credit to debt.'}
            </GlassCard>
          ) : (
            <>
              {/* Selected Farmer Profile & Dual Ledger */}
              <GlassCard className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-[var(--text-primary)]">
                      {farmerDetail.farmer.name}
                    </h2>
                    <div className="text-xs text-[var(--text-secondary)] mt-1 space-x-3 font-mono">
                      <span>Ph: {farmerDetail.farmer.phone}</span>
                      {farmerDetail.farmer.farmer_id && (
                        <span>Farmer ID: {farmerDetail.farmer.farmer_id}</span>
                      )}
                      {farmerDetail.farmer.aadhaar_number && (
                        <span>Aadhaar: {formatAadhaar(farmerDetail.farmer.aadhaar_number)}</span>
                      )}
                    </div>
                    {farmerDetail.farmer.address && (
                      <div className="text-xs text-[var(--text-muted)] mt-1">
                        {farmerDetail.farmer.address}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 text-right tabular-nums">
                    <div className="px-3.5 py-2 rounded-xl bg-[var(--status-success-bg)] border border-[var(--status-success-border)]">
                      <div className="text-[10px] uppercase font-bold text-[var(--status-success-text)]">
                        bana_credit Payable
                      </div>
                      <div className="text-lg font-bold text-[var(--accent-emerald)]">
                        {formatCurrency(farmerDetail.farmer.bana_credit)}
                      </div>
                    </div>
                    <div
                      className={`px-3.5 py-2 rounded-xl border ${
                        farmerDetail.farmer.balance_due > 0
                          ? 'bg-[var(--status-warn-bg)] border-[var(--status-warn-border)]'
                          : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <div className="text-[10px] uppercase font-bold text-[var(--text-secondary)]">
                        Item Debt Due
                      </div>
                      <div
                        className={`text-lg font-bold ${
                          farmerDetail.farmer.balance_due > 0
                            ? 'text-[var(--status-warn-text)]'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {formatCurrency(farmerDetail.farmer.balance_due)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quick Conversion / Payout Controls */}
                {farmerDetail.farmer.bana_credit > 0 && (
                  <div className="bg-[var(--status-success-bg)] border border-[var(--status-success-border)] rounded-xl p-4 space-y-3">
                    {farmerDetail.farmer.balance_due > 0 && (
                      <div className="space-y-2 pb-3 border-b border-[var(--status-success-border)]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={async () => {
                                await onConvertCreditToDebt(farmerDetail.farmer);
                                await Promise.all([
                                  loadDirectory(),
                                  loadFarmerBills(farmerDetail.farmer.id),
                                ]);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-700 hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              Convert{' '}
                              {formatCurrency(
                                Math.min(
                                  farmerDetail.farmer.bana_credit,
                                  farmerDetail.farmer.balance_due
                                )
                              )}{' '}
                              bana_credit → Item Debt
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPartialConvertAmt(
                                  String(
                                    Math.min(
                                      farmerDetail.farmer.bana_credit,
                                      farmerDetail.farmer.balance_due
                                    )
                                  )
                                );
                                setShowPartialConvert((v) => !v);
                              }}
                              className="text-xs font-medium text-[var(--status-info-text)] underline cursor-pointer"
                            >
                              {showPartialConvert ? 'Cancel partial' : 'Custom amount?'}
                            </button>
                          </div>
                        </div>

                        {showPartialConvert && (
                          <div className="flex items-center gap-2 bg-[var(--status-info-bg)] p-2 rounded-xl border border-[var(--status-info-border)]">
                            <input
                              type="number"
                              min="1"
                              max={Math.min(
                                farmerDetail.farmer.bana_credit,
                                farmerDetail.farmer.balance_due
                              )}
                              step="any"
                              value={partialConvertAmt}
                              onChange={(e) => setPartialConvertAmt(e.target.value)}
                              className="glass-input flex-1 px-2.5 py-1.5 rounded-lg text-xs tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={async () => {
                                await onConvertCreditToDebt(
                                  farmerDetail.farmer,
                                  Number(partialConvertAmt || 0)
                                );
                                setShowPartialConvert(false);
                                await Promise.all([
                                  loadDirectory(),
                                  loadFarmerBills(farmerDetail.farmer.id),
                                ]);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-cyan-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Apply Conversion
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Full or Partial Cash / GPay Payout for this Farmer */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          Settle Cash / GPay Payout from <code className="font-mono">bana_credit</code>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!showPartialPayout) {
                              setPartialPayoutAmt(String(farmerDetail.farmer.bana_credit));
                            }
                            setShowPartialPayout((v) => !v);
                          }}
                          className="text-xs font-medium text-[var(--accent-emerald)] underline cursor-pointer"
                        >
                          {showPartialPayout ? 'Switch to Full Payout' : 'Settle Partial Amount?'}
                        </button>
                      </div>

                      <input
                        type="text"
                        value={payoutNote}
                        onChange={(e) => setPayoutNote(e.target.value)}
                        placeholder="Optional payout note (e.g. partial advance / GPay ref #)"
                        className="glass-input w-full px-3 py-1.5 rounded-xl text-xs"
                      />

                      {!showPartialPayout ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={async () => {
                              const ok = await onPayoutCredit(farmerDetail.farmer, 'CASH', {
                                note: payoutNote,
                              });
                              if (ok) {
                                setPayoutNote('');
                                await Promise.all([
                                  loadDirectory(),
                                  loadFarmerBills(farmerDetail.farmer.id),
                                ]);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            Pay Full {formatCurrency(farmerDetail.farmer.bana_credit)} (Cash)
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={async () => {
                              const ok = await onPayoutCredit(farmerDetail.farmer, 'GPAY', {
                                note: payoutNote,
                              });
                              if (ok) {
                                setPayoutNote('');
                                await Promise.all([
                                  loadDirectory(),
                                  loadFarmerBills(farmerDetail.farmer.id),
                                ]);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-700 hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            Pay Full {formatCurrency(farmerDetail.farmer.bana_credit)} (GPay)
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="number"
                              min="1"
                              max={farmerDetail.farmer.bana_credit}
                              step="any"
                              value={partialPayoutAmt}
                              onChange={(e) => setPartialPayoutAmt(e.target.value)}
                              placeholder={`Partial amount (max ₹${farmerDetail.farmer.bana_credit})`}
                              className="glass-input flex-1 min-w-[150px] px-3 py-2 rounded-xl text-sm font-semibold tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={
                                busyAction ||
                                !Number.isFinite(Number(partialPayoutAmt)) ||
                                Number(partialPayoutAmt) <= 0 ||
                                Number(partialPayoutAmt) > farmerDetail.farmer.bana_credit + 0.01
                              }
                              onClick={async () => {
                                const ok = await onPayoutCredit(farmerDetail.farmer, 'CASH', {
                                  amount: Number(partialPayoutAmt),
                                  note: payoutNote,
                                });
                                if (ok) {
                                  setShowPartialPayout(false);
                                  setPartialPayoutAmt('');
                                  setPayoutNote('');
                                  await Promise.all([
                                    loadDirectory(),
                                    loadFarmerBills(farmerDetail.farmer.id),
                                  ]);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              Pay Cash
                            </button>
                            <button
                              type="button"
                              disabled={
                                busyAction ||
                                !Number.isFinite(Number(partialPayoutAmt)) ||
                                Number(partialPayoutAmt) <= 0 ||
                                Number(partialPayoutAmt) > farmerDetail.farmer.bana_credit + 0.01
                              }
                              onClick={async () => {
                                const ok = await onPayoutCredit(farmerDetail.farmer, 'GPAY', {
                                  amount: Number(partialPayoutAmt),
                                  note: payoutNote,
                                });
                                if (ok) {
                                  setShowPartialPayout(false);
                                  setPartialPayoutAmt('');
                                  setPayoutNote('');
                                  await Promise.all([
                                    loadDirectory(),
                                    loadFarmerBills(farmerDetail.farmer.id),
                                  ]);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-700 hover:brightness-110 disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Smartphone className="w-3.5 h-3.5" />
                              Pay GPay
                            </button>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                            {Number(partialPayoutAmt) > 0 &&
                            Number(partialPayoutAmt) <= farmerDetail.farmer.bana_credit + 0.01 ? (
                              <>
                                Remaining <code className="font-mono">bana_credit</code> after payout:{' '}
                                <strong className="text-[var(--accent-emerald)]">
                                  {formatCurrency(
                                    Math.max(
                                      0,
                                      Math.round(
                                        (farmerDetail.farmer.bana_credit - Number(partialPayoutAmt)) *
                                          100
                                      ) / 100
                                    )
                                  )}
                                </strong>
                              </>
                            ) : (
                              <span className="text-[var(--status-warn-text)]">
                                Enter an amount from ₹1 up to{' '}
                                {formatCurrency(farmerDetail.farmer.bana_credit)}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </GlassCard>

              {/* Separate Banana Bills added for this Farmer */}
              <GlassCard className="overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-[var(--accent-emerald)]" />
                    <h3 className="font-semibold text-[var(--text-primary)] text-sm">
                      Separate Banana Bills for {farmerDetail.farmer.name} (
                      {farmerDetail.bills.length})
                    </h3>
                  </div>
                  <div className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1 tabular-nums">
                    <Scale className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
                    {farmerDetail.bills.reduce((sum, b) => sum + b.net_weight_kg, 0)} kg total
                  </div>
                </div>

                <div className="divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
                  {farmerDetail.bills.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                      No banana weight bills added for this farmer yet.
                    </div>
                  ) : (
                    farmerDetail.bills.map((b) => (
                      <div
                        key={b.id}
                        className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--bg-glass-hover)]"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[var(--text-primary)]">
                              {b.receipt_no}
                            </span>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium font-mono">
                              Bill Date: {b.bill_date}
                            </span>
                            <StatusBadge tone="success" label={b.variety} />
                          </div>
                          <div className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
                            {b.net_weight_kg} kg @ {formatCurrency(b.rate_per_kg)}/kg
                            {b.bunches > 0 ? ` • ${b.bunches} bunches` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 tabular-nums">
                          <div className="text-right">
                            <div className="font-bold text-sm text-[var(--text-primary)]">
                              {formatCurrency(b.total_amount)}
                            </div>
                            <div className="text-[11px] space-x-1.5">
                              {b.credited_amount > 0 && (
                                <span className="text-[var(--accent-emerald)] font-semibold">
                                  +Cr: {formatCurrency(b.credited_amount)}
                                </span>
                              )}
                              {b.offset_to_debt > 0 && (
                                <span className="text-[var(--status-info-text)] font-semibold">
                                  Debt: -{formatCurrency(b.offset_to_debt)}
                                </span>
                              )}
                              {b.paid_now > 0 && (
                                <span className="text-[var(--text-secondary)]">
                                  Paid: {formatCurrency(b.paid_now)}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onEditBill(b)}
                              className="p-2 rounded-lg bg-[var(--status-warn-bg)] border border-[var(--status-warn-border)] text-[var(--status-warn-text)] hover:brightness-110 cursor-pointer"
                              title="Edit Bill"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectReceipt(b)}
                              className="p-2 rounded-lg bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-emerald)] cursor-pointer"
                              title="View / Print / Download Receipt PDF"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </GlassCard>

              {/* Conversions & Payouts for this farmer */}
              {farmerDetail.settlements.length > 0 && (
                <GlassCard className="overflow-hidden">
                  <div className="px-5 py-3 border-b border-[var(--border-subtle)] font-semibold text-[var(--text-primary)] text-xs uppercase tracking-wide">
                    Conversions &amp; Payouts ({farmerDetail.settlements.length})
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] max-h-52 overflow-y-auto">
                    {farmerDetail.settlements.map((s) => (
                      <div key={s.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-[var(--status-info-text)]">
                            {s.settlement_type === 'DEBT_OFFSET'
                              ? 'Converted bana_credit → Item Debt'
                              : s.settlement_type === 'GPAY_PAYOUT'
                                ? 'GPay Payout'
                                : 'Cash Payout'}
                          </span>
                          <span className="text-[var(--text-muted)] ml-2">
                            {formatDateTime(s.created_at)}
                          </span>
                          {s.note && (
                            <div className="text-[11px] text-[var(--text-secondary)]">{s.note}</div>
                          )}
                        </div>
                        <div className="font-bold text-[var(--text-primary)] tabular-nums">
                          {formatCurrency(s.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
