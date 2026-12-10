import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Banknote,
  CalendarDays,
  FileDown,
  IndianRupee,
  Printer,
  Scale,
  Wallet,
} from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTime } from '../api';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type {
  BananaDailyReportResponse,
  BananaDayDetailResponse,
  BananaIntake,
  ShopSettings,
} from '../types';
import { exportBananaDailyReportPdf } from '../utils/reportPdf';
import { EmptyState, GlassCard, StatMetricCard, StatusBadge } from './ui/GlassPrimitives';
import { InteractiveTrendChart, type TrendBarDatum } from './ui/Charts';

interface BananaReportsTabProps {
  settings: ShopSettings | null;
  realtimeEvent: RealtimeChangeEvent | null;
  onSelectReceipt: (intake: BananaIntake) => void;
}

function toIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function BananaReportsTab({
  settings,
  realtimeEvent,
  onSelectReceipt,
}: BananaReportsTabProps) {
  const now = new Date();
  const defaultTo = toIsoDate(now);
  const defaultFrom = toIsoDate(new Date(now.getTime() - 29 * 86400 * 1000));

  const [fromDate, setFromDate] = useState(defaultFrom);
  const [toDate, setToDate] = useState(defaultTo);
  const [allTime, setAllTime] = useState(false);

  const [report, setReport] = useState<BananaDailyReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [dayDetail, setDayDetail] = useState<BananaDayDetailResponse | null>(null);
  const [loadingDay, setLoadingDay] = useState(false);
  const [singleDayDate, setSingleDayDate] = useState(defaultTo);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (allTime) {
        params.set('all', '1');
      } else {
        params.set('from', fromDate);
        params.set('to', toDate);
      }
      const res = await apiFetch<BananaDailyReportResponse>(
        `/api/banana/reports/daily?${params.toString()}`
      );
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load banana daily reports');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, allTime]);

  const loadDayDetail = useCallback(async (dateStr: string) => {
    setSelectedDay(dateStr);
    setSingleDayDate(dateStr);
    setLoadingDay(true);
    try {
      const res = await apiFetch<BananaDayDetailResponse>(`/api/banana/reports/day/${dateStr}`);
      setDayDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load banana day details');
    } finally {
      setLoadingDay(false);
    }
  }, []);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  useRealtimeRefresh(realtimeEvent, ['banana_intakes', 'banana_settlements', 'customers'], () => {
    loadReport();
    if (selectedDay) loadDayDetail(selectedDay);
  });

  function applyPreset(daysBack: number | 'month' | 'all') {
    const today = new Date();
    const todayStr = toIsoDate(today);
    if (daysBack === 'all') {
      setAllTime(true);
      return;
    }
    setAllTime(false);
    if (daysBack === 'month') {
      const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      setFromDate(toIsoDate(firstOfMonth));
      setToDate(todayStr);
      return;
    }
    const start = new Date(today.getTime() - (daysBack - 1) * 86400 * 1000);
    setFromDate(toIsoDate(start));
    setToDate(todayStr);
  }

  async function handleDownloadCurrentPdf() {
    if (!report) return;
    setDownloadingKey('current');
    try {
      let detailForPdf = dayDetail;
      if (!detailForPdf && report.days.length === 1) {
        try {
          detailForPdf = await apiFetch<BananaDayDetailResponse>(
            `/api/banana/reports/day/${report.days[0].date}`
          );
        } catch {
          detailForPdf = null;
        }
      }
      exportBananaDailyReportPdf({ report, settings, dayDetail: detailForPdf });
    } finally {
      setDownloadingKey(null);
    }
  }

  async function downloadPresetPdf(
    preset: 'day' | 'week' | 'month' | 'overall',
    explicitDate?: string
  ) {
    const key = explicitDate ? `row-${explicitDate}` : preset;
    setDownloadingKey(key);
    setError('');
    try {
      const today = new Date();
      const todayStr = toIsoDate(today);
      const params = new URLSearchParams();
      let reportTitle = 'BANANA PROCUREMENT DAILY REPORT';
      let fileNameTag: string = preset;
      let targetDay: string | null = null;

      if (preset === 'day') {
        const dayStr = explicitDate || singleDayDate || todayStr;
        params.set('from', dayStr);
        params.set('to', dayStr);
        reportTitle = `BANANA 1-DAY REPORT (${dayStr})`;
        fileNameTag = `day-${dayStr}`;
        targetDay = dayStr;
      } else if (preset === 'week') {
        const start = new Date(today.getTime() - 6 * 86400 * 1000);
        const fromStr = toIsoDate(start);
        params.set('from', fromStr);
        params.set('to', todayStr);
        reportTitle = 'BANANA WEEKLY REPORT (7 DAYS)';
        fileNameTag = `week-${fromStr}-to-${todayStr}`;
      } else if (preset === 'month') {
        const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        const fromStr = toIsoDate(firstOfMonth);
        params.set('from', fromStr);
        params.set('to', todayStr);
        reportTitle = 'BANANA MONTHLY REPORT';
        fileNameTag = `month-${fromStr.slice(0, 7)}`;
      } else {
        params.set('all', '1');
        reportTitle = 'BANANA OVERALL REPORT (ALL TIME)';
        fileNameTag = 'overall-all-time';
      }

      const [presetReport, presetDayDetail] = await Promise.all([
        apiFetch<BananaDailyReportResponse>(`/api/banana/reports/daily?${params.toString()}`),
        targetDay
          ? apiFetch<BananaDayDetailResponse>(`/api/banana/reports/day/${targetDay}`).catch(
              () => null
            )
          : Promise.resolve(null),
      ]);

      exportBananaDailyReportPdf({
        report: presetReport,
        settings,
        dayDetail: presetDayDetail,
        reportTitle,
        fileNameTag,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate banana report PDF');
    } finally {
      setDownloadingKey(null);
    }
  }

  const summary = report?.summary;

  const bananaTrendData: TrendBarDatum[] = useMemo(() => {
    if (!report?.days) return [];
    return [...report.days]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-24)
      .map((d) => ({
        label: d.date.slice(5),
        subLabel: `${d.date} (${d.total_net_kg} kg • ${d.bill_count} bills)`,
        primary: d.total_amount,
        secondary: d.credited_amount,
        primaryName: 'Total Value',
        secondaryName: 'Added to bana_credit',
      }));
  }, [report]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
            Banana Procurement Daily Reports
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Track daily banana weight intake, values, <code className="font-mono">bana_credit</code> accruals, debt offsets, and payouts.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadCurrentPdf}
          disabled={!report || downloadingKey !== null}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition-all"
        >
          <FileDown className="w-4 h-4" />
          {downloadingKey === 'current' ? 'Generating PDF...' : 'Download Current View PDF'}
        </button>
      </div>

      {/* Separate PDF Download Bar: Day, Week, Month, Overall */}
      <GlassCard className="p-4 flex flex-wrap items-center justify-between gap-3 border border-[var(--border-accent)] bg-[var(--accent-soft)]">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--accent-emerald)]">
            Quick Banana Report PDF Downloads
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Separate structured PDF exports for 1-Day, Week, Month, or Overall all-time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-[var(--bg-charcoal)] border border-[var(--border-accent)] rounded-xl p-1">
            <input
              type="date"
              value={singleDayDate}
              onChange={(e) => setSingleDayDate(e.target.value)}
              className="glass-input px-2.5 py-1 text-xs rounded-lg border-0"
            />
            <button
              type="button"
              disabled={!singleDayDate || downloadingKey !== null}
              onClick={() => downloadPresetPdf('day')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              {downloadingKey === 'day' ? 'Generating...' : '1-Day PDF'}
            </button>
          </div>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => downloadPresetPdf('week')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-charcoal)] hover:bg-[var(--bg-glass-hover)] text-[var(--accent-emerald)] border border-[var(--border-accent)] text-xs font-semibold cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Week PDF
          </button>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => downloadPresetPdf('month')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-charcoal)] hover:bg-[var(--bg-glass-hover)] text-[var(--accent-emerald)] border border-[var(--border-accent)] text-xs font-semibold cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Month PDF
          </button>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => downloadPresetPdf('overall')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-glass-hover)] hover:brightness-110 text-[var(--text-primary)] border border-[var(--border-strong)] text-xs font-semibold cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Overall PDF
          </button>
        </div>
      </GlassCard>

      {/* Filters */}
      <GlassCard className="p-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => applyPreset(1)}
            className="px-3 py-1.5 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => applyPreset(7)}
            className="px-3 py-1.5 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Last 7 Days
          </button>
          <button
            type="button"
            onClick={() => applyPreset('month')}
            className="px-3 py-1.5 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            This Month
          </button>
          <button
            type="button"
            onClick={() => applyPreset('all')}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
              allTime
                ? 'bg-[var(--accent-soft)] text-[var(--accent-emerald)] border-[var(--border-accent)]'
                : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            All Time
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <label className="text-xs font-medium text-[var(--text-muted)]">From</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setAllTime(false);
              setFromDate(e.target.value);
            }}
            className="glass-input px-2.5 py-1.5 rounded-xl text-xs"
          />
          <label className="text-xs font-medium text-[var(--text-muted)]">To</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setAllTime(false);
              setToDate(e.target.value);
            }}
            className="glass-input px-2.5 py-1.5 rounded-xl text-xs"
          />
        </div>
      </GlassCard>

      {error && (
        <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      {/* Period Summary KPIs */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <StatMetricCard
            label="Period Weight"
            value={`${summary.total_net_kg} kg`}
            subtext={`${summary.bill_count} bills • ${summary.total_bunches} bunches`}
            icon={<Scale className="w-4 h-4" />}
            tone="default"
          />
          <StatMetricCard
            label="Total Banana Value"
            value={formatCurrency(summary.total_amount)}
            subtext={`Paid at scale: ${formatCurrency(summary.paid_now)}`}
            icon={<IndianRupee className="w-4 h-4" />}
            tone="default"
          />
          <StatMetricCard
            label="Added to bana_credit"
            value={formatCurrency(summary.credited_amount)}
            subtext={`Offset at intake: ${formatCurrency(summary.offset_to_debt)}`}
            icon={<Wallet className="w-4 h-4" />}
            tone="emerald"
          />
          <StatMetricCard
            label="Farmer Payouts"
            value={formatCurrency(summary.total_payout)}
            subtext={`Cash: ${formatCurrency(summary.cash_payout)} • GPay: ${formatCurrency(summary.gpay_payout)}`}
            icon={<Banknote className="w-4 h-4" />}
            tone="info"
          />
        </div>
      )}

      {/* Daily Procurement Value & Credit Chart */}
      <GlassCard className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-[var(--text-primary)]">
              Daily Procurement Value vs. bana_credit
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Hover any bar for net kg weight and daily credit accrual
            </p>
          </div>
          {report && (
            <StatusBadge
              tone="info"
              label={`${report.days.length} ${report.days.length === 1 ? 'day' : 'days'} shown`}
            />
          )}
        </div>
        <InteractiveTrendChart
          data={bananaTrendData}
          emptyLabel="No banana bills or payouts in this date range."
        />
      </GlassCard>

      {/* Day-Wise Breakdown Table */}
      <GlassCard className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)]">
          <h3 className="font-semibold text-[var(--text-primary)] text-sm">
            Day-Wise Banana Breakdown
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            Click any day row to view all banana weight bills and payouts on that date.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-glass-hover)] text-[var(--text-muted)] text-xs uppercase border-b border-[var(--border-subtle)]">
              <tr>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-right">Bills</th>
                <th className="px-4 py-3 text-right">Farmers</th>
                <th className="px-4 py-3 text-right">Net Weight</th>
                <th className="px-4 py-3 text-right">Total Value</th>
                <th className="px-4 py-3 text-right">Paid Now</th>
                <th className="px-4 py-3 text-right">Debt Offset</th>
                <th className="px-4 py-3 text-right">+ bana_credit</th>
                <th className="px-4 py-3 text-right">Payouts</th>
                <th className="px-4 py-3 text-right">Day PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    Loading banana daily report...
                  </td>
                </tr>
              ) : !report || report.days.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-6">
                    <EmptyState
                      icon={<Scale className="w-5 h-5" />}
                      title="No banana deliveries in range"
                      description="Select All Time or adjust date bounds."
                    />
                  </td>
                </tr>
              ) : (
                report.days.map((d) => (
                  <tr
                    key={d.date}
                    onClick={() => loadDayDetail(d.date)}
                    className={`cursor-pointer transition ${
                      selectedDay === d.date
                        ? 'bg-[var(--accent-soft)]'
                        : 'hover:bg-[var(--bg-glass-hover)]'
                    }`}
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-[var(--text-primary)] whitespace-nowrap">
                      {d.date}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--text-secondary)]">
                      {d.bill_count}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--text-muted)]">
                      {d.farmer_count}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-[var(--text-primary)]">
                      {d.total_net_kg} kg
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[var(--text-primary)]">
                      {formatCurrency(d.total_amount)}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--text-secondary)]">
                      {formatCurrency(d.paid_now)}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--status-info-text)]">
                      {d.offset_to_debt > 0 ? formatCurrency(d.offset_to_debt) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--accent-emerald)] font-semibold">
                      {d.credited_amount > 0 ? formatCurrency(d.credited_amount) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--status-info-text)]">
                      {d.total_payout > 0 ? formatCurrency(d.total_payout) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadPresetPdf('day', d.date);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-hover)] text-[var(--accent-emerald)] text-xs font-semibold cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        PDF
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Day Drill-Down */}
      {selectedDay && (
        <GlassCard className="p-5 border border-[var(--border-accent)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[var(--accent-emerald)]" />
              <h3 className="font-semibold text-[var(--text-primary)] text-sm">
                Banana Bills &amp; Settlements on {selectedDay}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => downloadPresetPdf('day', selectedDay)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-forest)] hover:brightness-110 text-white text-xs font-semibold cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                Download Day PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedDay(null);
                  setDayDetail(null);
                }}
                className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer px-2"
              >
                Close
              </button>
            </div>
          </div>

          {loadingDay || !dayDetail ? (
            <div className="text-sm text-[var(--text-muted)] py-4">Loading day bills...</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                  Banana Bills ({dayDetail.intakes.length})
                </h4>
                {dayDetail.intakes.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No banana weight bills on this date.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-glass-hover)]">
                    {dayDetail.intakes.map((b) => (
                      <div
                        key={b.id}
                        className="p-3 flex items-center justify-between gap-2 hover:bg-[var(--bg-charcoal)] transition-colors"
                      >
                        <div>
                          <div className="font-mono text-xs font-bold text-[var(--text-primary)]">
                            {b.receipt_no} • {b.variety}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)]">
                            {b.customer_name} • {b.net_weight_kg} kg @{' '}
                            {formatCurrency(b.rate_per_kg)}/kg
                          </div>
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <div className="text-right">
                            <div className="font-bold text-sm text-[var(--text-primary)]">
                              {formatCurrency(b.total_amount)}
                            </div>
                            {b.credited_amount > 0 && (
                              <div className="text-[10px] text-[var(--accent-emerald)] font-semibold">
                                +Cr: {formatCurrency(b.credited_amount)}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectReceipt(b)}
                            className="p-1.5 rounded-lg bg-[var(--bg-charcoal)] hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent-emerald)] border border-[var(--border-subtle)] cursor-pointer"
                            title="View / Print Receipt"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                  Conversions &amp; Payouts ({dayDetail.settlements.length})
                </h4>
                {dayDetail.settlements.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No conversions or payouts recorded on this date.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-glass-hover)]">
                    {dayDetail.settlements.map((s) => (
                      <div key={s.id} className="p-3 flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[var(--text-primary)]">
                            {s.customer_name} ({s.customer_phone})
                          </div>
                          <div className="text-[11px] text-[var(--status-info-text)] flex items-center gap-1">
                            <ArrowRightLeft className="w-3 h-3" />
                            {s.settlement_type} • {formatDateTime(s.created_at)}
                          </div>
                        </div>
                        <div className="font-bold text-sm text-[var(--text-primary)] tabular-nums">
                          {formatCurrency(s.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </GlassCard>
      )}
    </div>
  );
}
