import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarDays,
  Edit3,
  FileDown,
  FileText,
  Printer,
  Scale,
  Search,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, formatAadhaar, formatCurrency, formatDateTime } from '../api';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type { BananaIntake, ShopSettings } from '../types';
import { exportBananaReceiptPdf } from '../utils/reportPdf';
import { EmptyState, GlassCard } from './ui/GlassPrimitives';

interface BananaBillsSearchTabProps {
  settings: ShopSettings | null;
  realtimeEvent: RealtimeChangeEvent | null;
  onEditBill: (intake: BananaIntake) => void;
}

const MODE_LABELS: Record<string, string> = {
  BANA_CREDIT: '100% bana_credit',
  DEBT_OFFSET: 'Offset Agro Item Debt First',
  CASH: 'Paid Full Cash',
  GPAY: 'Paid Full GPay',
  PARTIAL_CASH: 'Partial Cash + Credit',
  PARTIAL_GPAY: 'Partial GPay + Credit',
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function BananaBillsSearchTab({
  settings,
  realtimeEvent,
  onEditBill,
}: BananaBillsSearchTabProps) {
  const [query, setQuery] = useState('');
  const [billDate, setBillDate] = useState('');
  const [bills, setBills] = useState<BananaIntake[]>([]);
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadBills = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: '150' });
      if (query.trim()) params.set('search', query.trim());
      if (billDate) params.set('bill_date', billDate);
      const res = await apiFetch<{ intakes: BananaIntake[] }>(
        `/api/banana/intakes?${params.toString()}`
      );
      setBills(res.intakes);
      setSelectedBillId((prev) => {
        if (prev && res.intakes.some((b) => b.id === prev)) return prev;
        return res.intakes[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to search banana bills');
    } finally {
      setLoading(false);
    }
  }, [query, billDate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadBills();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadBills]);

  useRealtimeRefresh(realtimeEvent, ['banana_intakes', 'banana_settlements', 'customers'], loadBills);

  const selectedBill = useMemo(
    () => bills.find((b) => b.id === selectedBillId) || null,
    [bills, selectedBillId]
  );

  const totals = useMemo(
    () =>
      bills.reduce(
        (acc, b) => ({
          count: acc.count + 1,
          netKg: Math.round((acc.netKg + b.net_weight_kg) * 100) / 100,
          value: Math.round((acc.value + b.total_amount) * 100) / 100,
          credited: Math.round((acc.credited + b.credited_amount) * 100) / 100,
        }),
        { count: 0, netKg: 0, value: 0, credited: 0 }
      ),
    [bills]
  );

  return (
    <div className="space-y-4">
      {/* Search Bar */}
      <GlassCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by Bill ID (e.g. BAN-...), Farmer Name, Phone, Farmer ID, or Variety..."
              className="glass-input w-full pl-9 pr-8 py-2.5 rounded-xl text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1">
              <CalendarDays className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
              Bill Date
            </label>
            <input
              type="date"
              value={billDate}
              onChange={(e) => setBillDate(e.target.value)}
              className="glass-input px-3 py-2 rounded-xl text-sm"
            />
            <button
              type="button"
              onClick={() => setBillDate(todayIso())}
              className="px-3 py-2 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Today
            </button>
            {(query || billDate) && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setBillDate('');
                }}
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Summary Strip for Search Matches */}
        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[var(--border-subtle)] text-xs tabular-nums">
          <span className="font-semibold text-[var(--text-secondary)]">
            Matching Bills: <strong className="text-[var(--text-primary)]">{totals.count}</strong>
          </span>
          <span className="font-semibold text-[var(--text-secondary)]">
            Total Weight: <strong className="text-[var(--accent-emerald)]">{totals.netKg} kg</strong>
          </span>
          <span className="font-semibold text-[var(--text-secondary)]">
            Total Value:{' '}
            <strong className="text-[var(--text-primary)]">{formatCurrency(totals.value)}</strong>
          </span>
          <span className="font-semibold text-[var(--text-secondary)]">
            Credited to bana_credit:{' '}
            <strong className="text-[var(--accent-emerald)]">
              {formatCurrency(totals.credited)}
            </strong>
          </span>
        </div>
      </GlassCard>

      {error && (
        <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      {/* Split Panel: Matching Bills List + Full Bill Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Matching Bills List */}
        <GlassCard className="lg:col-span-5 overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              Matching Banana Bills ({bills.length})
            </span>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] max-h-[68vh] overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center text-sm text-[var(--text-muted)]">
                Searching bills...
              </div>
            ) : bills.length === 0 ? (
              <EmptyState
                icon={<Search className="w-5 h-5" />}
                title="No banana bills found"
                description="No banana bills match that Bill ID, farmer name, or date."
              />
            ) : (
              bills.map((bill) => {
                const isSelected = bill.id === selectedBillId;
                return (
                  <button
                    key={bill.id}
                    type="button"
                    onClick={() => setSelectedBillId(bill.id)}
                    className={`w-full p-4 text-left transition cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--accent-soft)] border-l-4 border-l-[var(--accent-emerald)]'
                        : 'hover:bg-[var(--bg-glass-hover)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[var(--text-primary)]">
                            {bill.receipt_no}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-semibold font-mono">
                            {bill.bill_date}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[var(--text-primary)] mt-1 truncate">
                          {bill.customer_name} • {bill.customer_phone}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                          {bill.variety} • <strong>{bill.net_weight_kg} kg</strong> @{' '}
                          {formatCurrency(bill.rate_per_kg)}/kg
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="font-bold text-sm text-[var(--text-primary)]">
                          {formatCurrency(bill.total_amount)}
                        </div>
                        {bill.credited_amount > 0 && (
                          <div className="text-[10px] font-semibold text-[var(--accent-emerald)]">
                            +{formatCurrency(bill.credited_amount)} bana_credit
                          </div>
                        )}
                        {bill.offset_to_debt > 0 && (
                          <div className="text-[10px] font-semibold text-[var(--status-info-text)]">
                            Debt -{formatCurrency(bill.offset_to_debt)}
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

        {/* Right: Full Bill Details Inspector (White-Paper Receipt Preview for Accurate Print) */}
        <div className="lg:col-span-7">
          {!selectedBill ? (
            <GlassCard className="p-10 text-center text-sm text-[var(--text-muted)]">
              Select any bill from the list to view full weights, kg breakdown, rates, farmer ledger details, and PDF print actions.
            </GlassCard>
          ) : (
            <div
              id="printable-invoice"
              className="bg-white text-stone-900 rounded-2xl border border-stone-200 overflow-hidden shadow-xl"
            >
              {/* Emerald Header */}
              <div className="bg-emerald-800 text-white px-6 py-5 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-emerald-200 font-bold">
                    Banana Weight Bill Details
                  </div>
                  <h2 className="text-xl font-bold font-mono mt-0.5">
                    {selectedBill.receipt_no}
                  </h2>
                  <div className="text-xs text-emerald-100 mt-1 flex flex-wrap gap-3">
                    <span>Bill Date: {selectedBill.bill_date}</span>
                    <span>Variety: {selectedBill.variety}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onEditBill(selectedBill)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => exportBananaReceiptPdf({ intake: selectedBill, settings })}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white text-emerald-900 hover:bg-emerald-50 text-xs font-bold cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Download PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Bill
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-5">
                {/* Weight & Pricing Breakdown Cards */}
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-stone-500 mb-2 flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5 text-emerald-700" />
                    Weight (kg) &amp; Amount Calculation
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-stone-50 border border-stone-200 rounded-xl p-3">
                      <div className="text-[10px] uppercase font-semibold text-stone-500">
                        Gross Weight
                      </div>
                      <div className="text-base font-bold text-stone-900 mt-0.5">
                        {selectedBill.gross_weight_kg > 0
                          ? `${selectedBill.gross_weight_kg} kg`
                          : 'Direct Net'}
                      </div>
                      <div className="text-[11px] text-stone-500 mt-0.5">
                        Tare: {selectedBill.deduction_kg} kg
                      </div>
                    </div>

                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                      <div className="text-[10px] uppercase font-semibold text-emerald-800">
                        Net Weight (kg)
                      </div>
                      <div className="text-lg font-bold text-emerald-900 mt-0.5">
                        {selectedBill.net_weight_kg} kg
                      </div>
                      <div className="text-[11px] text-emerald-700 mt-0.5">
                        Bunches: {selectedBill.bunches || 0}
                      </div>
                    </div>

                    <div className="bg-stone-50 border border-stone-200 rounded-xl p-3">
                      <div className="text-[10px] uppercase font-semibold text-stone-500">
                        {selectedBill.items && selectedBill.items.length > 1
                          ? 'Avg Rate / kg'
                          : 'Rate per kg'}
                      </div>
                      <div className="text-base font-bold text-stone-900 mt-0.5">
                        {formatCurrency(selectedBill.rate_per_kg)}/kg
                      </div>
                      <div className="text-[11px] text-stone-500 mt-0.5 truncate">
                        {selectedBill.variety}
                      </div>
                    </div>

                    <div className="bg-stone-900 text-white rounded-xl p-3">
                      <div className="text-[10px] uppercase font-semibold text-stone-300">
                        Total Bill Amount
                      </div>
                      <div className="text-lg font-bold mt-0.5">
                        {formatCurrency(selectedBill.total_amount)}
                      </div>
                      <div className="text-[11px] text-stone-300 mt-0.5">
                        {selectedBill.net_weight_kg} kg •{' '}
                        {selectedBill.items?.length || 1}{' '}
                        {selectedBill.items && selectedBill.items.length > 1 ? 'varieties' : 'variety'}
                      </div>
                    </div>
                  </div>

                  {selectedBill.items && selectedBill.items.length > 0 && (
                    <div className="mt-3 border border-stone-200 rounded-xl overflow-hidden">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-stone-100 text-stone-600 uppercase text-[10px]">
                            <th className="py-2 px-3 text-left">Variety</th>
                            <th className="py-2 px-3 text-right">Bunches</th>
                            <th className="py-2 px-3 text-right">Gross kg</th>
                            <th className="py-2 px-3 text-right">Tare kg</th>
                            <th className="py-2 px-3 text-right">Net kg</th>
                            <th className="py-2 px-3 text-right">Rate/kg</th>
                            <th className="py-2 px-3 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {selectedBill.items.map((line, idx) => (
                            <tr key={`${line.id}-${idx}`}>
                              <td className="py-2 px-3 font-semibold text-stone-900">
                                {line.variety}
                              </td>
                              <td className="py-2 px-3 text-right text-stone-600">
                                {line.bunches || '-'}
                              </td>
                              <td className="py-2 px-3 text-right text-stone-600">
                                {line.gross_weight_kg > 0 ? line.gross_weight_kg : '-'}
                              </td>
                              <td className="py-2 px-3 text-right text-stone-600">
                                {line.deduction_kg > 0 ? line.deduction_kg : '-'}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold text-emerald-800">
                                {line.net_weight_kg} kg
                              </td>
                              <td className="py-2 px-3 text-right text-stone-700">
                                {formatCurrency(line.rate_per_kg)}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-stone-900">
                                {formatCurrency(line.line_total)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Settlement & Farmer Two-Column Summary */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-2 border-l-4 border-l-emerald-700">
                    <div className="text-xs font-bold uppercase text-stone-600 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-emerald-700" />
                      Farmer Information
                    </div>
                    <div className="font-bold text-base text-stone-900">
                      {selectedBill.customer_name}
                    </div>
                    <div className="text-xs text-stone-700 space-y-0.5">
                      <div>Phone: {selectedBill.customer_phone}</div>
                      {selectedBill.customer_farmer_id && (
                        <div>Farmer ID: {selectedBill.customer_farmer_id}</div>
                      )}
                      {selectedBill.customer_aadhaar_number && (
                        <div>Aadhaar: {formatAadhaar(selectedBill.customer_aadhaar_number)}</div>
                      )}
                      {selectedBill.customer_address && (
                        <div className="text-stone-500">{selectedBill.customer_address}</div>
                      )}
                    </div>
                    {selectedBill.customer_bana_credit !== undefined && (
                      <div className="pt-2 border-t border-stone-200 flex flex-wrap gap-2 text-[11px] font-semibold">
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                          Current bana_credit: {formatCurrency(selectedBill.customer_bana_credit)}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                          Current Debt: {formatCurrency(selectedBill.customer_balance_due || 0)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-2 border-l-4 border-l-amber-600">
                    <div className="text-xs font-bold uppercase text-stone-600 flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-amber-700" />
                      Payment &amp; Credit Split
                    </div>
                    <div className="text-xs font-semibold text-stone-700">
                      Mode:{' '}
                      <span className="px-2 py-0.5 rounded-full bg-white border border-stone-300 text-stone-800">
                        {MODE_LABELS[selectedBill.payment_method] || selectedBill.payment_method}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs pt-1">
                      <div className="flex justify-between">
                        <span className="text-stone-600 inline-flex items-center gap-1">
                          <Banknote className="w-3.5 h-3.5 text-stone-500" />
                          Paid Now (Cash/GPay)
                        </span>
                        <span className="font-bold text-stone-900">
                          {formatCurrency(selectedBill.paid_now)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-indigo-700">Applied to Item Debt</span>
                        <span className="font-bold text-indigo-800">
                          {formatCurrency(selectedBill.offset_to_debt)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-emerald-800">Credited to bana_credit</span>
                        <span className="font-bold text-emerald-800">
                          {formatCurrency(selectedBill.credited_amount)}
                        </span>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-stone-200 text-[11px] text-stone-500">
                      Recorded: {formatDateTime(selectedBill.created_at)}
                    </div>
                  </div>
                </div>

                {/* Notes / Remarks */}
                <div className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs text-stone-700 flex items-start gap-2">
                  <FileText className="w-4 h-4 text-stone-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-stone-800">Notes / Remarks: </span>
                    <span>{selectedBill.notes || 'No extra notes recorded.'}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
