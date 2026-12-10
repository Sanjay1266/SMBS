import { useState, type FormEvent } from 'react';
import {
  Accessibility,
  AlertCircle,
  CheckCircle2,
  Eye,
  LayoutGrid,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Store,
  Sun,
} from 'lucide-react';
import { apiFetch, validatePhoneNumber } from '../api';
import {
  usePreferences,
  type DashboardWidgetConfig,
  type FontScale,
  type InventoryStatusFilter,
  type LayoutDensity,
  type ThemePreference,
} from '../context/PreferencesContext';
import { useToast } from '../context/ToastContext';
import type { AdminUser, ShopSettings } from '../types';
import { GlassCard, StatusBadge } from './ui/GlassPrimitives';

interface SettingsViewProps {
  admin: AdminUser;
  settings: ShopSettings | null;
  onSettingsUpdated: (settings: ShopSettings) => void;
  onLogout?: () => void;
}

type SettingsSection = 'shop' | 'appearance' | 'workspace' | 'accessibility';

const WIDGET_LABELS: { key: keyof DashboardWidgetConfig; label: string; desc: string }[] = [
  { key: 'kpiCards', label: 'KPI Summary Cards', desc: 'Top inventory, sales, and ledger metrics' },
  {
    key: 'inventoryDistributionChart',
    label: 'Inventory Health & Category Charts',
    desc: 'Stock availability donut and category value bars',
  },
  {
    key: 'salesTrendsChart',
    label: 'Sales & Collection Trends',
    desc: 'Time-series bar chart powered by daily reports',
  },
  {
    key: 'stockMovementsChart',
    label: 'Stock Movement Chart',
    desc: 'Real stock additions vs deductions over the selected window',
  },
  {
    key: 'alertsAndDebtors',
    label: 'Low Stock & Top Credit Balances',
    desc: 'Restock alerts and highest customer balance accounts',
  },
  {
    key: 'recentBills',
    label: 'Recent Bills Activity',
    desc: 'Latest agro invoices generated at the billing counter',
  },
];

export function SettingsView({ admin, settings, onSettingsUpdated, onLogout }: SettingsViewProps) {
  const { prefs, resolvedTheme, updatePrefs, updateWidgets, resetPrefs } = usePreferences();
  const { pushToast } = useToast();
  const [section, setSection] = useState<SettingsSection>('shop');

  const [shopForm, setShopForm] = useState({
    shop_name: settings?.shop_name || 'Sri Murugan Agro Agencies',
    tagline: settings?.tagline || 'Pesticides, Insecticides & Fertilizers',
    address: settings?.address || '',
    phone: settings?.phone || '',
    gstin: settings?.gstin || '',
  });
  const [shopSaved, setShopSaved] = useState('');
  const [shopError, setShopError] = useState('');
  const [savingShop, setSavingShop] = useState(false);

  const [pwForm, setPwForm] = useState({
    displayName: admin.displayName,
    currentPassword: '',
    newPassword: '',
  });
  const [pwSaved, setPwSaved] = useState('');
  const [pwError, setPwError] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const shopPhoneCheck = shopForm.phone.trim() ? validatePhoneNumber(shopForm.phone) : null;

  async function handleSaveShop(e: FormEvent) {
    e.preventDefault();
    setShopSaved('');
    setShopError('');
    if (shopPhoneCheck && !shopPhoneCheck.valid) {
      setShopError(shopPhoneCheck.error);
      return;
    }
    setSavingShop(true);
    try {
      const res = await apiFetch<{ settings: ShopSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...shopForm,
          phone: shopPhoneCheck ? shopPhoneCheck.normalized : '',
        }),
      });
      onSettingsUpdated(res.settings);
      setShopSaved('Shop profile updated.');
      pushToast({ tone: 'success', title: 'Shop profile saved' });
    } catch (err) {
      setShopError(err instanceof Error ? err.message : 'Failed to update shop settings');
    } finally {
      setSavingShop(false);
    }
  }

  async function handleSavePassword(e: FormEvent) {
    e.preventDefault();
    setPwSaved('');
    setPwError('');
    setSavingPw(true);
    try {
      await apiFetch('/api/auth/password', {
        method: 'PUT',
        body: JSON.stringify(pwForm),
      });
      setPwSaved('Admin password updated successfully.');
      setPwForm({ ...pwForm, currentPassword: '', newPassword: '' });
      pushToast({ tone: 'success', title: 'Admin credentials updated' });
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setSavingPw(false);
    }
  }

  const sectionTabs: { id: SettingsSection; label: string; icon: typeof Store }[] = [
    { id: 'shop', label: 'Shop & Account', icon: Store },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'workspace', label: 'Dashboard & Inventory', icon: LayoutGrid },
    { id: 'accessibility', label: 'Accessibility', icon: Accessibility },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            System &amp; Shop Settings
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Configure invoice headers, admin security, appearance, dashboard widgets, and accessibility.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge
            tone="success"
            label={`Theme: ${resolvedTheme === 'dark' ? 'Dark Glass' : 'Light'}`}
          />
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] hover:brightness-110 text-xs font-semibold cursor-pointer transition-all"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          )}
        </div>
      </div>

      {/* Section Navigation */}
      <div className="flex flex-wrap gap-2 glass-panel p-1.5 rounded-2xl w-fit">
        {sectionTabs.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-all ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-glass-hover)] border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {section === 'shop' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <GlassCard className="p-6">
            <form onSubmit={handleSaveShop} className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-accent)] flex items-center justify-center text-[var(--accent-emerald)]">
                    <Store className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h2 className="font-semibold text-[var(--text-primary)] text-sm">
                      Shop Profile (Printed on Bills)
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Appears on A4 sales invoices, receipts, and PDF reports
                    </p>
                  </div>
                </div>
              </div>

              {shopError && (
                <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-3 py-2 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {shopError}
                </div>
              )}
              {shopSaved && (
                <div className="bg-[var(--status-success-bg)] border border-[var(--status-success-border)] text-[var(--status-success-text)] px-3 py-2 rounded-xl text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {shopSaved}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Shop Name *
                </label>
                <input
                  type="text"
                  required
                  value={shopForm.shop_name}
                  onChange={(e) => setShopForm({ ...shopForm, shop_name: e.target.value })}
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Tagline
                </label>
                <input
                  type="text"
                  value={shopForm.tagline}
                  onChange={(e) => setShopForm({ ...shopForm, tagline: e.target.value })}
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Shop Address
                </label>
                <input
                  type="text"
                  value={shopForm.address}
                  onChange={(e) => setShopForm({ ...shopForm, address: e.target.value })}
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Phone Number
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={14}
                  value={shopForm.phone}
                  onChange={(e) => setShopForm({ ...shopForm, phone: e.target.value })}
                  placeholder="10-digit shop mobile number"
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm font-mono"
                />
                {shopPhoneCheck && (
                  <div
                    className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium ${
                      shopPhoneCheck.valid
                        ? 'text-[var(--status-success-text)]'
                        : 'text-[var(--status-danger-text)]'
                    }`}
                  >
                    {shopPhoneCheck.valid ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Verified 10-digit mobile ({shopPhoneCheck.normalized})</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{shopPhoneCheck.error}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  GSTIN / License No. (optional)
                </label>
                <input
                  type="text"
                  value={shopForm.gstin}
                  onChange={(e) => setShopForm({ ...shopForm, gstin: e.target.value })}
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={savingShop}
                className="w-full py-2.5 rounded-xl bg-[var(--accent-forest)] hover:brightness-110 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer transition-all"
              >
                {savingShop ? 'Saving...' : 'Save Shop Details'}
              </button>
            </form>
          </GlassCard>

          <GlassCard className="p-6">
            <form onSubmit={handleSavePassword} className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[var(--bg-glass-hover)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--accent-emerald)]">
                    <Lock className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h2 className="font-semibold text-[var(--text-primary)] text-sm">
                      Admin Account Security
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Update display name or rotate password
                    </p>
                  </div>
                </div>
              </div>

              {pwError && (
                <div className="bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] text-[var(--status-danger-text)] px-3 py-2 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {pwError}
                </div>
              )}
              {pwSaved && (
                <div className="bg-[var(--status-success-bg)] border border-[var(--status-success-border)] text-[var(--status-success-text)] px-3 py-2 rounded-xl text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {pwSaved}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Username
                </label>
                <input
                  type="text"
                  disabled
                  value={admin.username}
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm opacity-65 cursor-not-allowed font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  value={pwForm.displayName}
                  onChange={(e) => setPwForm({ ...pwForm, displayName: e.target.value })}
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Current Password *
                </label>
                <input
                  type="password"
                  required
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  New Password (min 6 chars) *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={savingPw}
                className="w-full py-2.5 rounded-xl bg-[var(--bg-glass-hover)] hover:bg-[var(--accent-soft)] border border-[var(--border-strong)] hover:border-[var(--border-accent)] text-[var(--text-primary)] text-sm font-semibold cursor-pointer transition-all"
              >
                {savingPw ? 'Updating...' : 'Update Admin Password'}
              </button>
            </form>
          </GlassCard>
        </div>
      )}

      {section === 'appearance' && (
        <GlassCard className="p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-accent)] flex items-center justify-center text-[var(--accent-emerald)]">
                <Palette className="w-4.5 h-4.5" />
              </div>
              <div>
                <h2 className="font-semibold text-[var(--text-primary)] text-sm">
                  Theme &amp; Interface Appearance
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Changes apply immediately and persist across browser sessions
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                resetPrefs();
                pushToast({ tone: 'info', title: 'Appearance reset to defaults' });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Defaults
            </button>
          </div>

          {/* Theme Mode */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2.5">
              Color Theme
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'dark',
                    label: 'Dark Glass',
                    desc: 'Deep charcoal & emerald',
                    icon: Moon,
                  },
                  {
                    id: 'light',
                    label: 'Light Editorial',
                    desc: 'Clean daylight workspace',
                    icon: Sun,
                  },
                  {
                    id: 'system',
                    label: 'Follow System',
                    desc: 'Matches OS color setting',
                    icon: Monitor,
                  },
                ] as { id: ThemePreference; label: string; desc: string; icon: typeof Moon }[]
              ).map((opt) => {
                const Icon = opt.icon;
                const active = prefs.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePrefs({ theme: opt.id })}
                    className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--border-accent)]'
                        : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <Icon
                        className={`w-4.5 h-4.5 ${
                          active ? 'text-[var(--accent-emerald)]' : 'text-[var(--text-secondary)]'
                        }`}
                      />
                      {active && (
                        <span className="text-[10px] font-semibold text-[var(--accent-emerald)] uppercase">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-sm text-[var(--text-primary)]">
                      {opt.label}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Density & Font Size */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2.5">
                Layout Density
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { id: 'comfortable', label: 'Comfortable', desc: 'Balanced SaaS spacing' },
                    { id: 'compact', label: 'Compact', desc: 'Higher data density' },
                  ] as { id: LayoutDensity; label: string; desc: string }[]
                ).map((d) => {
                  const active = prefs.density === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => updatePrefs({ density: d.id })}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--border-accent)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <div className="text-sm font-semibold">{d.label}</div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{d.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2.5">
                Text Size Scaling
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'normal', label: '100% Standard' },
                    { id: 'large', label: '106% Large' },
                    { id: 'xlarge', label: '112% Extra' },
                  ] as { id: FontScale; label: string }[]
                ).map((fs) => {
                  const active = prefs.fontScale === fs.id;
                  return (
                    <button
                      key={fs.id}
                      type="button"
                      onClick={() => updatePrefs({ fontScale: fs.id })}
                      className={`px-3 py-3 rounded-xl border text-center text-xs font-semibold cursor-pointer transition-all ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--border-accent)] text-[var(--accent-emerald)]'
                          : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {fs.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </GlassCard>
      )}

      {section === 'workspace' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <GlassCard className="p-6 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-[var(--border-subtle)]">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-accent)] flex items-center justify-center text-[var(--accent-emerald)]">
                <LayoutGrid className="w-4.5 h-4.5" />
              </div>
              <div>
                <h2 className="font-semibold text-[var(--text-primary)] text-sm">
                  Dashboard Widgets &amp; Date Window
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Show or hide Overview cards and charts
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-2">
                Default Analytics Timeframe
              </label>
              <div className="flex gap-2">
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => updatePrefs({ defaultDashboardDays: days })}
                    className={`flex-1 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                      prefs.defaultDashboardDays === days
                        ? 'bg-[var(--accent-soft)] border-[var(--border-accent)] text-[var(--accent-emerald)]'
                        : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Last {days} Days
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {WIDGET_LABELS.map((item) => {
                const checked = prefs.widgets[item.key];
                return (
                  <label
                    key={item.key}
                    className="flex items-start justify-between gap-3 p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] hover:border-[var(--border-strong)] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
                        {item.label}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{item.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => updateWidgets({ [item.key]: e.target.checked })}
                      className="mt-0.5 w-4 h-4 accent-[#00A86B] cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
          </GlassCard>

          <GlassCard className="p-6 space-y-5 h-fit">
            <div className="flex items-center gap-2.5 pb-3 border-b border-[var(--border-subtle)]">
              <div className="w-9 h-9 rounded-xl bg-[var(--bg-glass-hover)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--accent-emerald)]">
                <SlidersHorizontal className="w-4.5 h-4.5" />
              </div>
              <div>
                <h2 className="font-semibold text-[var(--text-primary)] text-sm">
                  Inventory Table Defaults
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Applied automatically when opening Inventory
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-2">
                Default Rows Per Page
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([10, 25, 50] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => updatePrefs({ defaultInventoryPageSize: sz })}
                    className={`py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all tabular-nums ${
                      prefs.defaultInventoryPageSize === sz
                        ? 'bg-[var(--accent-soft)] border-[var(--border-accent)] text-[var(--accent-emerald)]'
                        : 'bg-[var(--bg-glass-hover)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {sz} rows
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-2">
                Default Stock Status Filter
              </label>
              <select
                value={prefs.defaultInventoryStatus}
                onChange={(e) =>
                  updatePrefs({
                    defaultInventoryStatus: e.target.value as InventoryStatusFilter,
                  })
                }
                className="glass-select w-full px-3.5 py-2.5 rounded-xl text-sm"
              >
                <option value="all">All Products</option>
                <option value="in_stock">In Stock Only</option>
                <option value="low_stock">Low Stock Alerts</option>
                <option value="out_of_stock">Out of Stock Only</option>
              </select>
            </div>
          </GlassCard>
        </div>
      )}

      {section === 'accessibility' && (
        <GlassCard className="p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-3 border-b border-[var(--border-subtle)]">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-accent)] flex items-center justify-center text-[var(--accent-emerald)]">
              <Accessibility className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="font-semibold text-[var(--text-primary)] text-sm">
                Accessibility &amp; Focus Controls
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Enhance visual legibility and keyboard navigation ergonomics
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-start justify-between gap-4 p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] cursor-pointer">
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  High Contrast Surfaces
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-1">
                  Increases border strength, surface opacity, and muted label contrast.
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.highContrast}
                onChange={(e) => updatePrefs({ highContrast: e.target.checked })}
                className="mt-1 w-4.5 h-4.5 accent-[#00A86B] cursor-pointer"
              />
            </label>

            <label className="flex items-start justify-between gap-4 p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] cursor-pointer">
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  Reduced Motion
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-1">
                  Disables hover transitions and animations across all panels and dialogs.
                </div>
              </div>
              <input
                type="checkbox"
                checked={prefs.reducedMotion}
                onChange={(e) => updatePrefs({ reducedMotion: e.target.checked })}
                className="mt-1 w-4.5 h-4.5 accent-[#00A86B] cursor-pointer"
              />
            </label>
          </div>

          <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Keyboard Navigation Shortcuts
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5">
                Use <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-charcoal)] border border-[var(--border-strong)] font-mono text-[11px]">Ctrl/Cmd + K</kbd> for global search and <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-charcoal)] border border-[var(--border-strong)] font-mono text-[11px]">Ctrl/Cmd + /</kbd> to view all shortcuts.
              </div>
            </div>
            <StatusBadge tone="info" label="WCAG AA Focus Rings Enabled" />
          </div>
        </GlassCard>
      )}
    </div>
  );
}
