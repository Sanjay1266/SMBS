import { useCallback, useEffect, useState } from 'react';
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Day-Wise Sales Report</h1>
          <p className="text-sm text-stone-500">
            Track daily billing totals, Cash/GPay collections, credit given, debt settled, and profit across any date range.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadPdf}
          disabled={!report || downloadingKey !== null}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold shadow-sm cursor-pointer"
        >
          <FileDown className="w-4 h-4" />
          {downloadingKey === 'current' ? 'Generating PDF...' : 'Download Current View PDF'}
        </button>
      </div>

      {/* Quick Separate PDF Downloads: 1-Day, Week, Month, Overall */}
      <div className="bg-emerald-50/70 rounded-2xl border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div>
          <div className="text-xs font-bold uppercase tracking-wide text-emerald-900">
            Quick PDF Downloads
          </div>
          <p className="text-xs text-emerald-800/80">
            Download separate structured PDF reports for a single day, week, month, or overall all-time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white border border-emerald-200 rounded-xl p-1">
            <input
              type="date"
              value={singleDayDate}
              onChange={(e) => setSingleDayDate(e.target.value)}
              aria-label="Single day PDF date"
              className="px-2 py-1 text-xs rounded-lg border border-stone-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="button"
              disabled={!singleDayDate || downloadingKey !== null}
              onClick={() => downloadPresetPdf('day')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              {downloadingKey === 'day' ? 'Generating...' : '1-Day PDF'}
            </button>
          </div>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => downloadPresetPdf('week')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100/70 disabled:opacity-50 text-emerald-900 border border-emerald-300 text-xs font-semibold cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            {downloadingKey === 'week' ? 'Generating...' : 'Week PDF (7D)'}
          </button>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => downloadPresetPdf('month')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100/70 disabled:opacity-50 text-emerald-900 border border-emerald-300 text-xs font-semibold cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            {downloadingKey === 'month' ? 'Generating...' : 'Month PDF'}
          </button>
          <button
            type="button"
            disabled={downloadingKey !== null}
            onClick={() => downloadPresetPdf('overall')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            {downloadingKey === 'overall' ? 'Generating...' : 'Overall PDF'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-wrap items-center gap-3 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => applyPreset(1)}
            className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-stone-700 cursor-pointer"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => applyPreset(7)}
            className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-stone-700 cursor-pointer"
          >
            Last 7 Days
          </button>
          <button
            type="button"
            onClick={() => applyPreset(30)}
            className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-stone-700 cursor-pointer"
          >
            Last 30 Days
          </button>
          <button
            type="button"
            onClick={() => applyPreset('month')}
            className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-semibold text-stone-700 cursor-pointer"
          >
            This Month
          </button>
          <button
            type="button"
            onClick={() => applyPreset('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              allTime
                ? 'bg-emerald-700 text-white'
                : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
            }`}
          >
            All Time
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <label className="text-xs font-medium text-stone-500">From</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setAllTime(false);
              setFromDate(e.target.value);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-stone-300 text-xs bg-white"
          />
          <label className="text-xs font-medium text-stone-500">To</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setAllTime(false);
              setToDate(e.target.value);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-stone-300 text-xs bg-white"
          />
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      {/* Period Summary KPIs */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs">
            <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase">
              <span>Period Sales</span>
              <IndianRupee className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-stone-900 mt-2">
              {formatCurrency(summary.total_sales)}
            </div>
            <div className="text-xs text-stone-500 mt-1">
              {summary.bill_count} bills across {summary.days_with_activity} active days
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs">
            <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase">
              <span>Cash + GPay Collected</span>
              <div className="flex gap-1">
                <Banknote className="w-4 h-4 text-emerald-600" />
                <Smartphone className="w-4 h-4 text-sky-600" />
              </div>
            </div>
            <div className="text-2xl font-bold text-emerald-700 mt-2">
              {formatCurrency(summary.total_collected)}
            </div>
            <div className="text-xs text-stone-500 mt-1">
              Cash: {formatCurrency(summary.total_cash_received)} • GPay:{' '}
              {formatCurrency(summary.total_gpay_received)}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-amber-200 bg-amber-50/30 p-5 shadow-xs">
            <div className="flex items-center justify-between text-amber-800 text-xs font-medium uppercase">
              <span>Credit Given vs. Settled</span>
              <CalendarDays className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-2xl font-bold text-amber-800 mt-2">
              {formatCurrency(summary.credit_given)}
            </div>
            <div className="text-xs text-amber-700 mt-1">
              Old Balances Settled: {formatCurrency(summary.total_settled)}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs">
            <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase">
              <span>Estimated Margin / Profit</span>
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-emerald-800 mt-2">
              {formatCurrency(summary.estimated_profit)}
            </div>
            <div className="text-xs text-stone-500 mt-1">
              Based on sold rate minus product cost price
            </div>
          </div>
        </div>
      )}

      {/* Day-Wise Table */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-stone-900">Daily Breakdown</h2>
            <p className="text-xs text-stone-500">Click any day row to view all bills &amp; settlements for that date.</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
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
            <tbody className="divide-y divide-stone-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-stone-500">
                    Loading day-wise report...
                  </td>
                </tr>
              ) : !report || report.days.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-stone-500">
                    No sales or credit settlements recorded in this date range.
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
                        isSelected ? 'bg-emerald-50/80' : 'hover:bg-stone-50'
                      }`}
                    >
                      <td className="px-4 py-3 font-semibold text-stone-900 whitespace-nowrap">
                        {d.date}
                      </td>
                      <td className="px-4 py-3 text-right text-stone-700">{d.bill_count}</td>
                      <td className="px-4 py-3 text-right font-bold text-stone-900">
                        {formatCurrency(d.total_sales)}
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-700">
                        {formatCurrency(d.total_cash_received)}
                      </td>
                      <td className="px-4 py-3 text-right text-sky-700">
                        {formatCurrency(d.total_gpay_received)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {d.credit_given > 0 ? (
                          <span className="text-amber-700 font-semibold">
                            {formatCurrency(d.credit_given)}
                          </span>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-stone-600">
                        {d.total_settled > 0 ? formatCurrency(d.total_settled) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-800">
                        {formatCurrency(d.total_collected)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-stone-800">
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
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
      </div>

      {/* Selected Day Drill-Down */}
      {selectedDay && (
        <div className="bg-white rounded-2xl border border-emerald-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-stone-200 pb-3">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-700" />
              <h3 className="font-semibold text-stone-900">
                Transactions on {selectedDay}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={downloadingKey !== null}
                onClick={() => downloadPresetPdf('day', selectedDay)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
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
                className="text-xs font-medium text-stone-500 hover:text-stone-800 cursor-pointer px-2 py-1"
              >
                Close
              </button>
            </div>
          </div>

          {loadingDay || !dayDetail ? (
            <div className="text-sm text-stone-500 py-4">Loading transactions...</div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase text-stone-500">
                  Bills ({dayDetail.sales.length})
                </h4>
                {dayDetail.sales.length === 0 ? (
                  <p className="text-xs text-stone-400">No bills on this date.</p>
                ) : (
                  <div className="divide-y divide-stone-100 border border-stone-200 rounded-xl overflow-hidden">
                    {dayDetail.sales.map((s) => (
                      <div
                        key={s.id}
                        className="p-3 flex items-center justify-between gap-3 bg-white hover:bg-stone-50"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-semibold text-stone-800">
                            {s.invoice_no}
                          </div>
                          <div className="text-xs text-stone-600 truncate">
                            {s.customer_name || 'Walk-in Customer'} •{' '}
                            {paymentMethodLabel(s.payment_method)}
                          </div>
                          <div className="text-[11px] text-stone-400 truncate">
                            {(s.items || []).map((i) => `${i.product_name} (${i.qty})`).join(', ')}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <div className="font-bold text-sm text-stone-900">
                              {formatCurrency(s.total_amount)}
                            </div>
                            <div className="text-[10px] text-stone-400">
                              {formatDateTime(s.created_at)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => openInvoice(s.id)}
                            className="p-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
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
                <h4 className="text-xs font-semibold uppercase text-stone-500">
                  Credit Settlements ({dayDetail.settlements.length})
                </h4>
                {dayDetail.settlements.length === 0 ? (
                  <p className="text-xs text-stone-400">No balance settlements on this date.</p>
                ) : (
                  <div className="divide-y divide-stone-100 border border-stone-200 rounded-xl overflow-hidden">
                    {dayDetail.settlements.map((p) => (
                      <div key={p.id} className="p-3 flex items-center justify-between gap-3 bg-white">
                        <div>
                          <div className="text-xs font-semibold text-stone-900">
                            {p.customer_name} ({p.customer_phone})
                          </div>
                          <div className="text-[11px] text-stone-500">
                            {p.payment_method} • {formatDateTime(p.created_at)}
                          </div>
                          {p.note && <div className="text-[11px] text-stone-400">{p.note}</div>}
                        </div>
                        <div className="font-bold text-sm text-emerald-700">
                          +{formatCurrency(p.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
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
