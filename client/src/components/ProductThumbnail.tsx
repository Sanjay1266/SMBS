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
  Pesticide: { bg: 'bg-emerald-50', fg: 'text-emerald-700', border: 'border-emerald-200' },
  Insecticide: { bg: 'bg-amber-50', fg: 'text-amber-700', border: 'border-amber-200' },
  Fertilizer: { bg: 'bg-lime-50', fg: 'text-lime-700', border: 'border-lime-200' },
  Herbicide: { bg: 'bg-teal-50', fg: 'text-teal-700', border: 'border-teal-200' },
  Fungicide: { bg: 'bg-sky-50', fg: 'text-sky-700', border: 'border-sky-200' },
  Seeds: { bg: 'bg-yellow-50', fg: 'text-yellow-700', border: 'border-yellow-200' },
  Other: { bg: 'bg-stone-100', fg: 'text-stone-600', border: 'border-stone-200' },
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
        className={`${dims} object-cover border border-stone-200 bg-white shrink-0`}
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
