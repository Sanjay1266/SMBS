import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, Search, X } from 'lucide-react';

interface SearchSuggestInputProps<T> {
  value: string;
  onChange: (value: string) => void;
  fetchSuggestions: (query: string) => Promise<T[]>;
  onSelect: (item: T) => void;
  renderItem: (item: T, isHighlighted: boolean) => ReactNode;
  getKey: (item: T) => string | number;
  placeholder?: string;
  emptyText?: string;
  className?: string;
  inputClassName?: string;
  onEnterWithoutSelection?: () => void;
}

export function SearchSuggestInput<T>({
  value,
  onChange,
  fetchSuggestions,
  onSelect,
  renderItem,
  getKey,
  placeholder = 'Search...',
  emptyText = 'No matching results in database',
  className = '',
  inputClassName = '',
  onEnterWithoutSelection,
}: SearchSuggestInputProps<T>) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<T[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!open) return;
    const seq = ++requestSeq.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const items = await fetchSuggestions(value);
        if (seq === requestSeq.current) {
          setSuggestions(items);
          setHighlightedIndex(items.length > 0 ? 0 : -1);
        }
      } catch {
        if (seq === requestSeq.current) {
          setSuggestions([]);
        }
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
        }
      }
    }, 160);

    return () => window.clearTimeout(timer);
  }, [value, open, fetchSuggestions]);

  function handleSelect(item: T) {
    onSelect(item);
    setOpen(false);
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setHighlightedIndex((idx) =>
                suggestions.length ? (idx + 1) % suggestions.length : -1
              );
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlightedIndex((idx) =>
                suggestions.length ? (idx <= 0 ? suggestions.length - 1 : idx - 1) : -1
              );
            } else if (e.key === 'Enter') {
              if (open && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
                e.preventDefault();
                handleSelect(suggestions[highlightedIndex]);
              } else if (onEnterWithoutSelection) {
                setOpen(false);
                onEnterWithoutSelection();
              }
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          className={`w-full pl-10 pr-8 py-2.5 rounded-xl glass-input text-sm ${inputClassName}`}
        />
        {loading ? (
          <Loader2 className="w-4 h-4 text-[var(--accent-emerald)] animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
        ) : (
          value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(true);
              }}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )
        )}
      </div>

      {open && (
        <div className="absolute z-30 left-0 right-0 mt-1.5 glass-panel-elevated bg-[var(--bg-popover)] border border-[var(--border-strong)] rounded-xl shadow-2xl max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {suggestions.length === 0 && !loading ? (
            <div className="px-4 py-3 text-xs text-[var(--text-muted)]">{emptyText}</div>
          ) : (
            suggestions.map((item, idx) => (
              <button
                key={getKey(item)}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(item);
                }}
                onMouseEnter={() => setHighlightedIndex(idx)}
                className={`w-full text-left transition cursor-pointer ${
                  idx === highlightedIndex
                    ? 'bg-[var(--accent-soft)]'
                    : 'hover:bg-[var(--bg-glass-hover)]'
                }`}
              >
                {renderItem(item, idx === highlightedIndex)}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
