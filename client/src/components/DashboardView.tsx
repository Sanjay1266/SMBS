import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarClock,
  IndianRupee,
  Layers,
  Package,
  TrendingUp,
  Users,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTime, paymentMethodLabel } from '../api';
import { usePreferences } from '../context/PreferencesContext';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type { DailyReportResponse, DashboardData, Product, StockMovement } from '../types';
import type { AppTab } from './CommandPalette';
import {
  CategoryDistributionChart,
  InteractiveTrendChart,
  StockHealthDonutChart,
  type CategoryBreakdownDatum,
  type TrendBarDatum,
} from './ui/Charts';
import { EmptyState, GlassCard, StatMetricCard, StatusBadge } from './ui/GlassPrimitives';

interface DashboardViewProps {
  onNavigate: (tab: AppTab, customerId?: number) => void;
  realtimeEvent: RealtimeChangeEvent | null;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function DashboardView({ onNavigate, realtimeEvent }: DashboardViewProps) {
  const { prefs } = usePreferences();
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(prefs.defaultDashboardDays);

  const [data, setData] = useState<DashboardData | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [dailyReport, setDailyReport] = useState<DailyReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setRangeDays(prefs.defaultDashboardDays);
  }, [prefs.defaultDashboardDays]);

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const now = new Date();
      const toStr = toIsoDate(now);
      const fromStr = toIsoDate(new Date(now.getTime() - (rangeDays - 1) * 86400 * 1000));

      const [dashRes, prodRes, moveRes, repRes] = await Promise.all([
        apiFetch<DashboardData>('/api/dashboard'),
        apiFetch<{ products: Product[] }>('/api/products'),
        apiFetch<{ movements: StockMovement[] }>('/api/inventory/movements?limit=150'),
        apiFetch<DailyReportResponse>(`/api/reports/daily?from=${fromStr}&to=${toStr}`),
      ]);
      setData(dashRes);
      setProducts(prodRes.products);
      setMovements(moveRes.movements);
      setDailyReport(repRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [rangeDays]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useRealtimeRefresh(
    realtimeEvent,
    ['products', 'customers', 'sales', 'customer_payments', 'stock_movements'],
    loadDashboard
  );

  // Derived real metrics from fetched DB records
  const inventoryStats = useMemo(() => {
    let totalUnits = 0;
    let outOfStock = 0;
    let lowStock = 0;
    let healthyStock = 0;
    const byCat = new Map<string, CategoryBreakdownDatum>();

    for (const p of products) {
      totalUnits += p.stock_qty;
      if (p.stock_qty <= 0) {
        outOfStock += 1;
      } else if (p.stock_qty <= p.low_stock_threshold) {
        lowStock += 1;
      } else {
        healthyStock += 1;
      }

      const existing = byCat.get(p.category) || {
        category: p.category,
        count: 0,
        totalUnits: 0,
        retailValue: 0,
      };
      existing.count += 1;
      existing.totalUnits = Math.round((existing.totalUnits + p.stock_qty) * 100) / 100;
      existing.retailValue =
        Math.round((existing.retailValue + p.stock_qty * p.selling_price) * 100) / 100;
      byCat.set(p.category, existing);
    }

    const categoryBreakdown = Array.from(byCat.values()).sort(
      (a, b) => b.retailValue - a.retailValue
    );

    return {
      totalUnits: Math.round(totalUnits * 100) / 100,
      outOfStock,
      lowStock,
      healthyStock,
      categoryBreakdown,
    };
  }, [products]);

  const salesTrendData: TrendBarDatum[] = useMemo(() => {
    if (!dailyReport) return [];
    return [...dailyReport.days]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        label: d.date.slice(5),
        subLabel: `${d.date} (${d.bill_count} bills)`,
        primary: d.total_sales,
        secondary: d.total_collected,
        primaryName: 'Total Billed',
        secondaryName: 'Cash + GPay Collected',
      }));
  }, [dailyReport]);

  const stockMovementTrendData: TrendBarDatum[] = useMemo(() => {
    const byDay = new Map<string, { inQty: number; outQty: number }>();
    const cutoff = new Date(Date.now() - rangeDays * 86400 * 1000);
    for (const m of movements) {
      const dt = new Date(m.created_at);
      if (Number.isNaN(dt.getTime()) || dt < cutoff) continue;
      const day = String(m.created_at).slice(0, 10);
      const curr = byDay.get(day) || { inQty: 0, outQty: 0 };
      if (m.qty_change > 0) curr.inQty = Math.round((curr.inQty + m.qty_change) * 100) / 100;
      if (m.qty_change < 0)
        curr.outQty = Math.round((curr.outQty + Math.abs(m.qty_change)) * 100) / 100;
      byDay.set(day, curr);
    }
    return Array.from(byDay.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, vals]) => ({
        label: day.slice(5),
        subLabel: day,
        primary: vals.inQty,
        secondary: vals.outQty,
        primaryName: 'Stock Added (+In)',
        secondaryName: 'Stock Sold / Deducted',
      }));
  }, [movements, rangeDays]);

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="glass-panel rounded-2xl p-5 h-28 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="glass-panel rounded-2xl p-5 h-72 animate-pulse" />
          <div className="glass-panel rounded-2xl p-5 h-72 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <GlassCard className="p-6 border-[var(--status-danger-border)]">
        <div className="text-sm font-semibold text-[var(--status-danger-text)]">
          {error || 'Unable to load shop dashboard.'}
        </div>
      </GlassCard>
    );
  }

  const totalCashInDrawer = data.today.cash_collected + data.today.cash_settled;
  const totalGpayToday = data.today.gpay_collected + data.today.gpay_settled;
  const recentMovesCount = movements.length;

  return (
    <div className="space-y-6">
      {/* Header + Date Range Filter */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Shop &amp; Inventory Analytics
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Real-time inventory valuation, stock movements, and cash/credit telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="glass-panel rounded-xl p-1 inline-flex items-center gap-1 text-xs"
            role="group"
            aria-label="Analytics date range"
          >
            {([7, 14, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setRangeDays(d)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                  rangeDays === d
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {d}D
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black text-white font-semibold text-xs shadow-sm cursor-pointer transition"
          >
            New Sale / Bill
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      {prefs.widgets.kpiCards && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatMetricCard
            label="Total Inventory Value"
            value={formatCurrency(data.overview.inventory_retail_value)}
            subtext={`Cost basis: ${formatCurrency(data.overview.inventory_cost_value)}`}
            icon={<Package className="w-4 h-4" />}
            tone="emerald"
            onClick={() => onNavigate('inventory')}
          />
          <StatMetricCard
            label="Active Products & Units"
            value={data.overview.active_products}
            subtext={`${inventoryStats.totalUnits} total stock units • ${inventoryStats.outOfStock} out of stock`}
            icon={<Layers className="w-4 h-4" />}
            tone="info"
            onClick={() => onNavigate('inventory')}
          />
          <StatMetricCard
            label="Today's Total Billing"
            value={formatCurrency(data.today.total_sales)}
            subtext={`${data.today.bill_count} bills • ${formatCurrency(totalCashInDrawer + totalGpayToday)} Cash/GPay`}
            icon={<IndianRupee className="w-4 h-4" />}
            tone="emerald"
            onClick={() => onNavigate('sales')}
          />
          <StatMetricCard
            label="Customer Credit Due"
            value={formatCurrency(data.overview.total_outstanding_balance)}
            subtext={`Across ${data.overview.customers_with_balance} accounts • ${recentMovesCount} recent logs`}
            icon={<Users className="w-4 h-4" />}
            tone="amber"
            onClick={() => onNavigate('customers')}
          />
        </div>
      )}

      {/* Analytics & Graphs Row 1: Revenue Trend & Stock Health */}
      {(prefs.widgets.salesTrendsChart || prefs.widgets.inventoryDistributionChart) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {prefs.widgets.salesTrendsChart && (
            <GlassCard className="lg:col-span-7 density-pad space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[var(--accent-emerald)]" />
                    Sales &amp; Cash/GPay Collection Trend ({rangeDays}D)
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Daily billed totals vs actual Cash/UPI receipts from database records.
                  </p>
                </div>
                {dailyReport && (
                  <div className="text-right text-xs">
                    <div className="font-bold text-[var(--text-primary)] tabular-nums">
                      {formatCurrency(dailyReport.summary.total_sales)}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {dailyReport.summary.bill_count} bills
                    </div>
                  </div>
                )}
              </div>
              <InteractiveTrendChart
                data={salesTrendData}
                emptyLabel="No sales recorded during this window."
              />
            </GlassCard>
          )}

          {prefs.widgets.inventoryDistributionChart && (
            <GlassCard className="lg:col-span-5 density-pad space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Stock Health Distribution
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Healthy vs low-stock vs out-of-stock active products.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="text-xs font-semibold text-[var(--accent-emerald)] hover:underline cursor-pointer"
                >
                  Inspect →
                </button>
              </div>
              <StockHealthDonutChart
                inStock={inventoryStats.healthyStock}
                lowStock={inventoryStats.lowStock}
                outOfStock={inventoryStats.outOfStock}
              />
            </GlassCard>
          )}
        </div>
      )}

      {/* Analytics Row 2: Stock Movement Trend & Category Breakdown */}
      {(prefs.widgets.stockMovementsChart || prefs.widgets.inventoryDistributionChart) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {prefs.widgets.stockMovementsChart && (
            <GlassCard className="lg:col-span-7 density-pad space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Banknote className="w-4 h-4 text-[var(--status-info-text)]" />
                    Stock Movement Analytics ({rangeDays}D)
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Daily units added (+IN) vs sold/deducted (-OUT) across stock ledger.
                  </p>
                </div>
              </div>
              <InteractiveTrendChart
                data={stockMovementTrendData}
                formatValue={(v) => `${Math.round(v * 100) / 100} units`}
                emptyLabel="No stock additions or deductions recorded in this period."
              />
            </GlassCard>
          )}

          {prefs.widgets.inventoryDistributionChart && (
            <GlassCard className="lg:col-span-5 density-pad space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Category Valuation Analysis
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Retail stock value grouped across agro categories.
                </p>
              </div>
              <CategoryDistributionChart items={inventoryStats.categoryBreakdown} />
            </GlassCard>
          )}
        </div>
      )}

      {/* Operational Lists: Top Credit Balances & Alerts */}
      {prefs.widgets.alertsAndDebtors && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard className="overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Customers with Remaining Balance
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Click a customer to inspect last items &amp; settle
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('customers')}
                className="text-xs font-semibold text-[var(--accent-emerald)] hover:underline cursor-pointer"
              >
                View all →
              </button>
            </div>
            {data.topDebtors.length === 0 ? (
              <EmptyState
                icon={<Users className="w-5 h-5" />}
                title="All balances cleared"
                description="No customer currently owes an unpaid balance."
              />
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {data.topDebtors.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onNavigate('customers', c.id)}
                    className="w-full px-5 py-3 flex items-center justify-between hover:bg-[var(--bg-glass-hover)] text-left transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text-primary)] text-xs truncate">
                        {c.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {c.phone} {c.address ? `• ${c.address}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-[var(--status-warn-text)] text-xs tabular-nums">
                        {formatCurrency(c.balance_due)}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)]">Due</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </GlassCard>

          <div className="space-y-5">
            <GlassCard className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[var(--status-danger-text)]" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Low &amp; Out-of-Stock Alerts
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="text-xs font-semibold text-[var(--accent-emerald)] hover:underline cursor-pointer"
                >
                  Restock →
                </button>
              </div>
              {data.lowStockProducts.length === 0 ? (
                <EmptyState
                  icon={<Package className="w-5 h-5" />}
                  title="Healthy stock levels"
                  description="All products are above their low-stock alert threshold."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] max-h-72 overflow-y-auto">
                  {data.lowStockProducts.map((p) => (
                    <div key={p.id} className="px-5 py-3 flex items-center justify-between text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text-primary)] truncate">
                          {p.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {p.category} • {p.pack_size || p.unit}
                        </div>
                      </div>
                      {p.stock_qty <= 0 ? (
                        <StatusBadge
                          tone="danger"
                          label={`Out of Stock (0 ${p.unit})`}
                          icon={<XCircle className="w-3 h-3" />}
                        />
                      ) : (
                        <StatusBadge tone="warning" label={`${p.stock_qty} ${p.unit} left`} />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>

            {data.expiringSoon.length > 0 && (
              <GlassCard className="overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[var(--status-warn-text)]" />
                  <h2 className="text-xs font-semibold text-[var(--text-primary)]">
                    Expiring Within 90 Days
                  </h2>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.expiringSoon.map((p) => (
                    <div key={p.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-medium text-[var(--text-primary)]">{p.name}</span>
                        {p.batch_no && (
                          <span className="text-[var(--text-muted)] ml-2">Batch: {p.batch_no}</span>
                        )}
                      </div>
                      <span className="text-[var(--status-warn-text)] font-semibold tabular-nums">
                        {p.expiry_date}
                      </span>
                    </div>
                  ))}
                </div>
              </GlassCard>
            )}
          </div>
        </div>
      )}

      {/* Recent Sales */}
      {prefs.widgets.recentBills && (
        <GlassCard className="overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent Bills</h2>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs font-semibold text-[var(--accent-emerald)] hover:underline cursor-pointer"
            >
              All transactions →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs density-table">
              <thead className="bg-[var(--bg-glass-hover)] text-[var(--text-muted)] text-[11px] uppercase">
                <tr>
                  <th className="px-5 py-3 text-left">Invoice</th>
                  <th className="px-5 py-3 text-left">Customer</th>
                  <th className="px-5 py-3 text-left">Payment Mode</th>
                  <th className="px-5 py-3 text-right">Total</th>
                  <th className="px-5 py-3 text-right">Credit Added</th>
                  <th className="px-5 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.recentSales.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-[var(--text-muted)]">
                      No bills created yet. Create your first sale from the Billing Counter.
                    </td>
                  </tr>
                ) : (
                  data.recentSales.map((s) => (
                    <tr key={s.id} className="hover:bg-[var(--bg-glass-hover)] transition">
                      <td className="px-5 py-3 font-mono font-semibold text-[var(--text-primary)]">
                        {s.invoice_no}
                      </td>
                      <td className="px-5 py-3 text-[var(--text-primary)]">
                        {s.customer_name || (
                          <span className="text-[var(--text-muted)]">Walk-in Customer</span>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge tone="neutral" label={paymentMethodLabel(s.payment_method)} />
                      </td>
                      <td className="px-5 py-3 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                        {formatCurrency(s.total_amount)}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {s.credit_amount > 0 ? (
                          <span className="text-[var(--status-warn-text)] font-semibold">
                            {formatCurrency(s.credit_amount)}
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right text-[var(--text-muted)] whitespace-nowrap">
                        {formatDateTime(s.created_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}
    </div>
  );
}
