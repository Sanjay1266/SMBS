import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarDays,
  FileDown,
  IndianRupee,
  Printer,
  Receipt,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTime, paymentMethodLabel } from '../api';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type {
  DailyReportResponse,
  DayDetailResponse,
  Sale,
  ShopSettings,
} from '../types';
import { exportDayWiseReportPdf } from '../utils/reportPdf';
import { InvoiceModal } from './InvoiceModal';
import { EmptyState, GlassCard, StatMetricCard, StatusBadge } from './ui/GlassPrimitives';
import { InteractiveTrendChart, type TrendBarDatum } from './ui/Charts';

interface ReportsViewProps {
  settings: ShopSettings | null;
  realtimeEvent: RealtimeChangeEvent | null;
}

function toIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function ReportsView({ settings, realtimeEvent }: ReportsViewProps) {
  const now = new Date();
  const defaultTo = toIsoDate(now);
  const defaultFrom = toIsoDate(new Date(now.getTime() - 29 * 86400 * 1000));

  const [fromDate, setFromDate] = useState(defaultFrom);
  const [toDate, setToDate] = useState(defaultTo);
  const [allTime, setAllTime] = useState(false);

  const [report, setReport] = useState<DailyReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [dayDetail, setDayDetail] = useState<DayDetailResponse | null>(null);
  const [loadingDay, setLoadingDay] = useState(false);
  const [invoiceSale, setInvoiceSale] = useState<Sale | null>(null);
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
      const res = await apiFetch<DailyReportResponse>(`/api/reports/daily?${params.toString()}`);
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load day-wise sales report');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, allTime]);

  const loadDayDetail = useCallback(async (dateStr: string) => {
    setSelectedDay(dateStr);
    setSingleDayDate(dateStr);
    setLoadingDay(true);
    try {
      const res = await apiFetch<DayDetailResponse>(`/api/reports/day/${dateStr}`);
      setDayDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load day details');
    } finally {
      setLoadingDay(false);
    }
  }, []);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  useRealtimeRefresh(realtimeEvent, ['sales', 'sale_items', 'customer_payments'], () => {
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

  async function handleDownloadPdf() {
    if (!report) return;
    setDownloadingKey('current');
    try {
      let detailForPdf = dayDetail;
      if (!detailForPdf && report.days.length === 1) {
        try {
          detailForPdf = await apiFetch<DayDetailResponse>(`/api/reports/day/${report.days[0].date}`);
        } catch {
          detailForPdf = null;
        }
      }
      exportDayWiseReportPdf({
        report,
        settings,
        dayDetail: detailForPdf,
      });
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
      let reportTitle = 'DAY-WISE SALES REPORT';
      let fileNameTag: string = preset;
      let targetDayForDetail: string | null = null;

      if (preset === 'day') {
        const dayStr = explicitDate || singleDayDate || todayStr;
        params.set('from', dayStr);
        params.set('to', dayStr);
        reportTitle = `DAILY SALES REPORT (${dayStr})`;
        fileNameTag = `day-${dayStr}`;
        targetDayForDetail = dayStr;
      } else if (preset === 'week') {
        const start = new Date(today.getTime() - 6 * 86400 * 1000);
        const fromStr = toIsoDate(start);
        params.set('from', fromStr);
        params.set('to', todayStr);
        reportTitle = 'WEEKLY SALES REPORT (LAST 7 DAYS)';
        fileNameTag = `week-${fromStr}-to-${todayStr}`;
      } else if (preset === 'month') {
        const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        const fromStr = toIsoDate(firstOfMonth);
        params.set('from', fromStr);
        params.set('to', todayStr);
        reportTitle = 'MONTHLY SALES REPORT';
        fileNameTag = `month-${fromStr.slice(0, 7)}`;
      } else {
        params.set('all', '1');
        reportTitle = 'OVERALL SALES REPORT (ALL TIME)';
        fileNameTag = 'overall-all-time';
      }

      const [presetReport, presetDayDetail] = await Promise.all([
        apiFetch<DailyReportResponse>(`/api/reports/daily?${params.toString()}`),
        targetDayForDetail
          ? apiFetch<DayDetailResponse>(`/api/reports/day/${targetDayForDetail}`).catch(() => null)
          : Promise.resolve(null),
      ]);

      exportDayWiseReportPdf({
        report: presetReport,
        settings,
        dayDetail: presetDayDetail,
        reportTitle,
        fileNameTag,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate PDF report');
    } finally {
      setDownloadingKey(null);
    }
  }

  async function openInvoice(saleId: number) {
    const res = await apiFetch<{ sale: Sale }>(`/api/sales/${saleId}`);
    setInvoiceSale(res.sale);
  }

  const summary = report?.summary;

  const trendData: TrendBarDatum[] = useMemo(() => {
    if (!report?.days) return [];
    return [...report.days]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-24)
      .map((d) => ({
        label: d.date.slice(5),
        subLabel: `${d.date} (${d.bill_count} bills)`,
        primary: d.total_sales,
        secondary: d.total_collected,
        primaryName: 'Period Sales',
        secondaryName: 'Cash + GPay Collected',
      }));
  }, [report]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Day-Wise Sales &amp; Analytics Reports
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Track daily billing totals, Cash/GPay collections, credit given, debt settled, and profit across any date range.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadPdf}
          disabled={!report || downloadingKey !== null}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer transition-all"
        >
          <FileDown className="w-4 h-4" />
          {downloadingKey === 'current' ? 'Generating PDF...' : 'Download Current View PDF'}
        </button>
      </div>

      {/* Quick Separate PDF Downloads: 1-Day, Week, Month, Overall */}
      <GlassCard className="p-4 flex flex-wrap items-center justify-between gap-3 border border-[var(--border-accent)] bg-[var(--accent-soft)]">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--accent-emerald)]">
            Quick PDF Downloads
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Download separate structured PDF reports for a single day, week, month, or overall all-time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-[var(--bg-charcoal)] border border-[var(--border-accent)] rounded-xl p-1">
            <input
              type="date"
              value={singleDayDate}
              onChange={(e) => setSingleDayDate(e.target.value)}
              aria-label="Single day PDF date"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-charcoal)] hover:bg-[var(--bg-glass-hover)] disabled:opacity-50 text-[var(--accent-emerald)] border border-[var(--border-accent)] text-xs font-semibold cursor-pointer transition-colors"
          >
            <FileDown className="w-3.5 h-3.5" />
            {downloadingKey === 'week' ? 'Generating...' : 'Week PDF (7D)'}
          </button>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => downloadPresetPdf('month')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-charcoal)] hover:bg-[var(--bg-glass-hover)] disabled:opacity-50 text-[var(--accent-emerald)] border border-[var(--border-accent)] text-xs font-semibold cursor-pointer transition-colors"
          >
            <FileDown className="w-3.5 h-3.5" />
            {downloadingKey === 'month' ? 'Generating...' : 'Month PDF'}
          </button>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => downloadPresetPdf('overall')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-glass-hover)] hover:brightness-110 disabled:opacity-50 text-[var(--text-primary)] border border-[var(--border-strong)] text-xs font-semibold cursor-pointer transition-colors"
          >
            <FileDown className="w-3.5 h-3.5" />
            {downloadingKey === 'overall' ? 'Generating...' : 'Overall PDF'}
          </button>
        </div>
      </GlassCard>

      {/* Filters */}
      <GlassCard className="p-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => applyPreset(1)}
            className="px-3 py-1.5 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => applyPreset(7)}
            className="px-3 py-1.5 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            Last 7 Days
          </button>
          <button
            type="button"
            onClick={() => applyPreset(30)}
            className="px-3 py-1.5 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            Last 30 Days
          </button>
          <button
            type="button"
            onClick={() => applyPreset('month')}
            className="px-3 py-1.5 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            This Month
          </button>
          <button
            type="button"
            onClick={() => applyPreset('all')}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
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
            label="Period Sales"
            value={formatCurrency(summary.total_sales)}
            subtext={`${summary.bill_count} bills across ${summary.days_with_activity} active days`}
            icon={<IndianRupee className="w-4 h-4" />}
            tone="default"
          />
          <StatMetricCard
            label="Cash + GPay Collected"
            value={formatCurrency(summary.total_collected)}
            subtext={`Cash: ${formatCurrency(summary.total_cash_received)} • GPay: ${formatCurrency(summary.total_gpay_received)}`}
            icon={
              <span className="flex gap-1">
                <Banknote className="w-4 h-4" />
                <Smartphone className="w-4 h-4" />
              </span>
            }
            tone="emerald"
          />
          <StatMetricCard
            label="Credit Given vs. Settled"
            value={formatCurrency(summary.credit_given)}
            subtext={`Old Balances Settled: ${formatCurrency(summary.total_settled)}`}
            icon={<CalendarDays className="w-4 h-4" />}
            tone="amber"
          />
          <StatMetricCard
            label="Estimated Margin / Profit"
            value={formatCurrency(summary.estimated_profit)}
            subtext="Sold rate minus product cost price"
            icon={<TrendingUp className="w-4 h-4" />}
            tone="info"
          />
        </div>
      )}

      {/* Interactive Real-Data Revenue vs Collection Chart */}
      <GlassCard className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-[var(--text-primary)]">
              Period Revenue vs. Collections Trend
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Hover over any bar to inspect daily billed revenue and direct Cash/GPay receipts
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
          data={trendData}
          emptyLabel="No sales or collections recorded in the selected date range."
        />
      </GlassCard>

      {/* Day-Wise Table */}
      <GlassCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-[var(--text-primary)]">Daily Breakdown</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Click any day row to view all bills &amp; settlements for that date.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-glass-hover)] text-[var(--text-muted)] text-xs uppercase border-b border-[var(--border-subtle)]">
              <tr>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-right">Bills</th>
                <th className="px-4 py-3 text-right">Total Sales</th>
                <th className="px-4 py-3 text-right">Cash Received</th>
                <th className="px-4 py-3 text-right">GPay Received</th>
                <th className="px-4 py-3 text-right">Credit Given</th>
                <th className="px-4 py-3 text-right">Debt Settled</th>
                <th className="px-4 py-3 text-right">Total Collected</th>
                <th className="px-4 py-3 text-right">Est. Profit</th>
                <th className="px-4 py-3 text-right">Day PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    Loading day-wise report...
                  </td>
                </tr>
              ) : !report || report.days.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-6">
                    <EmptyState
                      icon={<CalendarDays className="w-5 h-5" />}
                      title="No sales in this date range"
                      description="Select All Time or expand your date filter."
                    />
                  </td>
                </tr>
              ) : (
                report.days.map((d) => {
                  const isSelected = selectedDay === d.date;
                  return (
                    <tr
                      key={d.date}
                      onClick={() => loadDayDetail(d.date)}
                      className={`cursor-pointer transition ${
                        isSelected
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
                      <td className="px-4 py-3 text-right font-bold text-[var(--text-primary)]">
                        {formatCurrency(d.total_sales)}
                      </td>
                      <td className="px-4 py-3 text-right text-[var(--status-success-text)]">
                        {formatCurrency(d.total_cash_received)}
                      </td>
                      <td className="px-4 py-3 text-right text-[var(--status-info-text)]">
                        {formatCurrency(d.total_gpay_received)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {d.credit_given > 0 ? (
                          <span className="text-[var(--status-warn-text)] font-semibold">
                            {formatCurrency(d.credit_given)}
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-[var(--text-secondary)]">
                        {d.total_settled > 0 ? formatCurrency(d.total_settled) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[var(--accent-emerald)]">
                        {formatCurrency(d.total_collected)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[var(--text-primary)]">
                        {formatCurrency(d.estimated_profit)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={downloadingKey !== null}
                          onClick={(e) => {
                            e.stopPropagation();
                            downloadPresetPdf('day', d.date);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-hover)] text-[var(--accent-emerald)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                          title={`Download 1-day PDF for ${d.date}`}
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          {downloadingKey === `row-${d.date}` ? '...' : 'PDF'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Selected Day Drill-Down */}
      {selectedDay && (
        <GlassCard className="p-5 border border-[var(--border-accent)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[var(--accent-emerald)]" />
              <h3 className="font-semibold text-[var(--text-primary)]">
                Transactions on {selectedDay}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={downloadingKey !== null}
                onClick={() => downloadPresetPdf('day', selectedDay)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                {downloadingKey === `row-${selectedDay}` ? 'Generating...' : 'Download Day PDF'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedDay(null);
                  setDayDetail(null);
                }}
                className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer px-2 py-1"
              >
                Close
              </button>
            </div>
          </div>

          {loadingDay || !dayDetail ? (
            <div className="text-sm text-[var(--text-muted)] py-4">Loading transactions...</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase text-[var(--text-muted)]">
                  Bills ({dayDetail.sales.length})
                </h4>
                {dayDetail.sales.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No bills on this date.</p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-glass-hover)]">
                    {dayDetail.sales.map((s) => (
                      <div
                        key={s.id}
                        className="p-3 flex items-center justify-between gap-3 hover:bg-[var(--bg-charcoal)] transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                            {s.invoice_no}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)] truncate">
                            {s.customer_name || 'Walk-in Customer'} •{' '}
                            {paymentMethodLabel(s.payment_method)}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {(s.items || []).map((i) => `${i.product_name} (${i.qty})`).join(', ')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          <div className="text-right">
                            <div className="font-bold text-sm text-[var(--text-primary)]">
                              {formatCurrency(s.total_amount)}
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {formatDateTime(s.created_at)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => openInvoice(s.id)}
                            className="p-1.5 rounded-lg bg-[var(--bg-charcoal)] hover:bg-[var(--accent-soft)] text-[var(--text-secondary)] hover:text-[var(--accent-emerald)] border border-[var(--border-subtle)] cursor-pointer"
                            title="View / Print Bill"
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
                  Credit Settlements ({dayDetail.settlements.length})
                </h4>
                {dayDetail.settlements.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No balance settlements on this date.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-glass-hover)]">
                    {dayDetail.settlements.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-semibold text-[var(--text-primary)]">
                            {p.customer_name} ({p.customer_phone})
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {p.payment_method} • {formatDateTime(p.created_at)}
                          </div>
                          {p.note && (
                            <div className="text-[11px] text-[var(--text-secondary)]">
                              {p.note}
                            </div>
                          )}
                        </div>
                        <div className="font-bold text-sm text-[var(--status-success-text)] tabular-nums">
                          +{formatCurrency(p.amount)}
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
