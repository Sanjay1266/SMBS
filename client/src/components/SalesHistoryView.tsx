import { useEffect, useMemo, useState } from 'react';
import { Printer, Receipt, Search } from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTime, paymentMethodLabel } from '../api';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';
import type { Sale, ShopSettings } from '../types';
import { InvoiceModal } from './InvoiceModal';
import { EmptyState, GlassCard, StatusBadge } from './ui/GlassPrimitives';

interface SalesHistoryViewProps {
  settings: ShopSettings | null;
  realtimeEvent: RealtimeChangeEvent | null;
}

export function SalesHistoryView({ settings, realtimeEvent }: SalesHistoryViewProps) {
  const [sales, setSales] = useState<Sale[]>([]);
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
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

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sales;
    return sales.filter(
      (s) =>
        s.invoice_no.toLowerCase().includes(q) ||
        (s.customer_name || '').toLowerCase().includes(q) ||
        (s.customer_phone || '').toLowerCase().includes(q)
    );
  }, [sales, searchQuery]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Sales &amp; Bills History
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Review every completed agro invoice across Cash, GPay, and Customer Credit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Invoice # or customer..."
              className="pl-8 pr-3 py-2 rounded-xl glass-input text-xs w-52"
            />
          </div>
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            aria-label="Filter payment mode"
            className="px-3.5 py-2 rounded-xl glass-select text-xs font-medium"
          >
            <option value="ALL">All Payment Modes</option>
            <option value="CASH">Cash</option>
            <option value="GPAY">GPay / UPI</option>
            <option value="CREDIT">Credit (Pay Later)</option>
            <option value="PARTIAL_CASH">Partial Cash + Credit</option>
            <option value="PARTIAL_GPAY">Partial GPay + Credit</option>
          </select>
        </div>
      </div>

      <GlassCard className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs density-table">
            <thead className="bg-[var(--bg-glass-hover)] text-[var(--text-muted)] text-[11px] uppercase border-b border-[var(--border-subtle)]">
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
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    Loading bills...
                  </td>
                </tr>
              ) : filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={9}>
                    <EmptyState
                      icon={<Receipt className="w-5 h-5" />}
                      title="No bills found"
                      description="Try changing your payment mode filter or search term."
                    />
                  </td>
                </tr>
              ) : (
                filteredSales.map((s) => (
                  <tr key={s.id} className="hover:bg-[var(--bg-glass-hover)] transition">
                    <td className="px-4 py-3 font-mono font-semibold text-[var(--text-primary)]">
                      {s.invoice_no}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--text-primary)]">
                        {s.customer_name || 'Walk-in Customer'}
                      </div>
                      {s.customer_phone && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {s.customer_phone}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)] max-w-xs truncate">
                      {(s.items || []).map((i) => `${i.product_name} (${i.qty})`).join(', ')}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge tone="neutral" label={paymentMethodLabel(s.payment_method)} />
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-[var(--text-primary)]">
                      {formatCurrency(s.total_amount)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-[var(--accent-emerald)]">
                      {formatCurrency(s.paid_amount)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {s.credit_amount > 0 ? (
                        <span className="text-[var(--status-warn-text)] font-semibold">
                          {formatCurrency(s.credit_amount)}
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-[var(--text-muted)] whitespace-nowrap">
                      {formatDateTime(s.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleViewInvoice(s.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] hover:border-[var(--border-accent)] text-[var(--text-primary)] text-[11px] font-semibold cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
                        <Printer className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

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
