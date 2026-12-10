import { useEffect, useState } from 'react';
import {
  CalendarDays,
  LayoutDashboard,
  LogOut,
  Package,
  Receipt,
  Scale,
  Settings,
  ShoppingCart,
  Sprout,
  Users,
} from 'lucide-react';
import { apiFetch } from './api';
import type { AdminUser, ShopSettings } from './types';
import { LoginPage } from './components/LoginPage';
import { DashboardView } from './components/DashboardView';
import { BillingPOSView } from './components/BillingPOSView';
import { BananaBillingView } from './components/BananaBillingView';
import { InventoryView } from './components/InventoryView';
import { CustomersView } from './components/CustomersView';
import { SalesHistoryView } from './components/SalesHistoryView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { useRealtimeRefresh, useRealtimeStream } from './hooks/useRealtimeSync';

type Tab = 'dashboard' | 'pos' | 'banana' | 'inventory' | 'customers' | 'sales' | 'reports' | 'settings';

export default function App() {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [focusedCustomerId, setFocusedCustomerId] = useState<number | null>(null);
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const { connected: realtimeConnected, lastEvent: realtimeEvent } = useRealtimeStream(Boolean(admin));

  useRealtimeRefresh(realtimeEvent, ['shop_settings'], async () => {
    try {
      const st = await apiFetch<{ settings: ShopSettings }>('/api/settings');
      setSettings(st.settings);
    } catch {
      // ignore
    }
  });

  async function bootstrapSession() {
    setCheckingAuth(true);
    try {
      const me = await apiFetch<{ admin: AdminUser }>('/api/auth/me');
      setAdmin(me.admin);
      setNeedsSetup(false);
      const st = await apiFetch<{ settings: ShopSettings }>('/api/settings');
      setSettings(st.settings);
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

  async function handleLoggedIn(loggedAdmin: AdminUser) {
    setAdmin(loggedAdmin);
    setNeedsSetup(false);
    try {
      const st = await apiFetch<{ settings: ShopSettings }>('/api/settings');
      setSettings(st.settings);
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
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50 text-stone-500 text-sm">
        Starting Sri Murugan Agro Agencies...
      </div>
    );
  }

  if (!admin) {
    return <LoginPage needsSetup={needsSetup} onLoggedIn={handleLoggedIn} />;
  }

  const navItems: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'pos', label: 'Billing Counter', icon: ShoppingCart },
    { id: 'inventory', label: 'Inventory (In/Out)', icon: Package },
    { id: 'customers', label: 'Customers & Credit', icon: Users },
    { id: 'sales', label: 'Sales History', icon: Receipt },
    { id: 'reports', label: 'Daily Reports', icon: CalendarDays },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-stone-100">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-emerald-950 text-emerald-50 flex flex-col shrink-0">
        <div className="px-5 py-5 border-b border-emerald-900 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-700 flex items-center justify-center shrink-0">
            <Sprout className="w-5 h-5 text-emerald-100" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm truncate">
              {settings?.shop_name || 'Sri Murugan Agro Agencies'}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 truncate">
              <span
                className={`w-2 h-2 rounded-full inline-block ${
                  realtimeConnected ? 'bg-emerald-400 animate-pulse' : 'bg-stone-500'
                }`}
              />
              <span>{realtimeConnected ? 'Realtime Live' : 'Admin Console'}</span>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 flex md:flex-col overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavigate(item.id)}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'text-emerald-200 hover:bg-emerald-900/70 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <div className="hidden md:block pt-3 mt-2 border-t border-emerald-900/90 px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
            Separate Procurement
          </div>
          <button
            onClick={() => handleNavigate('banana')}
            className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition whitespace-nowrap cursor-pointer ${
              activeTab === 'banana'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-amber-200 hover:bg-emerald-900/70 hover:text-amber-100'
            }`}
          >
            <Scale className="w-4 h-4 shrink-0" />
            <span>Banana Billing</span>
          </button>
        </nav>

        <div className="p-4 border-t border-emerald-900 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">{admin.displayName}</div>
            <div className="text-[11px] text-emerald-300 truncate">@{admin.username}</div>
          </div>
          <button
            onClick={handleLogout}
            title="Sign Out"
            className="p-2 rounded-xl bg-emerald-900 hover:bg-emerald-800 text-emerald-200 hover:text-white cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 md:p-7 overflow-y-auto">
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
            <SettingsView admin={admin} settings={settings} onSettingsUpdated={setSettings} />
          )}
        </div>
      </main>
    </div>
  );
}
