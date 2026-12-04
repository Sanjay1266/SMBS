import { useEffect, useState } from 'react';
import { Printer, Receipt } from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTime, paymentMethodLabel } from '../api';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type { Sale, ShopSettings } from '../types';
import { InvoiceModal } from './InvoiceModal';

interface SalesHistoryViewProps {
  settings: ShopSettings | null;
  realtimeEvent: RealtimeChangeEvent | null;
}

export function SalesHistoryView({ settings, realtimeEvent }: SalesHistoryViewProps) {
  const [sales, setSales] = useState<Sale[]>([]);
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);

  async function loadSales() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (methodFilter !== 'ALL') params.set('payment_method', methodFilter);
      const res = await apiFetch<{ sales: Sale[] }>(`/api/sales?${params.toString()}`);
      setSales(res.sales);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSales();
  }, [methodFilter]);

  useRealtimeRefresh(realtimeEvent, ['sales', 'sale_items'], loadSales);

  async function handleViewInvoice(saleId: number) {
    const res = await apiFetch<{ sale: Sale }>(`/api/sales/${saleId}`);
    setSelectedSale(res.sale);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Sales &amp; Bills History</h1>
          <p className="text-sm text-stone-500">
            Review every completed sale across Cash, GPay, and Customer Credit.
          </p>
        </div>

        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-stone-300 bg-white text-sm"
        >
          <option value="ALL">All Payment Modes</option>
          <option value="CASH">Cash</option>
          <option value="GPAY">GPay / UPI</option>
          <option value="CREDIT">Credit (Pay Later)</option>
          <option value="PARTIAL_CASH">Partial Cash + Credit</option>
          <option value="PARTIAL_GPAY">Partial GPay + Credit</option>
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
              <tr>
                <th className="px-4 py-3 text-left">Invoice #</th>
                <th className="px-4 py-3 text-left">Customer</th>
                <th className="px-4 py-3 text-left">Items</th>
                <th className="px-4 py-3 text-left">Payment Mode</th>
                <th className="px-4 py-3 text-right">Bill Total</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Credit</th>
                <th className="px-4 py-3 text-right">Date</th>
                <th className="px-4 py-3 text-right">Bill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-stone-500">
                    Loading bills...
                  </td>
                </tr>
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-stone-500">
                    No bills found for this filter.
                  </td>
                </tr>
              ) : (
                sales.map((s) => (
                  <tr key={s.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-stone-800">
                      {s.invoice_no}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-stone-900">
                        {s.customer_name || 'Walk-in Customer'}
                      </div>
                      {s.customer_phone && (
                        <div className="text-xs text-stone-400">{s.customer_phone}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600 max-w-xs truncate">
                      {(s.items || []).map((i) => `${i.product_name} (${i.qty})`).join(', ')}
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-700">
                        {paymentMethodLabel(s.payment_method)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-bold">{formatCurrency(s.total_amount)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700 font-medium">
                      {formatCurrency(s.paid_amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {s.credit_amount > 0 ? (
                        <span className="text-amber-700 font-semibold">
                          {formatCurrency(s.credit_amount)}
                        </span>
                      ) : (
                        <span className="text-stone-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-stone-500">
                      {formatDateTime(s.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleViewInvoice(s.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <Printer className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedSale && (
        <InvoiceModal
          sale={selectedSale}
          settings={settings}
          onClose={() => setSelectedSale(null)}
        />
      )}
    </div>
  );
}
