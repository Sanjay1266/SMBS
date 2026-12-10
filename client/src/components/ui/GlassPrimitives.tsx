import type { ReactNode } from 'react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function GlassCard({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`glass-panel rounded-2xl ${className}`}>{children}</div>;
}

export function StatusBadge({
  tone = 'neutral',
  label,
  icon,
}: {
  tone?: StatusTone;
  label: string;
  icon?: ReactNode;
}) {
  const toneStyles: Record<StatusTone, { bg: string; fg: string; border: string; dot: string }> = {
    success: {
      bg: 'var(--status-success-bg)',
      fg: 'var(--status-success-text)',
      border: 'var(--status-success-border)',
      dot: '#00E676',
    },
    warning: {
      bg: 'var(--status-warn-bg)',
      fg: 'var(--status-warn-text)',
      border: 'var(--status-warn-border)',
      dot: '#F59E0B',
    },
    danger: {
      bg: 'var(--status-danger-bg)',
      fg: 'var(--status-danger-text)',
      border: 'var(--status-danger-border)',
      dot: '#F87171',
    },
    info: {
      bg: 'var(--status-info-bg)',
      fg: 'var(--status-info-text)',
      border: 'var(--status-info-border)',
      dot: '#22D3EE',
    },
    neutral: {
      bg: 'var(--bg-glass-hover)',
      fg: 'var(--text-secondary)',
      border: 'var(--border-subtle)',
      dot: '#707B74',
    },
  };
  const st = toneStyles[tone];

  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap border"
      style={{
        backgroundColor: st.bg,
        color: st.fg,
        borderColor: st.border,
      }}
    >
      {icon || (
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: st.dot }}
          aria-hidden="true"
        />
      )}
      <span>{label}</span>
    </span>
  );
}

export function StatMetricCard({
  label,
  value,
  subtext,
  icon,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: string | number;
  subtext: string;
  icon: ReactNode;
  tone?: 'default' | 'emerald' | 'amber' | 'danger' | 'info';
  onClick?: () => void;
}) {
  const accentColor =
    tone === 'emerald'
      ? 'var(--accent-emerald)'
      : tone === 'amber'
        ? 'var(--status-warn-text)'
        : tone === 'danger'
          ? 'var(--status-danger-text)'
          : tone === 'info'
            ? 'var(--status-info-text)'
            : 'var(--text-secondary)';

  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`glass-panel rounded-2xl density-pad text-left w-full transition-all duration-150 ${
        onClick ? 'hover:border-[var(--border-accent)] cursor-pointer' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {label}
        </span>
        <span
          className="w-8 h-8 rounded-xl flex items-center justify-center border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] shrink-0"
          style={{ color: accentColor }}
        >
          {icon}
        </span>
      </div>
      <div className="text-2xl font-bold tracking-tight text-[var(--text-primary)] mt-2.5 tabular-nums">
        {value}
      </div>
      <div className="text-xs text-[var(--text-muted)] mt-1 truncate">{subtext}</div>
    </Tag>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center flex flex-col items-center justify-center">
      <div className="w-11 h-11 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] flex items-center justify-center text-[var(--text-muted)] mb-3">
        {icon}
      </div>
      <div className="text-sm font-semibold text-[var(--text-primary)]">{title}</div>
      <p className="text-xs text-[var(--text-muted)] mt-1 max-w-sm">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  tone = 'danger',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="glass-panel-elevated rounded-2xl max-w-md w-full p-6 space-y-4">
        <h3 className="text-base font-bold text-[var(--text-primary)]">{title}</h3>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{message}</p>
        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tone === 'danger'
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black text-white'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
