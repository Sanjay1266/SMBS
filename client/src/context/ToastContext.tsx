import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  message?: string;
}

interface ToastContextValue {
  pushToast: (toast: { tone?: ToastTone; title: string; message?: string }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    ({ tone = 'success', title, message }: { tone?: ToastTone; title: string; message?: string }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, message }]);
      window.setTimeout(() => {
        dismiss(id);
      }, 4200);
    },
    [dismiss]
  );

  const iconFor = (tone: ToastTone) => {
    switch (tone) {
      case 'error':
        return <AlertCircle className="w-4 h-4 text-[var(--status-danger-text)] shrink-0 mt-0.5" />;
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-[var(--status-warn-text)] shrink-0 mt-0.5" />;
      case 'info':
        return <Info className="w-4 h-4 text-[var(--status-info-text)] shrink-0 mt-0.5" />;
      default:
        return <CheckCircle2 className="w-4 h-4 text-[var(--status-success-text)] shrink-0 mt-0.5" />;
    }
  };

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto glass-panel-elevated rounded-xl px-4 py-3 flex items-start gap-3 shadow-2xl border"
              style={{
                borderColor:
                  t.tone === 'error'
                    ? 'var(--status-danger-border)'
                    : t.tone === 'warning'
                      ? 'var(--status-warn-border)'
                      : t.tone === 'info'
                        ? 'var(--status-info-border)'
                        : 'var(--border-accent)',
              }}
            >
              {iconFor(t.tone)}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--text-primary)]">{t.title}</div>
                {t.message && (
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {t.message}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) return { pushToast: () => {} };
  return ctx;
}
