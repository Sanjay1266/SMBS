import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CalendarClock,
  IndianRupee,
  Package,
  Smartphone,
  Users,
} from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTime, paymentMethodLabel } from '../api';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type { DashboardData } from '../types';

interface DashboardViewProps {
  onNavigate: (tab: 'pos' | 'inventory' | 'customers' | 'sales', customerId?: number) => void;
  realtimeEvent: RealtimeChangeEvent | null;
}

export function DashboardView({ onNavigate, realtimeEvent }: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadDashboard() {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  useRealtimeRefresh(
    realtimeEvent,
    ['products', 'customers', 'sales', 'customer_payments'],
    loadDashboard
  );

  if (loading && !data) {
    return <div className="p-8 text-stone-500">Loading shop dashboard...</div>;
  }

  if (error || !data) {
    return (
      <div className="p-8">
        <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl">{error}</div>
      </div>
    );
  }

  const totalCashInDrawer = data.today.cash_collected + data.today.cash_settled;
  const totalGpayToday = data.today.gpay_collected + data.today.gpay_settled;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Shop Overview</h1>
          <p className="text-sm text-stone-500">
            Live counter summary for inventory, cash/GPay receipts, and customer credit balances.
          </p>
        </div>
        <button
          onClick={() => onNavigate('pos')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm shadow-sm cursor-pointer"
        >
          New Bill / Sale
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase">
            <span>Today&apos;s Total Billing</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-stone-900 mt-2">
            {formatCurrency(data.today.total_sales)}
          </div>
          <div className="text-xs text-stone-500 mt-1">
            {data.today.bill_count} bills • {formatCurrency(data.today.credit_given)} added to credit
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase">
            <span>Cash + GPay Received Today</span>
            <div className="flex gap-1">
              <Banknote className="w-4 h-4 text-emerald-600" />
              <Smartphone className="w-4 h-4 text-sky-600" />
            </div>
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-2">
            {formatCurrency(totalCashInDrawer + totalGpayToday)}
          </div>
          <div className="text-xs text-stone-500 mt-1">
            Cash: {formatCurrency(totalCashInDrawer)} • GPay: {formatCurrency(totalGpayToday)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-amber-200 bg-amber-50/30 p-5 shadow-xs">
          <div className="flex items-center justify-between text-amber-800 text-xs font-medium uppercase">
            <span>Customer Credit Outstanding</span>
            <Users className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-800 mt-2">
            {formatCurrency(data.overview.total_outstanding_balance)}
          </div>
          <div className="text-xs text-amber-700 mt-1">
            Across {data.overview.customers_with_balance} customers (single-stretch payable)
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-stone-500 text-xs font-medium uppercase">
            <span>Inventory Stock Value</span>
            <Package className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-stone-900 mt-2">
            {formatCurrency(data.overview.inventory_retail_value)}
          </div>
          <div className="text-xs text-stone-500 mt-1">
            {data.overview.active_products} active items • {data.overview.low_stock_count} low stock
          </div>
        </div>
      </div>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Customers With Remaining Balance */}
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-stone-900">Customers with Remaining Balance</h2>
              <p className="text-xs text-stone-500">Click a customer to inspect last items &amp; settle</p>
            </div>
            <button
              onClick={() => onNavigate('customers')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
            >
              View all →
            </button>
          </div>
          {data.topDebtors.length === 0 ? (
            <div className="p-6 text-sm text-stone-500 text-center">
              All customer balances are cleared!
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {data.topDebtors.map((c) => (
                <button
                  key={c.id}
                  onClick={() => onNavigate('customers', c.id)}
                  className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-stone-50 text-left transition cursor-pointer"
                >
                  <div>
                    <div className="font-medium text-stone-900 text-sm">{c.name}</div>
                    <div className="text-xs text-stone-500">
                      {c.phone} {c.address ? `• ${c.address}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-amber-700 text-sm">
                      {formatCurrency(c.balance_due)}
                    </div>
                    <div className="text-[11px] text-stone-400">Due</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Low Stock & Expiry Alerts */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <h2 className="font-semibold text-stone-900">Low Stock Alerts</h2>
              </div>
              <button
                onClick={() => onNavigate('inventory')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
              >
                Restock →
              </button>
            </div>
            {data.lowStockProducts.length === 0 ? (
              <div className="p-5 text-sm text-stone-500 text-center">
                All products have healthy stock levels.
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {data.lowStockProducts.map((p) => (
                  <div key={p.id} className="px-5 py-3 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium text-stone-900">{p.name}</div>
                      <div className="text-xs text-stone-500">
                        {p.category} • {p.pack_size || p.unit}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                      {p.stock_qty} {p.unit} left
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {data.expiringSoon.length > 0 && (
            <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-stone-200 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-amber-600" />
                <h2 className="font-semibold text-stone-900 text-sm">
                  Expiring Within 90 Days
                </h2>
              </div>
              <div className="divide-y divide-stone-100">
                {data.expiringSoon.map((p) => (
                  <div key={p.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-medium text-stone-800">{p.name}</span>
                      {p.batch_no && <span className="text-stone-400 ml-2">Batch: {p.batch_no}</span>}
                    </div>
                    <span className="text-amber-700 font-semibold">{p.expiry_date}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Sales */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <h2 className="font-semibold text-stone-900">Recent Bills</h2>
          <button
            onClick={() => onNavigate('sales')}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
          >
            All sales →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
              <tr>
                <th className="px-5 py-3 text-left">Invoice</th>
                <th className="px-5 py-3 text-left">Customer</th>
                <th className="px-5 py-3 text-left">Payment Mode</th>
                <th className="px-5 py-3 text-right">Total</th>
                <th className="px-5 py-3 text-right">Added to Balance</th>
                <th className="px-5 py-3 text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.recentSales.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-center text-stone-500">
                    No bills created yet. Create your first sale from the Billing Counter.
                  </td>
                </tr>
              ) : (
                data.recentSales.map((s) => (
                  <tr key={s.id} className="hover:bg-stone-50">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-stone-800">
                      {s.invoice_no}
                    </td>
                    <td className="px-5 py-3">
                      {s.customer_name || <span className="text-stone-400">Walk-in Customer</span>}
                    </td>
                    <td className="px-5 py-3">
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-700">
                        {paymentMethodLabel(s.payment_method)}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right font-semibold">{formatCurrency(s.total_amount)}</td>
                    <td className="px-5 py-3 text-right">
                      {s.credit_amount > 0 ? (
                        <span className="text-amber-700 font-semibold">
                          {formatCurrency(s.credit_amount)}
                        </span>
                      ) : (
                        <span className="text-stone-400">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-stone-500">
                      {formatDateTime(s.created_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
