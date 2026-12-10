import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Command,
  LayoutDashboard,
  Package,
  Receipt,
  Scale,
  Search,
  Settings,
  ShoppingCart,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, formatCurrency } from '../api';
import type { CustomerSuggestion, ProductSuggestion } from '../types';

export type AppTab =
  | 'dashboard'
  | 'pos'
  | 'banana'
  | 'inventory'
  | 'customers'
  | 'sales'
  | 'reports'
  | 'settings';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: AppTab, customerId?: number) => void;
}

const NAV_COMMANDS: { id: AppTab; label: string; hint: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard Overview', hint: 'KPIs & Inventory Analytics', icon: LayoutDashboard },
  { id: 'pos', label: 'Billing Counter (POS)', hint: 'Create Agro Sale Invoice', icon: ShoppingCart },
  { id: 'inventory', label: 'Inventory & Stock Control', hint: 'Products, Stock In/Out & Movement History', icon: Package },
  { id: 'customers', label: 'Customers & Credit Ledger', hint: 'Balances & Farmer Settlements', icon: Users },
  { id: 'sales', label: 'Sales & Bills History', hint: 'All Agro Invoices', icon: Receipt },
  { id: 'reports', label: 'Reports & Analytics', hint: 'Day-Wise Reports & PDF Export', icon: CalendarDays },
  { id: 'banana', label: 'Banana Billing (Procurement)', hint: 'Weight Intake, Farmers & bana_credit', icon: Scale },
  { id: 'settings', label: 'Settings & Preferences', hint: 'Theme, Density, Accessibility & Shop Profile', icon: Settings },
];

export function CommandPalette({ open, onClose, onNavigate }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<ProductSuggestion[]>([]);
  const [customers, setCustomers] = useState<CustomerSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setProducts([]);
      setCustomers([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const [pRes, cRes] = await Promise.all([
          apiFetch<{ suggestions: ProductSuggestion[] }>(
            `/api/products/suggest?q=${encodeURIComponent(q)}&limit=5`
          ),
          apiFetch<{ suggestions: CustomerSuggestion[] }>(
            `/api/customers/suggest?q=${encodeURIComponent(q)}&limit=5`
          ),
        ]);
        setProducts(pRes.suggestions);
        setCustomers(cRes.suggestions);
      } catch {
        setProducts([]);
        setCustomers([]);
      } finally {
        setLoading(false);
      }
    }, 150);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  if (!open) return null;

  const qLower = query.trim().toLowerCase();
  const matchingPages = qLower
    ? NAV_COMMANDS.filter(
        (p) =>
          p.label.toLowerCase().includes(qLower) || p.hint.toLowerCase().includes(qLower)
      )
    : NAV_COMMANDS;

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-xs flex items-start justify-center pt-[12vh] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global search and command palette"
    >
      <div
        className="glass-panel-elevated rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-[var(--accent-emerald)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, products, farmers, or phone numbers..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-muted)] cursor-pointer"
            aria-label="Close global search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {matchingPages.length > 0 && (
            <div className="p-2">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Navigation
              </div>
              {matchingPages.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      onClose();
                    }}
                    className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 hover:bg-[var(--bg-glass-hover)] text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 text-[var(--accent-emerald)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {item.hint}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  </button>
                );
              })}
            </div>
          )}

          {products.length > 0 && (
            <div className="p-2">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Inventory Products
              </div>
              {products.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onNavigate('inventory');
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 hover:bg-[var(--bg-glass-hover)] text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {p.category} {p.sku ? `• ${p.sku}` : ''} • {p.stock_qty} {p.unit}
                    </div>
                  </div>
                  <span className="text-xs font-bold tabular-nums text-[var(--accent-emerald)] shrink-0">
                    {formatCurrency(p.selling_price)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {customers.length > 0 && (
            <div className="p-2">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Farmers &amp; Customers
              </div>
              {customers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onNavigate('customers', c.id);
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 hover:bg-[var(--bg-glass-hover)] text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {c.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {c.phone} {c.farmer_id ? `• ${c.farmer_id}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-[11px] font-semibold">
                    {c.balance_due > 0 && (
                      <span className="text-[var(--status-warn-text)] mr-2">
                        Due {formatCurrency(c.balance_due)}
                      </span>
                    )}
                    {c.bana_credit > 0 && (
                      <span className="text-[var(--status-success-text)]">
                        Cr {formatCurrency(c.bana_credit)}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          {query.trim().length >= 2 &&
            !loading &&
            matchingPages.length === 0 &&
            products.length === 0 &&
            customers.length === 0 && (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                No matching pages, products, or farmers found for &ldquo;{query}&rdquo;.
              </div>
            )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>{loading ? 'Searching live database...' : 'Press Esc to close'}</span>
          <span className="inline-flex items-center gap-1 font-mono">
            <Command className="w-3 h-3" /> K
          </span>
        </div>
      </div>
    </div>
  );
}

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  const rows = [
    { keys: 'Ctrl / Cmd + K', action: 'Open global search & command palette' },
    { keys: 'Ctrl / Cmd + /', action: 'Show keyboard shortcuts reference' },
    { keys: 'Esc', action: 'Close open modal, dropdown, or search' },
    { keys: '↑ / ↓ / Enter', action: 'Navigate & select autocomplete suggestions' },
  ];
  return (
    <div
      className="fixed inset-0 z-[85] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
    >
      <div
        className="glass-panel-elevated rounded-2xl max-w-md w-full p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[var(--text-primary)]">Keyboard Shortcuts</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="divide-y divide-[var(--border-subtle)]">
          {rows.map((r) => (
            <div key={r.keys} className="py-2.5 flex items-center justify-between gap-4 text-xs">
              <span className="text-[var(--text-secondary)]">{r.action}</span>
              <kbd className="px-2 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-glass-hover)] font-mono text-[11px] text-[var(--accent-emerald)] shrink-0">
                {r.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
