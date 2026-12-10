import { useMemo, useState } from 'react';
import { formatCurrency } from '../../api';

export interface TrendBarDatum {
  label: string;
  subLabel?: string;
  primary: number;
  secondary?: number;
  primaryName: string;
  secondaryName?: string;
}

export function InteractiveTrendChart({
  data,
  formatValue = (v) => formatCurrency(v),
  emptyLabel = 'No historical data recorded in the selected range.',
}: {
  data: TrendBarDatum[];
  formatValue?: (val: number) => string;
  emptyLabel?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxVal = useMemo(() => {
    let m = 0;
    for (const d of data) {
      m = Math.max(m, d.primary, d.secondary || 0);
    }
    return m > 0 ? m * 1.12 : 1;
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-subtle)] rounded-xl">
        {emptyLabel}
      </div>
    );
  }

  const width = 640;
  const height = 210;
  const padLeft = 54;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = plotW / data.length;
  const hasSecondary = data.some((d) => d.secondary !== undefined);
  const barW = hasSecondary ? Math.max(5, Math.min(18, slotW * 0.32)) : Math.max(6, Math.min(26, slotW * 0.52));

  const yTicks = [0, 0.5, 1].map((t) => ({
    val: maxVal * t,
    y: padTop + plotH * (1 - t),
  }));

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="relative select-none">
      {hovered && (
        <div className="glass-panel-elevated rounded-xl px-3 py-2 text-[11px] absolute top-1 right-2 z-10 pointer-events-none space-y-0.5 min-w-[160px]">
          <div className="font-semibold text-[var(--text-primary)]">{hovered.subLabel || hovered.label}</div>
          <div className="flex justify-between gap-4">
            <span className="text-[var(--accent-emerald)]">{hovered.primaryName}:</span>
            <span className="font-bold tabular-nums text-[var(--text-primary)]">
              {formatValue(hovered.primary)}
            </span>
          </div>
          {hovered.secondary !== undefined && hovered.secondaryName && (
            <div className="flex justify-between gap-4">
              <span className="text-[var(--status-info-text)]">{hovered.secondaryName}:</span>
              <span className="font-bold tabular-nums text-[var(--text-primary)]">
                {formatValue(hovered.secondary)}
              </span>
            </div>
          )}
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-56 overflow-visible"
        role="img"
        aria-label="Analytics trend bar chart"
      >
        {/* Y-axis gridlines & labels */}
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={tick.y}
              y2={tick.y}
              stroke="var(--grid-line)"
              strokeWidth="1"
            />
            <text
              x={padLeft - 8}
              y={tick.y + 3}
              textAnchor="end"
              fontSize="10"
              fill="var(--text-muted)"
            >
              {tick.val >= 1000 ? `${Math.round(tick.val / 100) / 10}k` : Math.round(tick.val)}
            </text>
          </g>
        ))}

        {/* Bars */}
        {data.map((d, idx) => {
          const cx = padLeft + idx * slotW + slotW / 2;
          const hPrimary = (d.primary / maxVal) * plotH;
          const yPrimary = padTop + plotH - hPrimary;
          const hSec = d.secondary !== undefined ? (d.secondary / maxVal) * plotH : 0;
          const ySec = padTop + plotH - hSec;
          const isHovered = hoveredIdx === idx;
          const showXLabel = data.length <= 10 || idx % Math.ceil(data.length / 7) === 0 || idx === data.length - 1;

          return (
            <g
              key={`${d.label}-${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              {isHovered && (
                <rect
                  x={padLeft + idx * slotW + 1}
                  y={padTop}
                  width={Math.max(4, slotW - 2)}
                  height={plotH}
                  rx="4"
                  fill="rgba(255,255,255,0.035)"
                />
              )}
              <rect
                x={hasSecondary ? cx - barW - 1.5 : cx - barW / 2}
                y={Math.min(padTop + plotH - 2, yPrimary)}
                width={barW}
                height={Math.max(d.primary > 0 ? 3 : 0, hPrimary)}
                rx="3"
                fill="#00A86B"
                opacity={isHovered ? 1 : 0.88}
              />
              {hasSecondary && d.secondary !== undefined && (
                <rect
                  x={cx + 1.5}
                  y={Math.min(padTop + plotH - 2, ySec)}
                  width={barW}
                  height={Math.max(d.secondary > 0 ? 3 : 0, hSec)}
                  rx="3"
                  fill="#22D3EE"
                  opacity={isHovered ? 1 : 0.85}
                />
              )}
              {showXLabel && (
                <text
                  x={cx}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill={isHovered ? 'var(--text-primary)' : 'var(--text-muted)'}
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-secondary)] mt-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#00A86B]" />
          {data[0]?.primaryName}
        </span>
        {hasSecondary && data[0]?.secondaryName && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#22D3EE]" />
            {data[0].secondaryName}
          </span>
        )}
      </div>
    </div>
  );
}

export interface CategoryBreakdownDatum {
  category: string;
  count: number;
  totalUnits: number;
  retailValue: number;
}

export function CategoryDistributionChart({ items }: { items: CategoryBreakdownDatum[] }) {
  const maxVal = useMemo(() => Math.max(1, ...items.map((i) => i.retailValue)), [items]);

  if (items.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[var(--text-muted)]">
        No product categories found in inventory.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const pct = Math.max(4, Math.round((item.retailValue / maxVal) * 100));
        return (
          <div key={item.category} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[var(--text-primary)]">{item.category}</span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {item.count} SKUs • {item.totalUnits} units
                </span>
              </div>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {formatCurrency(item.retailValue)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-[var(--bg-glass-hover)] overflow-hidden border border-[var(--border-subtle)]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${pct}%`,
                  background: 'linear-gradient(90deg, #00A86B, #00E676)',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function StockHealthDonutChart({
  inStock,
  lowStock,
  outOfStock,
}: {
  inStock: number;
  lowStock: number;
  outOfStock: number;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = inStock + lowStock + outOfStock;

  if (total === 0) {
    return (
      <div className="py-10 text-center text-xs text-[var(--text-muted)]">
        Add products to inspect stock health breakdown.
      </div>
    );
  }

  const segments = [
    { key: 'in', label: 'Healthy Stock', value: inStock, color: '#00A86B' },
    { key: 'low', label: 'Low Stock', value: lowStock, color: '#F59E0B' },
    { key: 'out', label: 'Out of Stock', value: outOfStock, color: '#F87171' },
  ];

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  let offsetAcc = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-36 h-36 shrink-0">
        <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90" role="img" aria-label="Stock health distribution">
          <circle
            cx="64"
            cy="64"
            r={radius}
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="14"
          />
          {segments.map((seg) => {
            if (seg.value === 0) return null;
            const segLen = (seg.value / total) * circumference;
            const dashOffset = -offsetAcc;
            offsetAcc += segLen;
            return (
              <circle
                key={seg.key}
                cx="64"
                cy="64"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={hovered === seg.key ? '17' : '14'}
                strokeDasharray={`${segLen} ${circumference}`}
                strokeDashoffset={dashOffset}
                className="transition-all duration-200 cursor-pointer"
                onMouseEnter={() => setHovered(seg.key)}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <div className="text-xl font-bold text-[var(--text-primary)] tabular-nums">{total}</div>
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Active SKUs
          </div>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {segments.map((seg) => {
          const pct = Math.round((seg.value / total) * 100);
          return (
            <div
              key={seg.key}
              onMouseEnter={() => setHovered(seg.key)}
              onMouseLeave={() => setHovered(null)}
              className="flex items-center justify-between px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] text-xs cursor-default"
            >
              <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: seg.color }} />
                {seg.label}
              </span>
              <span className="font-bold tabular-nums text-[var(--text-primary)]">
                {seg.value}{' '}
                <span className="text-[11px] font-normal text-[var(--text-muted)]">({pct}%)</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
