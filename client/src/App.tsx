import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Command,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Scale,
  Search,
  Settings,
  ShoppingCart,
  Sprout,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from './api';
import type { AdminUser, DashboardData, ShopSettings } from './types';
import { LoginPage } from './components/LoginPage';
import { DashboardView } from './components/DashboardView';
import { BillingPOSView } from './components/BillingPOSView';
import { BananaBillingView } from './components/BananaBillingView';
import { InventoryView } from './components/InventoryView';
import { CustomersView } from './components/CustomersView';
import { SalesHistoryView } from './components/SalesHistoryView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { CommandPalette, ShortcutsModal, type AppTab } from './components/CommandPalette';
import { usePreferences } from './context/PreferencesContext';
import { useRealtimeRefresh, useRealtimeStream } from './hooks/useRealtimeSync';

type Tab = AppTab;

const TAB_META: Record<Tab, { title: string; section: string }> = {
  dashboard: { title: 'Dashboard Overview', section: 'Analytics' },
  pos: { title: 'Billing Counter', section: 'Point of Sale' },
  inventory: { title: 'Inventory & Stock Control', section: 'Inventory' },
  customers: { title: 'Customers & Credit Ledger', section: 'Accounts' },
  sales: { title: 'Sales & Transactions', section: 'Transactions' },
  reports: { title: 'Reports & Analytics', section: 'Reports' },
  banana: { title: 'Banana Billing', section: 'Separate Procurement' },
  settings: { title: 'Settings & Preferences', section: 'System' },
};

export default function App() {
  const { resolvedTheme, updatePrefs } = usePreferences();
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [focusedCustomerId, setFocusedCustomerId] = useState<number | null>(null);
  const [settings, setSettings] = useState<ShopSettings | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [alertCount, setAlertCount] = useState(0);

  const { connected: realtimeConnected, lastEvent: realtimeEvent } = useRealtimeStream(Boolean(admin));

  useRealtimeRefresh(realtimeEvent, ['shop_settings'], async () => {
    try {
      const st = await apiFetch<{ settings: ShopSettings }>('/api/settings');
      setSettings(st.settings);
    } catch {
      // ignore
    }
  });

  async function refreshAlertCount() {
    try {
      const dash = await apiFetch<DashboardData>('/api/dashboard');
      setAlertCount(dash.overview.low_stock_count + dash.expiringSoon.length);
    } catch {
      // ignore
    }
  }

  useRealtimeRefresh(realtimeEvent, ['products', 'sales', 'stock_movements'], refreshAlertCount);

  async function bootstrapSession() {
    setCheckingAuth(true);
    try {
      const me = await apiFetch<{ admin: AdminUser }>('/api/auth/me');
      setAdmin(me.admin);
      setNeedsSetup(false);
      const st = await apiFetch<{ settings: ShopSettings }>('/api/settings');
      setSettings(st.settings);
      refreshAlertCount();
    } catch {
      setAdmin(null);
      try {
        const status = await apiFetch<{ needsSetup: boolean }>('/api/auth/status');
        setNeedsSetup(status.needsSetup);
      } catch {
        setNeedsSetup(false);
      }
    } finally {
      setCheckingAuth(false);
    }
  }

  useEffect(() => {
    bootstrapSession();
  }, []);

  // Global keyboard shortcuts (Ctrl/Cmd + K, Ctrl/Cmd + /, Esc)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setCommandOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        setCommandOpen(false);
        setShortcutsOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setShortcutsOpen(false);
        setMobileMenuOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function handleLoggedIn(loggedAdmin: AdminUser) {
    setAdmin(loggedAdmin);
    setNeedsSetup(false);
    try {
      const st = await apiFetch<{ settings: ShopSettings }>('/api/settings');
      setSettings(st.settings);
      refreshAlertCount();
    } catch {
      // ignore
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session state even if server logout call fails
    } finally {
      setAdmin(null);
      setNeedsSetup(false);
    }
  }

  function handleNavigate(tab: Tab, customerId?: number) {
    if (customerId !== undefined) {
      setFocusedCustomerId(customerId);
    }
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-deep)] text-[var(--text-secondary)] text-sm">
        <div className="glass-panel rounded-2xl px-6 py-4 flex items-center gap-3">
          <Sprout className="w-5 h-5 text-[var(--accent-emerald)] animate-pulse" />
          <span>Starting Sri Murugan Agro Agencies...</span>
        </div>
      </div>
    );
  }

  if (!admin) {
    return <LoginPage needsSetup={needsSetup} onLoggedIn={handleLoggedIn} />;
  }

  const navItems: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'pos', label: 'Billing Counter', icon: ShoppingCart },
    { id: 'inventory', label: 'Inventory & Stock', icon: Package },
    { id: 'customers', label: 'Customers & Credit', icon: Users },
    { id: 'sales', label: 'Sales History', icon: Receipt },
    { id: 'reports', label: 'Reports & Analytics', icon: CalendarDays },
  ];

  const meta = TAB_META[activeTab];

  return (
    <div className="min-h-screen flex bg-[var(--bg-deep)] text-[var(--text-primary)]">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Collapsible Sidebar */}
      <aside
        className={`fixed md:sticky top-0 left-0 z-50 h-screen flex flex-col shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-charcoal)]/95 backdrop-blur-md transition-all duration-200 ${
          sidebarCollapsed ? 'md:w-[76px]' : 'md:w-64'
        } ${mobileMenuOpen ? 'translate-x-0 w-64' : '-translate-x-full md:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-accent)] flex items-center justify-center shrink-0">
              <Sprout className="w-4 h-4 text-[var(--accent-emerald)]" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-bold text-xs text-[var(--text-primary)] truncate">
                  {settings?.shop_name || 'Sri Murugan Agro'}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                  <span
                    className={`w-1.5 h-1.5 rounded-full inline-block ${
                      realtimeConnected ? 'bg-[var(--accent-emerald)]' : 'bg-[var(--text-muted)]'
                    }`}
                  />
                  <span>{realtimeConnected ? 'Realtime Sync' : 'Admin Console'}</span>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden md:inline-flex p-1.5 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden p-1.5 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-muted)] cursor-pointer"
            aria-label="Close navigation menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {!sidebarCollapsed && (
            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Agro Operations
            </div>
          )}

          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={sidebarCollapsed ? item.label : undefined}
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                  sidebarCollapsed ? 'justify-center' : ''
                } ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-glass-hover)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}

          <div className="pt-3 mt-3 border-t border-[var(--border-subtle)]">
            {!sidebarCollapsed && (
              <div className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Separate Procurement
              </div>
            )}
            <button
              type="button"
              title={sidebarCollapsed ? 'Banana Billing' : undefined}
              onClick={() => handleNavigate('banana')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                sidebarCollapsed ? 'justify-center' : ''
              } ${
                activeTab === 'banana'
                  ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn-text)] border border-[var(--status-warn-border)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-glass-hover)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              <Scale className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">Banana Billing</span>}
            </button>
          </div>

          <div className="pt-3 mt-3 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              title={sidebarCollapsed ? 'Settings' : undefined}
              onClick={() => handleNavigate('settings')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                sidebarCollapsed ? 'justify-center' : ''
              } ${
                activeTab === 'settings'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-glass-hover)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">Settings</span>}
            </button>
          </div>
        </nav>

        {/* Bottom Admin Profile + Logout */}
        <div className="p-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {admin.displayName}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate">@{admin.username}</div>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title="Sign Out"
            aria-label="Sign Out"
            className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] hover:border-[var(--status-danger-border)] hover:text-[var(--status-danger-text)] text-[var(--text-secondary)] cursor-pointer transition mx-auto md:mx-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Compact Navigation Header */}
        <header className="sticky top-0 z-30 h-16 px-4 md:px-6 border-b border-[var(--border-subtle)] bg-[var(--bg-charcoal)]/80 backdrop-blur-md flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                <span className="hidden sm:inline">SMBS Console</span>
                <span className="hidden sm:inline">/</span>
                <span>{meta.section}</span>
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                {meta.title}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-accent)] text-xs text-[var(--text-secondary)] cursor-pointer transition"
            >
              <Search className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
              <span className="hidden md:inline">Global Search...</span>
              <kbd className="hidden lg:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--bg-glass-hover)] border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--text-muted)]">
                <Command className="w-2.5 h-2.5" />K
              </kbd>
            </button>

            {/* Stock / Expiry Notification Pill */}
            <button
              type="button"
              onClick={() => handleNavigate('inventory')}
              title={
                alertCount > 0
                  ? `${alertCount} inventory alert(s) — view Inventory`
                  : 'All inventory alerts healthy'
              }
              className="relative p-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] cursor-pointer"
              aria-label="Inventory alerts"
            >
              <AlertTriangle
                className="w-4 h-4"
                style={{
                  color: alertCount > 0 ? 'var(--status-warn-text)' : 'var(--text-muted)',
                }}
              />
              {alertCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-black text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {alertCount}
                </span>
              )}
            </button>

            {/* Quick Theme Switch */}
            <button
              type="button"
              onClick={() => updatePrefs({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })}
              title={`Switch to ${resolvedTheme === 'dark' ? 'Light' : 'Dark'} mode`}
              aria-label="Toggle theme"
              className="p-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            {/* Keyboard Shortcuts Help */}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard Shortcuts (Ctrl + /)"
              aria-label="Keyboard Shortcuts"
              className="hidden sm:inline-flex p-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Keyboard className="w-4 h-4" />
            </button>

            {/* Quick Action Button */}
            <button
              type="button"
              onClick={() => handleNavigate('pos')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black text-white text-xs font-semibold cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New Bill</span>
            </button>
          </div>
        </header>

        {/* Active View Content */}
        <main className="flex-1 p-4 md:p-6 overflow-y-auto">
          <div className="max-w-7xl mx-auto">
            {activeTab === 'dashboard' && (
              <DashboardView onNavigate={handleNavigate} realtimeEvent={realtimeEvent} />
            )}
            {activeTab === 'pos' && (
              <BillingPOSView settings={settings} realtimeEvent={realtimeEvent} />
            )}
            {activeTab === 'banana' && (
              <BananaBillingView settings={settings} realtimeEvent={realtimeEvent} />
            )}
            {activeTab === 'inventory' && <InventoryView realtimeEvent={realtimeEvent} />}
            {activeTab === 'customers' && (
              <CustomersView
                initialCustomerId={focusedCustomerId}
                settings={settings}
                realtimeEvent={realtimeEvent}
              />
            )}
            {activeTab === 'sales' && (
              <SalesHistoryView settings={settings} realtimeEvent={realtimeEvent} />
            )}
            {activeTab === 'reports' && (
              <ReportsView settings={settings} realtimeEvent={realtimeEvent} />
            )}
            {activeTab === 'settings' && (
              <SettingsView
                admin={admin}
                settings={settings}
                onSettingsUpdated={setSettings}
                onLogout={handleLogout}
              />
            )}
          </div>
        </main>
      </div>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onNavigate={handleNavigate}
      />
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
