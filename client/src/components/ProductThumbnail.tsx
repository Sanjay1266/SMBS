import { useState } from 'react';
import { Bug, Droplets, FlaskConical, Leaf, Package, Sprout, Wheat } from 'lucide-react';
import type { ProductCategory } from '../types';

interface ProductThumbnailProps {
  name: string;
  category: ProductCategory | string;
  imageUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}

const CATEGORY_STYLES: Record<string, { bg: string; fg: string; border: string }> = {
  Pesticide: {
    bg: 'bg-[var(--status-success-bg)]',
    fg: 'text-[var(--status-success-text)]',
    border: 'border-[var(--status-success-border)]',
  },
  Insecticide: {
    bg: 'bg-[var(--status-warn-bg)]',
    fg: 'text-[var(--status-warn-text)]',
    border: 'border-[var(--status-warn-border)]',
  },
  Fertilizer: {
    bg: 'bg-[var(--status-success-bg)]',
    fg: 'text-[var(--accent-emerald)]',
    border: 'border-[var(--border-accent)]',
  },
  Herbicide: {
    bg: 'bg-[var(--status-info-bg)]',
    fg: 'text-[var(--status-info-text)]',
    border: 'border-[var(--status-info-border)]',
  },
  Fungicide: {
    bg: 'bg-[var(--status-info-bg)]',
    fg: 'text-[var(--status-info-text)]',
    border: 'border-[var(--status-info-border)]',
  },
  Seeds: {
    bg: 'bg-[var(--status-warn-bg)]',
    fg: 'text-[var(--status-warn-text)]',
    border: 'border-[var(--status-warn-border)]',
  },
  Other: {
    bg: 'bg-[var(--bg-glass-hover)]',
    fg: 'text-[var(--text-secondary)]',
    border: 'border-[var(--border-subtle)]',
  },
};

function CategoryIcon({ category, className }: { category: string; className: string }) {
  switch (category) {
    case 'Insecticide':
      return <Bug className={className} />;
    case 'Pesticide':
      return <FlaskConical className={className} />;
    case 'Fertilizer':
      return <Sprout className={className} />;
    case 'Herbicide':
      return <Leaf className={className} />;
    case 'Fungicide':
      return <Droplets className={className} />;
    case 'Seeds':
      return <Wheat className={className} />;
    default:
      return <Package className={className} />;
  }
}

export function ProductThumbnail({
  name,
  category,
  imageUrl,
  size = 'md',
}: ProductThumbnailProps) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'sm'
      ? 'w-9 h-9 rounded-lg'
      : size === 'lg'
      ? 'w-14 h-14 rounded-xl'
      : 'w-11 h-11 rounded-xl';

  const iconSize = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';
  const style = CATEGORY_STYLES[category] || CATEGORY_STYLES.Other;

  if (imageUrl && !failed) {
    return (
      <img
        src={imageUrl}
        alt={name}
        onError={() => setFailed(true)}
        className={`${dims} object-cover border border-[var(--border-subtle)] bg-[var(--bg-charcoal)] shrink-0`}
      />
    );
  }

  return (
    <div
      title={`${name} (placeholder image)`}
      className={`${dims} ${style.bg} ${style.fg} border ${style.border} flex flex-col items-center justify-center shrink-0 select-none relative overflow-hidden`}
    >
      <CategoryIcon category={category} className={iconSize} />
      {size === 'lg' && (
        <span className="text-[8px] font-bold uppercase tracking-wider mt-0.5 opacity-75">
          {category.slice(0, 4)}
        </span>
      )}
    </div>
  );
}
