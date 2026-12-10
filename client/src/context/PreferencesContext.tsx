import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export type ThemePreference = 'dark' | 'light' | 'system';
export type LayoutDensity = 'comfortable' | 'compact';
export type FontScale = 'normal' | 'large' | 'xlarge';
export type InventoryStatusFilter = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';

export interface DashboardWidgetConfig {
  kpiCards: boolean;
  inventoryDistributionChart: boolean;
  salesTrendsChart: boolean;
  stockMovementsChart: boolean;
  alertsAndDebtors: boolean;
  recentBills: boolean;
}

export interface UIPreferences {
  theme: ThemePreference;
  density: LayoutDensity;
  fontScale: FontScale;
  reducedMotion: boolean;
  highContrast: boolean;
  defaultDashboardDays: 7 | 14 | 30;
  defaultInventoryPageSize: 10 | 25 | 50;
  defaultInventoryStatus: InventoryStatusFilter;
  widgets: DashboardWidgetConfig;
}

const DEFAULT_PREFERENCES: UIPreferences = {
  theme: 'dark',
  density: 'comfortable',
  fontScale: 'normal',
  reducedMotion: false,
  highContrast: false,
  defaultDashboardDays: 14,
  defaultInventoryPageSize: 10,
  defaultInventoryStatus: 'all',
  widgets: {
    kpiCards: true,
    inventoryDistributionChart: true,
    salesTrendsChart: true,
    stockMovementsChart: true,
    alertsAndDebtors: true,
    recentBills: true,
  },
};

const STORAGE_KEY = 'smbs_ui_preferences_v1';

interface PreferencesContextValue {
  prefs: UIPreferences;
  resolvedTheme: 'dark' | 'light';
  updatePrefs: (patch: Partial<UIPreferences>) => void;
  updateWidgets: (patch: Partial<DashboardWidgetConfig>) => void;
  resetPrefs: () => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function loadStoredPrefs(): UIPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UIPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      widgets: {
        ...DEFAULT_PREFERENCES.widgets,
        ...(parsed.widgets || {}),
      },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<UIPreferences>(() => loadStoredPrefs());
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme: 'dark' | 'light' =
    prefs.theme === 'system' ? (systemDark ? 'dark' : 'light') : prefs.theme;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-density', prefs.density);
    root.setAttribute('data-font-scale', prefs.fontScale);
    root.setAttribute('data-contrast', prefs.highContrast ? 'high' : 'normal');
    root.setAttribute('data-motion', prefs.reducedMotion ? 'reduced' : 'normal');

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage quota failure
    }
  }, [prefs, resolvedTheme]);

  function updatePrefs(patch: Partial<UIPreferences>) {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }

  function updateWidgets(patch: Partial<DashboardWidgetConfig>) {
    setPrefs((prev) => ({
      ...prev,
      widgets: { ...prev.widgets, ...patch },
    }));
  }

  function resetPrefs() {
    setPrefs(DEFAULT_PREFERENCES);
  }

  return (
    <PreferencesContext.Provider
      value={{ prefs, resolvedTheme, updatePrefs, updateWidgets, resetPrefs }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return ctx;
}
