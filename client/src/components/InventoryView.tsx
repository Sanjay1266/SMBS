import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Edit3,
  Eye,
  History,
  Package,
  PackagePlus,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTime } from '../api';
import { usePreferences, type InventoryStatusFilter } from '../context/PreferencesContext';
import { useToast } from '../context/ToastContext';
import type { Product, ProductCategory, ProductSuggestion, StockMovement } from '../types';
import { ProductThumbnail } from './ProductThumbnail';
import { SearchSuggestInput } from './SearchSuggestInput';
import { ConfirmModal, EmptyState, GlassCard, StatusBadge } from './ui/GlassPrimitives';
import { useRealtimeRefresh, type RealtimeChangeEvent } from '../hooks/useRealtimeSync';

const CATEGORIES: ProductCategory[] = [
  'Pesticide',
  'Insecticide',
  'Fertilizer',
  'Herbicide',
  'Fungicide',
  'Seeds',
  'Other',
];

const UNITS = ['Bottle', 'Litre', 'ml', 'Kg', 'gm', 'Bag', 'Packet', 'Can', 'Piece'];

interface InventoryViewProps {
  realtimeEvent: RealtimeChangeEvent | null;
}

type SortKey = 'name' | 'category' | 'stock_qty' | 'selling_price' | 'value' | 'updated_at';

export function InventoryView({ realtimeEvent }: InventoryViewProps) {
  const { prefs } = usePreferences();
  const { pushToast } = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [tab, setTab] = useState<'products' | 'movements'>('products');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<InventoryStatusFilter>(
    prefs.defaultInventoryStatus
  );
  const [sortBy, setSortBy] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(prefs.defaultInventoryPageSize);
  const [showColsMenu, setShowColsMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState({
    id: true,
    batchExpiry: true,
    cost: true,
    value: true,
    updatedAt: true,
  });

  // Activity / Movements filters
  const [moveTypeFilter, setMoveTypeFilter] = useState<'ALL' | 'IN' | 'OUT' | 'ADJUSTMENT'>('ALL');
  const [moveSearch, setMoveSearch] = useState('');
  const [moveDateFilter, setMoveDateFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Product Detail Modal
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [detailMovements, setDetailMovements] = useState<StockMovement[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Confirm Delete Dialog
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  // Product Add/Edit Modal
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showProductModal, setShowProductModal] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [productModalError, setProductModalError] = useState('');
  const [modalSuggestions, setModalSuggestions] = useState<ProductSuggestion[]>([]);
  const [formState, setFormState] = useState({
    name: '',
    category: 'Pesticide' as ProductCategory,
    brand: '',
    sku: '',
    unit: 'Bottle',
    pack_size: '',
    batch_no: '',
    expiry_date: '',
    cost_price: '',
    selling_price: '',
    stock_qty: '',
    low_stock_threshold: '5',
    image_url: '',
  });

  // Stock In / Adjustment Modal
  const [stockModalProduct, setStockModalProduct] = useState<Product | null>(null);
  const [stockMode, setStockMode] = useState<'IN' | 'ADJUSTMENT'>('IN');
  const [stockQty, setStockQty] = useState('');
  const [stockUnitCost, setStockUnitCost] = useState('');
  const [stockNote, setStockNote] = useState('');

  useEffect(() => {
    setPageSize(prefs.defaultInventoryPageSize);
    setPage(1);
  }, [prefs.defaultInventoryPageSize]);

  useEffect(() => {
    setStatusFilter(prefs.defaultInventoryStatus);
    setPage(1);
  }, [prefs.defaultInventoryStatus]);

  const fetchProductSuggestions = useCallback(
    async (query: string) => {
      const params = new URLSearchParams({ q: query.trim(), limit: '8' });
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
      const res = await apiFetch<{ suggestions: ProductSuggestion[] }>(
        `/api/products/suggest?${params.toString()}`
      );
      return res.suggestions;
    },
    [categoryFilter]
  );

  const loadInventory = useCallback(
    async (searchOverride?: string) => {
      setLoading(true);
      setError('');
      try {
        const activeSearch = searchOverride !== undefined ? searchOverride : search;
        const params = new URLSearchParams();
        if (activeSearch.trim()) params.set('search', activeSearch.trim());
        if (categoryFilter !== 'ALL') params.set('category', categoryFilter);

        const [prodRes, moveRes] = await Promise.all([
          apiFetch<{ products: Product[] }>(`/api/products?${params.toString()}`),
          apiFetch<{ movements: StockMovement[] }>('/api/inventory/movements?limit=150'),
        ]);
        setProducts(prodRes.products);
        setMovements(moveRes.movements);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load inventory');
      } finally {
        setLoading(false);
      }
    },
    [search, categoryFilter]
  );

  useEffect(() => {
    loadInventory();
  }, [categoryFilter]);

  useRealtimeRefresh(realtimeEvent, ['products', 'stock_movements'], () => {
    loadInventory();
  });

  // Live DB suggestions while adding a new product
  useEffect(() => {
    if (!showProductModal || editingProduct) {
      setModalSuggestions([]);
      return;
    }
    const q = formState.name.trim() || formState.sku.trim();
    if (q.length < 2) {
      setModalSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q, limit: '5' });
        const res = await apiFetch<{ suggestions: ProductSuggestion[] }>(
          `/api/products/suggest?${params.toString()}`
        );
        setModalSuggestions(res.suggestions);
      } catch {
        setModalSuggestions([]);
      }
    }, 160);

    return () => window.clearTimeout(timer);
  }, [showProductModal, editingProduct, formState.name, formState.sku]);

  async function resolveFullProduct(suggestion: ProductSuggestion): Promise<Product | null> {
    const local = products.find((p) => p.id === suggestion.id);
    if (local) return local;
    const res = await apiFetch<{ products: Product[] }>(
      `/api/products?search=${encodeURIComponent(suggestion.name)}`
    );
    return res.products.find((p) => p.id === suggestion.id) || null;
  }

  async function openProductDetails(p: Product) {
    setDetailProduct(p);
    setLoadingDetail(true);
    try {
      const res = await apiFetch<{ movements: StockMovement[] }>(`/api/products/${p.id}/movements`);
      setDetailMovements(res.movements);
    } catch {
      setDetailMovements([]);
    } finally {
      setLoadingDetail(false);
    }
  }

  function openNewProductModal() {
    setEditingProduct(null);
    setProductModalError('');
    setModalSuggestions([]);
    setFormState({
      name: '',
      category: 'Pesticide',
      brand: '',
      sku: '',
      unit: 'Bottle',
      pack_size: '',
      batch_no: '',
      expiry_date: '',
      cost_price: '',
      selling_price: '',
      stock_qty: '0',
      low_stock_threshold: '5',
      image_url: '',
    });
    setShowProductModal(true);
  }

  function openEditProductModal(p: Product) {
    setEditingProduct(p);
    setProductModalError('');
    setModalSuggestions([]);
    setFormState({
      name: p.name,
      category: p.category,
      brand: p.brand,
      sku: p.sku,
      unit: p.unit,
      pack_size: p.pack_size,
      batch_no: p.batch_no,
      expiry_date: p.expiry_date,
      cost_price: String(p.cost_price),
      selling_price: String(p.selling_price),
      stock_qty: String(p.stock_qty),
      low_stock_threshold: String(p.low_stock_threshold),
      image_url: p.image_url || '',
    });
    setShowProductModal(true);
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    setProductModalError('');
    try {
      if (editingProduct) {
        await apiFetch(`/api/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: formState.name,
            category: formState.category,
            brand: formState.brand,
            sku: formState.sku,
            unit: formState.unit,
            pack_size: formState.pack_size,
            batch_no: formState.batch_no,
            expiry_date: formState.expiry_date,
            cost_price: Number(formState.cost_price || 0),
            selling_price: Number(formState.selling_price),
            low_stock_threshold: Number(formState.low_stock_threshold || 5),
            image_url: formState.image_url,
          }),
        });
        pushToast({ title: 'Product updated', message: `${formState.name} saved cleanly.` });
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify({
            name: formState.name,
            category: formState.category,
            brand: formState.brand,
            sku: formState.sku,
            unit: formState.unit,
            pack_size: formState.pack_size,
            batch_no: formState.batch_no,
            expiry_date: formState.expiry_date,
            cost_price: Number(formState.cost_price || 0),
            selling_price: Number(formState.selling_price),
            stock_qty: Number(formState.stock_qty || 0),
            low_stock_threshold: Number(formState.low_stock_threshold || 5),
            image_url: formState.image_url,
          }),
        });
        pushToast({ title: 'Product created', message: `${formState.name} added to inventory.` });
      }
      setShowProductModal(false);
      await loadInventory();
    } catch (err) {
      setProductModalError(err instanceof Error ? err.message : 'Failed to save product');
    }
  }

  function openStockModal(p: Product, mode: 'IN' | 'ADJUSTMENT') {
    setStockModalProduct(p);
    setStockMode(mode);
    setStockQty('');
    setStockUnitCost(String(p.cost_price));
    setStockNote('');
  }

  async function handleStockSubmit(e: FormEvent) {
    e.preventDefault();
    if (!stockModalProduct) return;
    setError('');
    try {
      const res = await apiFetch<{ product: Product }>(`/api/products/${stockModalProduct.id}/stock`, {
        method: 'POST',
        body: JSON.stringify({
          movement_type: stockMode,
          quantity: Number(stockQty),
          unit_cost: stockMode === 'IN' ? Number(stockUnitCost || 0) : undefined,
          note: stockNote,
        }),
      });
      pushToast({
        title: stockMode === 'IN' ? 'Stock added' : 'Stock adjusted',
        message: `${res.product.name} is now ${res.product.stock_qty} ${res.product.unit}.`,
      });
      setStockModalProduct(null);
      await loadInventory();
      if (detailProduct?.id === res.product.id) {
        openProductDetails(res.product);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update stock');
    }
  }

  async function confirmDeleteProduct() {
    if (!deleteTarget) return;
    const p = deleteTarget;
    setDeleteTarget(null);
    setError('');
    try {
      await apiFetch(`/api/products/${p.id}`, { method: 'DELETE' });
      pushToast({ title: 'Product removed', message: `${p.name} removed from active inventory.` });
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete product');
    }
  }

  function toggleSort(key: SortKey) {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir(key === 'name' || key === 'category' ? 'asc' : 'desc');
    }
    setPage(1);
  }

  const filteredAndSortedProducts = useMemo(() => {
    const list = products.filter((p) => {
      if (statusFilter === 'out_of_stock') return p.stock_qty <= 0;
      if (statusFilter === 'low_stock')
        return p.stock_qty > 0 && p.stock_qty <= p.low_stock_threshold;
      if (statusFilter === 'in_stock') return p.stock_qty > p.low_stock_threshold;
      return true;
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name) * mult;
      if (sortBy === 'category') return a.category.localeCompare(b.category) * mult;
      if (sortBy === 'stock_qty') return (a.stock_qty - b.stock_qty) * mult;
      if (sortBy === 'selling_price') return (a.selling_price - b.selling_price) * mult;
      if (sortBy === 'value') {
        return (a.stock_qty * a.selling_price - b.stock_qty * b.selling_price) * mult;
      }
      return String(a.updated_at || '').localeCompare(String(b.updated_at || '')) * mult;
    });
  }, [products, statusFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedProducts = filteredAndSortedProducts.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const filteredMovements = useMemo(() => {
    const q = moveSearch.trim().toLowerCase();
    return movements.filter((m) => {
      if (moveTypeFilter !== 'ALL' && m.movement_type !== moveTypeFilter) return false;
      if (moveDateFilter && !String(m.created_at).startsWith(moveDateFilter)) return false;
      if (
        q &&
        !(m.product_name || '').toLowerCase().includes(q) &&
        !(m.supplier_or_note || '').toLowerCase().includes(q) &&
        !String(m.id).includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [movements, moveTypeFilter, moveSearch, moveDateFilter]);

  const summaryCounts = useMemo(() => {
    let inStock = 0;
    let low = 0;
    let out = 0;
    let totalVal = 0;
    for (const p of products) {
      totalVal += p.stock_qty * p.selling_price;
      if (p.stock_qty <= 0) out += 1;
      else if (p.stock_qty <= p.low_stock_threshold) low += 1;
      else inStock += 1;
    }
    return {
      total: products.length,
      inStock,
      low,
      out,
      totalVal: Math.round(totalVal * 100) / 100,
    };
  }, [products]);

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Inventory &amp; Stock Management
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {summaryCounts.total} SKUs • Valuation {formatCurrency(summaryCounts.totalVal)} •{' '}
            {summaryCounts.low} low stock • {summaryCounts.out} out of stock
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="glass-panel rounded-xl p-1 inline-flex gap-1 text-xs">
            <button
              type="button"
              onClick={() => setTab('products')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                tab === 'products'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              Products ({filteredAndSortedProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('movements')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition ${
                tab === 'movements'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-emerald)] border border-[var(--border-accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Activity History ({movements.length})
            </button>
          </div>

          <button
            type="button"
            onClick={openNewProductModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black text-white text-xs font-semibold shadow-sm cursor-pointer transition"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>
      </div>

      {error && (
        <div
          className="px-4 py-3 rounded-xl text-xs font-medium border"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger-border)',
            color: 'var(--status-danger-text)',
          }}
        >
          {error}
        </div>
      )}

      {tab === 'products' ? (
        <>
          {/* Filter & Column Toolbar */}
          <GlassCard className="p-4 flex flex-wrap items-center gap-3">
            <SearchSuggestInput<ProductSuggestion>
              className="flex-1 min-w-[220px]"
              inputClassName="!py-2"
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              fetchSuggestions={fetchProductSuggestions}
              onSelect={(item) => {
                setSearch(item.name);
                loadInventory(item.name);
              }}
              onEnterWithoutSelection={() => loadInventory()}
              getKey={(item) => item.id}
              placeholder="Search product name, brand, SKU, batch..."
              emptyText="No matching products found in database."
              renderItem={(item) => (
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <ProductThumbnail
                      name={item.name}
                      category={item.category}
                      imageUrl={item.image_url}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-xs text-[var(--text-primary)] truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {item.category}
                        {item.brand ? ` • ${item.brand}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-xs">
                    <div className="font-bold text-[var(--accent-emerald)] tabular-nums">
                      {formatCurrency(item.selling_price)}
                    </div>
                    <div className="text-[var(--text-muted)] text-[11px]">
                      {item.stock_qty} {item.unit}
                    </div>
                  </div>
                </div>
              )}
            />

            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by category"
              className="px-3 py-2 rounded-xl glass-select text-xs font-medium"
            >
              <option value="ALL">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as InventoryStatusFilter);
                setPage(1);
              }}
              aria-label="Filter by stock status"
              className="px-3 py-2 rounded-xl glass-select text-xs font-medium"
            >
              <option value="all">All Statuses</option>
              <option value="in_stock">In Stock ({summaryCounts.inStock})</option>
              <option value="low_stock">Low Stock ({summaryCounts.low})</option>
              <option value="out_of_stock">Out of Stock ({summaryCounts.out})</option>
            </select>

            {/* Column Visibility Toggle */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowColsMenu((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                <Columns3 className="w-3.5 h-3.5" />
                Columns
              </button>
              {showColsMenu && (
                <div className="absolute right-0 mt-1.5 w-48 glass-panel-elevated bg-[var(--bg-popover)] rounded-xl p-2 z-20 space-y-1 text-xs">
                  {(
                    [
                      ['id', 'Product ID'],
                      ['batchExpiry', 'Batch & Expiry'],
                      ['cost', 'Cost Price'],
                      ['value', 'Inventory Value'],
                      ['updatedAt', 'Last Updated'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-glass-hover)] cursor-pointer text-[var(--text-primary)]"
                    >
                      <input
                        type="checkbox"
                        checked={visibleCols[key]}
                        onChange={(e) =>
                          setVisibleCols((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="accent-[#00A86B]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => loadInventory()}
              className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] hover:border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              Refresh
            </button>
          </GlassCard>

          {/* Enterprise Data Table */}
          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs density-table">
                <thead className="bg-[var(--bg-glass-hover)] text-[var(--text-muted)] text-[11px] uppercase border-b border-[var(--border-subtle)]">
                  <tr>
                    {visibleCols.id && <th className="px-4 py-3 text-left w-16">ID</th>}
                    <th className="px-4 py-3 text-left">
                      <button
                        type="button"
                        onClick={() => toggleSort('name')}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer uppercase"
                      >
                        Product <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3 text-left">
                      <button
                        type="button"
                        onClick={() => toggleSort('category')}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer uppercase"
                      >
                        Category <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    {visibleCols.batchExpiry && (
                      <th className="px-4 py-3 text-left">Batch / Expiry</th>
                    )}
                    {visibleCols.cost && <th className="px-4 py-3 text-right">Cost</th>}
                    <th className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('selling_price')}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer uppercase"
                      >
                        Price <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort('stock_qty')}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer uppercase"
                      >
                        Qty <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    {visibleCols.value && (
                      <th className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort('value')}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer uppercase"
                        >
                          Value <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                    )}
                    <th className="px-4 py-3 text-left">Status</th>
                    {visibleCols.updatedAt && (
                      <th className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort('updated_at')}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer uppercase"
                        >
                          Updated <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                    )}
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {loading ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-10 text-center text-[var(--text-muted)]">
                        Loading inventory...
                      </td>
                    </tr>
                  ) : paginatedProducts.length === 0 ? (
                    <tr>
                      <td colSpan={11}>
                        <EmptyState
                          icon={<Package className="w-5 h-5" />}
                          title="No matching products"
                          description="Adjust your search term, category, or stock status filter."
                        />
                      </td>
                    </tr>
                  ) : (
                    paginatedProducts.map((p) => {
                      const isOut = p.stock_qty <= 0;
                      const isLow = !isOut && p.stock_qty <= p.low_stock_threshold;
                      const invVal = Math.round(p.stock_qty * p.selling_price * 100) / 100;
                      return (
                        <tr
                          key={p.id}
                          className="hover:bg-[var(--bg-glass-hover)] transition"
                        >
                          {visibleCols.id && (
                            <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-muted)]">
                              #{p.id}
                            </td>
                          )}
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <ProductThumbnail
                                name={p.name}
                                category={p.category}
                                imageUrl={p.image_url}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => openProductDetails(p)}
                                  className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent-emerald)] text-left cursor-pointer"
                                >
                                  {p.name}
                                </button>
                                <div className="text-[11px] text-[var(--text-muted)] truncate">
                                  {[p.brand, p.pack_size, p.sku].filter(Boolean).join(' • ') ||
                                    p.unit}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge tone="neutral" label={p.category} />
                          </td>
                          {visibleCols.batchExpiry && (
                            <td className="px-4 py-3 text-[11px] text-[var(--text-secondary)]">
                              <div>{p.batch_no ? `Batch: ${p.batch_no}` : '—'}</div>
                              {p.expiry_date && (
                                <div className="text-[var(--text-muted)]">
                                  Exp: {p.expiry_date}
                                </div>
                              )}
                            </td>
                          )}
                          {visibleCols.cost && (
                            <td className="px-4 py-3 text-right tabular-nums text-[var(--text-secondary)]">
                              {formatCurrency(p.cost_price)}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right tabular-nums">
                            <div className="font-bold text-[var(--accent-emerald)]">
                              {formatCurrency(p.selling_price)}
                            </div>
                            <span className="text-[10px] text-[var(--text-muted)]">
                              per {p.unit}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                            {p.stock_qty} {p.unit}
                          </td>
                          {visibleCols.value && (
                            <td className="px-4 py-3 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                              {formatCurrency(invVal)}
                            </td>
                          )}
                          <td className="px-4 py-3">
                            {isOut ? (
                              <StatusBadge tone="danger" label="Out of Stock" />
                            ) : isLow ? (
                              <StatusBadge tone="warning" label="Low Stock" />
                            ) : (
                              <StatusBadge tone="success" label="In Stock" />
                            )}
                          </td>
                          {visibleCols.updatedAt && (
                            <td className="px-4 py-3 text-right text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                              {formatDateTime(p.updated_at)}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openStockModal(p, 'IN')}
                                title="Stock In (Restock)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-hover)] text-[var(--accent-emerald)] border border-[var(--border-accent)] text-[11px] font-semibold cursor-pointer"
                              >
                                <PackagePlus className="w-3.5 h-3.5" />
                                In
                              </button>
                              <button
                                type="button"
                                onClick={() => openProductDetails(p)}
                                title="View Product Details & History"
                                className="p-1.5 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openStockModal(p, 'ADJUSTMENT')}
                                title="Manual Stock Adjustment"
                                className="p-1.5 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditProductModal(p)}
                                title="Edit Product / Fixed Price"
                                className="p-1.5 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(p)}
                                title="Delete / Archive Product"
                                className="p-1.5 rounded-lg hover:bg-[var(--status-danger-bg)] text-[var(--text-muted)] hover:text-[var(--status-danger-text)] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
              <div className="flex items-center gap-2">
                <span>Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  aria-label="Rows per page"
                  className="px-2 py-1 rounded-lg glass-select text-xs"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
                <span className="text-[var(--text-muted)] ml-2">
                  Showing {filteredAndSortedProducts.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
                  {Math.min(safePage * pageSize, filteredAndSortedProducts.length)} of{' '}
                  {filteredAndSortedProducts.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] disabled:opacity-40 hover:bg-[var(--bg-glass-hover)] cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono text-[11px]">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-[var(--border-subtle)] disabled:opacity-40 hover:bg-[var(--bg-glass-hover)] cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </GlassCard>
        </>
      ) : (
        /* Activity & Stock Movements Ledger */
        <GlassCard className="overflow-hidden">
          <div className="p-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-sm text-[var(--text-primary)]">
                Activity &amp; Stock Movement History
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Immutable audit log of every Stock-In, Sale Deduction, and Manual Adjustment.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={moveSearch}
                onChange={(e) => setMoveSearch(e.target.value)}
                placeholder="Search ID, product, or note..."
                className="px-3 py-1.5 rounded-xl glass-input text-xs w-48"
              />
              <select
                value={moveTypeFilter}
                onChange={(e) =>
                  setMoveTypeFilter(e.target.value as 'ALL' | 'IN' | 'OUT' | 'ADJUSTMENT')
                }
                aria-label="Filter movement type"
                className="px-3 py-1.5 rounded-xl glass-select text-xs"
              >
                <option value="ALL">All Types</option>
                <option value="IN">Stock In (+IN)</option>
                <option value="OUT">Sale Deduction (OUT)</option>
                <option value="ADJUSTMENT">Manual Adjustment</option>
              </select>
              <input
                type="date"
                value={moveDateFilter}
                onChange={(e) => setMoveDateFilter(e.target.value)}
                aria-label="Filter movement date"
                className="px-3 py-1.5 rounded-xl glass-input text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs density-table">
              <thead className="bg-[var(--bg-glass-hover)] text-[var(--text-muted)] text-[11px] uppercase border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="px-4 py-3 text-left">ID</th>
                  <th className="px-4 py-3 text-left">Operation</th>
                  <th className="px-4 py-3 text-left">Product</th>
                  <th className="px-4 py-3 text-right">Qty Change</th>
                  <th className="px-4 py-3 text-right">Prev Est.</th>
                  <th className="px-4 py-3 text-right">Updated Qty</th>
                  <th className="px-4 py-3 text-left">Reference / Note</th>
                  <th className="px-4 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredMovements.length === 0 ? (
                  <tr>
                    <td colSpan={8}>
                      <EmptyState
                        icon={<History className="w-5 h-5" />}
                        title="No matching stock movements"
                        description="Try clearing the operation type or date filter."
                      />
                    </td>
                  </tr>
                ) : (
                  filteredMovements.map((m) => {
                    const prevQty = Math.round((m.qty_after - m.qty_change) * 100) / 100;
                    return (
                      <tr key={m.id} className="hover:bg-[var(--bg-glass-hover)] transition">
                        <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-muted)]">
                          #{m.id}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={
                              m.movement_type === 'IN'
                                ? 'success'
                                : m.movement_type === 'OUT'
                                  ? 'warning'
                                  : 'info'
                            }
                            label={m.movement_type}
                            icon={
                              m.movement_type === 'IN' ? (
                                <ArrowDownCircle className="w-3 h-3" />
                              ) : (
                                <ArrowUpCircle className="w-3 h-3" />
                              )
                            }
                          />
                        </td>
                        <td className="px-4 py-3 font-semibold text-[var(--text-primary)]">
                          {m.product_name}
                        </td>
                        <td
                          className="px-4 py-3 text-right font-bold tabular-nums"
                          style={{
                            color:
                              m.qty_change > 0
                                ? 'var(--status-success-text)'
                                : 'var(--status-danger-text)',
                          }}
                        >
                          {m.qty_change > 0 ? `+${m.qty_change}` : m.qty_change} {m.unit}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-[var(--text-muted)]">
                          {prevQty} {m.unit}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-[var(--text-primary)]">
                          {m.qty_after} {m.unit}
                        </td>
                        <td className="px-4 py-3 text-[var(--text-secondary)]">
                          {m.supplier_or_note}
                        </td>
                        <td className="px-4 py-3 text-right text-[var(--text-muted)] whitespace-nowrap">
                          {formatDateTime(m.created_at)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {/* Product Details & Movement History Modal */}
      {detailProduct && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailProduct(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="glass-panel-elevated rounded-2xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <ProductThumbnail
                  name={detailProduct.name}
                  category={detailProduct.category}
                  imageUrl={detailProduct.image_url}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      #{detailProduct.id}
                    </span>
                    <StatusBadge
                      tone={
                        detailProduct.stock_qty <= 0
                          ? 'danger'
                          : detailProduct.stock_qty <= detailProduct.low_stock_threshold
                            ? 'warning'
                            : 'success'
                      }
                      label={
                        detailProduct.stock_qty <= 0
                          ? 'Out of Stock'
                          : detailProduct.stock_qty <= detailProduct.low_stock_threshold
                            ? 'Low Stock'
                            : 'In Stock'
                      }
                    />
                  </div>
                  <h3 className="text-lg font-bold text-[var(--text-primary)] mt-1">
                    {detailProduct.name}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {[detailProduct.category, detailProduct.brand, detailProduct.pack_size, detailProduct.sku]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                className="p-1.5 rounded-xl hover:bg-[var(--bg-glass-hover)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="glass-panel rounded-xl p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Current Qty</div>
                <div className="text-base font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                  {detailProduct.stock_qty} {detailProduct.unit}
                </div>
              </div>
              <div className="glass-panel rounded-xl p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Selling Price</div>
                <div className="text-base font-bold text-[var(--accent-emerald)] mt-0.5 tabular-nums">
                  {formatCurrency(detailProduct.selling_price)}
                </div>
              </div>
              <div className="glass-panel rounded-xl p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Cost Price</div>
                <div className="text-base font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                  {formatCurrency(detailProduct.cost_price)}
                </div>
              </div>
              <div className="glass-panel rounded-xl p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Batch / Exp</div>
                <div className="text-xs font-semibold text-[var(--text-primary)] mt-1">
                  {detailProduct.batch_no || '—'}
                </div>
                {detailProduct.expiry_date && (
                  <div className="text-[10px] text-[var(--status-warn-text)]">
                    {detailProduct.expiry_date}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openStockModal(detailProduct, 'IN')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black text-white text-xs font-semibold cursor-pointer"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                Restock (+In)
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = detailProduct;
                  setDetailProduct(null);
                  openEditProductModal(p);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-strong)] hover:bg-[var(--bg-glass-hover)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Product
              </button>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--text-muted)] mb-2">
                Product Stock History
              </h4>
              {loadingDetail ? (
                <div className="text-xs text-[var(--text-muted)] py-4">Loading history...</div>
              ) : detailMovements.length === 0 ? (
                <div className="text-xs text-[var(--text-muted)] py-4 border border-dashed border-[var(--border-subtle)] rounded-xl text-center">
                  No movements recorded yet for this product.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl max-h-56 overflow-y-auto">
                  {detailMovements.map((m) => (
                    <div key={m.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {m.movement_type}
                        </span>
                        <span className="text-[var(--text-muted)] ml-2">
                          {m.supplier_or_note}
                        </span>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {formatDateTime(m.created_at)}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div
                          className="font-bold"
                          style={{
                            color:
                              m.qty_change > 0
                                ? 'var(--status-success-text)'
                                : 'var(--status-danger-text)',
                          }}
                        >
                          {m.qty_change > 0 ? `+${m.qty_change}` : m.qty_change}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          After: {m.qty_after}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {showProductModal && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="glass-panel-elevated rounded-2xl max-w-2xl w-full p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4 border-b border-[var(--border-subtle)] pb-3">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
                {editingProduct ? 'Edit Product & Fixed Selling Price' : 'Add New Agro Product'}
              </h3>
              <button
                type="button"
                onClick={() => setShowProductModal(false)}
                className="p-1 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {productModalError && (
              <div
                className="mb-4 px-3.5 py-2.5 rounded-xl text-xs font-medium border"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  borderColor: 'var(--status-danger-border)',
                  color: 'var(--status-danger-text)',
                }}
              >
                {productModalError}
              </div>
            )}
            <form onSubmit={handleSaveProduct} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                  placeholder="e.g. Confidor Super (Imidacloprid)"
                />
                {!editingProduct && modalSuggestions.length > 0 && (
                  <div
                    className="mt-2 rounded-xl p-3 space-y-2 border"
                    style={{
                      backgroundColor: 'var(--status-warn-bg)',
                      borderColor: 'var(--status-warn-border)',
                    }}
                  >
                    <div className="text-xs font-semibold text-[var(--status-warn-text)]">
                      Similar products already in inventory — restock or edit instead of creating a duplicate:
                    </div>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {modalSuggestions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 border border-[var(--border-subtle)] bg-[var(--bg-charcoal)]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ProductThumbnail
                              name={s.name}
                              category={s.category}
                              imageUrl={s.image_url}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                {s.name}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {[s.category, s.brand, s.pack_size].filter(Boolean).join(' • ')} •{' '}
                                <span className="font-semibold text-[var(--accent-emerald)]">
                                  {formatCurrency(s.selling_price)}
                                </span>{' '}
                                • Stock: {s.stock_qty} {s.unit}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                const resolved = await resolveFullProduct(s);
                                if (resolved) {
                                  setShowProductModal(false);
                                  openStockModal(resolved, 'IN');
                                }
                              }}
                              className="px-2.5 py-1 rounded-md bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Restock (+ In)
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const resolved = await resolveFullProduct(s);
                                if (resolved) openEditProductModal(resolved);
                              }}
                              className="px-2 py-1 rounded-md border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-[var(--text-primary)] text-[11px] font-semibold cursor-pointer"
                            >
                              Edit
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Category *
                </label>
                <select
                  value={formState.category}
                  onChange={(e) =>
                    setFormState({ ...formState, category: e.target.value as ProductCategory })
                  }
                  className="w-full px-3 py-2 rounded-xl glass-select text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Brand / Company
                </label>
                <input
                  type="text"
                  value={formState.brand}
                  onChange={(e) => setFormState({ ...formState, brand: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                  placeholder="e.g. Bayer, IFFCO, Syngenta"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Unit *
                </label>
                <select
                  value={formState.unit}
                  onChange={(e) => setFormState({ ...formState, unit: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-select text-sm"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Pack Size
                </label>
                <input
                  type="text"
                  value={formState.pack_size}
                  onChange={(e) => setFormState({ ...formState, pack_size: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                  placeholder="e.g. 250 ml, 50 Kg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--accent-emerald)] mb-1">
                  Fixed Selling Price (₹) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="any"
                  value={formState.selling_price}
                  onChange={(e) => setFormState({ ...formState, selling_price: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm font-semibold border-[var(--border-accent)]"
                  placeholder="Default billing rate"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Purchase / Cost Price (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={formState.cost_price}
                  onChange={(e) => setFormState({ ...formState, cost_price: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                  placeholder="0"
                />
              </div>

              {!editingProduct && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Opening Stock Qty
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formState.stock_qty}
                    onChange={(e) => setFormState({ ...formState, stock_qty: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Low Stock Alert Level
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={formState.low_stock_threshold}
                  onChange={(e) =>
                    setFormState({ ...formState, low_stock_threshold: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Batch No.
                </label>
                <input
                  type="text"
                  value={formState.batch_no}
                  onChange={(e) => setFormState({ ...formState, batch_no: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Expiry Date
                </label>
                <input
                  type="date"
                  value={formState.expiry_date}
                  onChange={(e) => setFormState({ ...formState, expiry_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  SKU / Code
                </label>
                <input
                  type="text"
                  value={formState.sku}
                  onChange={(e) => setFormState({ ...formState, sku: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Product Image (Supabase Storage upload or URL)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <ProductThumbnail
                    name={formState.name || 'Preview'}
                    category={formState.category}
                    imageUrl={formState.image_url}
                    size="md"
                  />
                  <input
                    type="url"
                    value={formState.image_url}
                    onChange={(e) => setFormState({ ...formState, image_url: e.target.value })}
                    className="flex-1 min-w-[180px] px-3 py-2 rounded-xl glass-input text-sm"
                    placeholder="https://... (leave empty for category placeholder)"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-glass-hover)] hover:border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingImage ? 'Uploading...' : 'Upload'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setError('');
                        setUploadingImage(true);
                        try {
                          const dataBase64 = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve(String(reader.result || ''));
                            reader.onerror = () => reject(new Error('Failed to read image file'));
                            reader.readAsDataURL(file);
                          });
                          const res = await apiFetch<{ url: string }>('/api/products/upload-image', {
                            method: 'POST',
                            body: JSON.stringify({
                              filename: file.name,
                              contentType: file.type,
                              dataBase64,
                            }),
                          });
                          setFormState((prev) => ({ ...prev, image_url: res.url }));
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Image upload failed');
                        } finally {
                          setUploadingImage(false);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black text-white text-xs font-semibold cursor-pointer"
                >
                  {editingProduct ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock In / Adjustment Modal */}
      {stockModalProduct && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="glass-panel-elevated rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {stockMode === 'IN' ? 'Stock In (Restock)' : 'Manual Stock Adjustment'}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {stockModalProduct.name} • Current: {stockModalProduct.stock_qty}{' '}
                  {stockModalProduct.unit}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStockModalProduct(null)}
                className="p-1 rounded-lg hover:bg-[var(--bg-glass-hover)] text-[var(--text-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleStockSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  {stockMode === 'IN'
                    ? `Quantity Added (${stockModalProduct.unit}) *`
                    : `Quantity Change (+/- ${stockModalProduct.unit}) *`}
                </label>
                <input
                  type="number"
                  required
                  step="any"
                  min={stockMode === 'IN' ? '0.01' : undefined}
                  value={stockQty}
                  onChange={(e) => setStockQty(e.target.value)}
                  placeholder={stockMode === 'IN' ? 'e.g. 20' : 'e.g. -2 for damaged'}
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                />
              </div>

              {stockMode === 'IN' && (
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                    Purchase Cost per {stockModalProduct.unit} (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={stockUnitCost}
                    onChange={(e) => setStockUnitCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  {stockMode === 'IN' ? 'Supplier / Invoice Note' : 'Reason for Adjustment'}
                </label>
                <input
                  type="text"
                  value={stockNote}
                  onChange={(e) => setStockNote(e.target.value)}
                  placeholder={
                    stockMode === 'IN'
                      ? 'e.g. Received from Agro Distributors'
                      : 'e.g. Damaged bottle / count correction'
                  }
                  className="w-full px-3 py-2 rounded-xl glass-input text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStockModalProduct(null)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-glass-hover)] text-xs font-semibold text-[var(--text-secondary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm &amp; Update Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Remove Product from Active Inventory"
        message={
          deleteTarget
            ? `Remove "${deleteTarget.name}" from active inventory? If this product has sales history, it will be safely archived.`
            : ''
        }
        confirmLabel="Remove Product"
        tone="danger"
        onConfirm={confirmDeleteProduct}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
