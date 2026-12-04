import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Edit3,
  History,
  PackagePlus,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTime } from '../api';
import type { Product, ProductCategory, ProductSuggestion, StockMovement } from '../types';
import { ProductThumbnail } from './ProductThumbnail';
import { SearchSuggestInput } from './SearchSuggestInput';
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

export function InventoryView({ realtimeEvent }: InventoryViewProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [tab, setTab] = useState<'products' | 'movements'>('products');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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

  async function loadInventory(searchOverride?: string) {
    setLoading(true);
    try {
      const activeSearch = searchOverride !== undefined ? searchOverride : search;
      const params = new URLSearchParams();
      if (activeSearch.trim()) params.set('search', activeSearch.trim());
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
      if (lowStockOnly) params.set('lowStock', '1');

      const [prodRes, moveRes] = await Promise.all([
        apiFetch<{ products: Product[] }>(`/api/products?${params.toString()}`),
        apiFetch<{ movements: StockMovement[] }>('/api/inventory/movements?limit=100'),
      ]);
      setProducts(prodRes.products);
      setMovements(moveRes.movements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInventory();
  }, [categoryFilter, lowStockOnly]);

  useRealtimeRefresh(realtimeEvent, ['products', 'stock_movements'], () => {
    loadInventory();
  });

  // Live DB suggestions while adding a new product (prevent duplicates & offer quick Restock/Edit)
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
      await apiFetch(`/api/products/${stockModalProduct.id}/stock`, {
        method: 'POST',
        body: JSON.stringify({
          movement_type: stockMode,
          quantity: Number(stockQty),
          unit_cost: stockMode === 'IN' ? Number(stockUnitCost || 0) : undefined,
          note: stockNote,
        }),
      });
      setStockModalProduct(null);
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update stock');
    }
  }

  async function handleDeleteProduct(p: Product) {
    if (!window.confirm(`Remove "${p.name}" from active inventory?`)) return;
    setError('');
    try {
      await apiFetch(`/api/products/${p.id}`, { method: 'DELETE' });
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete product');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Inventory Management (In &amp; Out)</h1>
          <p className="text-sm text-stone-500">
            Manage pesticides, insecticides &amp; fertilizers, fix default selling prices, and track every stock movement.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab(tab === 'products' ? 'movements' : 'products')}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-sm font-medium text-stone-700 cursor-pointer"
          >
            <History className="w-4 h-4" />
            {tab === 'products' ? 'Stock In/Out Ledger' : 'Products List'}
          </button>
          <button
            onClick={openNewProductModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      {tab === 'products' ? (
        <>
          <div className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-wrap items-center gap-3 shadow-xs">
            <SearchSuggestInput<ProductSuggestion>
              className="flex-1 min-w-[220px]"
              inputClassName="!py-2"
              value={search}
              onChange={setSearch}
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
                      <div className="font-semibold text-sm text-stone-900 truncate">{item.name}</div>
                      <div className="text-xs text-stone-500 truncate">
                        {item.category}
                        {item.brand ? ` • ${item.brand}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-xs">
                    <div className="font-bold text-emerald-800">
                      {formatCurrency(item.selling_price)}
                    </div>
                    <div className="text-stone-500">
                      {item.stock_qty} {item.unit}
                    </div>
                  </div>
                </div>
              )}
            />

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
            >
              <option value="ALL">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 text-sm text-stone-700 cursor-pointer select-none px-2">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => setLowStockOnly(e.target.checked)}
                className="rounded border-stone-300 text-emerald-700"
              />
              Low Stock Only
            </label>

            <button
              onClick={() => loadInventory()}
              className="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-sm font-medium text-stone-700 cursor-pointer"
            >
              Search
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Product</th>
                    <th className="px-4 py-3 text-left">Category</th>
                    <th className="px-4 py-3 text-left">Batch / Expiry</th>
                    <th className="px-4 py-3 text-right">Cost</th>
                    <th className="px-4 py-3 text-right">Fixed Sell Price</th>
                    <th className="px-4 py-3 text-right">In Stock</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                        Loading inventory...
                      </td>
                    </tr>
                  ) : products.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                        No products match your filter.
                      </td>
                    </tr>
                  ) : (
                    products.map((p) => {
                      const isLow = p.stock_qty <= p.low_stock_threshold;
                      return (
                        <tr key={p.id} className="hover:bg-stone-50">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <ProductThumbnail
                                name={p.name}
                                category={p.category}
                                imageUrl={p.image_url}
                                size="sm"
                              />
                              <div>
                                <div className="font-semibold text-stone-900">{p.name}</div>
                                <div className="text-xs text-stone-500">
                                  {[p.brand, p.pack_size, p.sku].filter(Boolean).join(' • ') || p.unit}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
                              {p.category}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-stone-600">
                            <div>{p.batch_no ? `Batch: ${p.batch_no}` : '—'}</div>
                            {p.expiry_date && <div className="text-stone-400">Exp: {p.expiry_date}</div>}
                          </td>
                          <td className="px-4 py-3 text-right text-stone-600">
                            {formatCurrency(p.cost_price)}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-emerald-800">
                            {formatCurrency(p.selling_price)}
                            <span className="text-[11px] font-normal text-stone-400 block">
                              per {p.unit}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold ${
                                p.stock_qty <= 0
                                  ? 'bg-red-100 text-red-700'
                                  : isLow
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-50 text-emerald-800'
                              }`}
                            >
                              {p.stock_qty} {p.unit}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => openStockModal(p, 'IN')}
                                title="Stock In (Restock)"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer"
                              >
                                <PackagePlus className="w-3.5 h-3.5" />
                                In
                              </button>
                              <button
                                onClick={() => openStockModal(p, 'ADJUSTMENT')}
                                title="Adjust Stock (damage/correction)"
                                className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-600 cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => openEditProductModal(p)}
                                title="Edit Product / Fixed Price"
                                className="p-1.5 rounded-lg hover:bg-stone-200 text-stone-600 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteProduct(p)}
                                title="Delete / Archive"
                                className="p-1.5 rounded-lg hover:bg-red-50 text-stone-400 hover:text-red-600 cursor-pointer"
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
          </div>
        </>
      ) : (
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-stone-200">
            <h2 className="font-semibold text-stone-900">Recent Stock In &amp; Out Ledger</h2>
            <p className="text-xs text-stone-500">
              Every restock (IN), sale deduction (OUT), and manual adjustment is recorded automatically.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Type</th>
                  <th className="px-4 py-3 text-left">Product</th>
                  <th className="px-4 py-3 text-right">Qty Change</th>
                  <th className="px-4 py-3 text-right">Stock After</th>
                  <th className="px-4 py-3 text-left">Reference / Note</th>
                  <th className="px-4 py-3 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {movements.map((m) => (
                  <tr key={m.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          m.movement_type === 'IN'
                            ? 'bg-emerald-50 text-emerald-700'
                            : m.movement_type === 'OUT'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-stone-100 text-stone-700'
                        }`}
                      >
                        {m.movement_type === 'IN' ? (
                          <ArrowDownCircle className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowUpCircle className="w-3.5 h-3.5" />
                        )}
                        {m.movement_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-stone-900">{m.product_name}</td>
                    <td
                      className={`px-4 py-3 text-right font-semibold ${
                        m.qty_change > 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {m.qty_change > 0 ? `+${m.qty_change}` : m.qty_change} {m.unit}
                    </td>
                    <td className="px-4 py-3 text-right text-stone-700">
                      {m.qty_after} {m.unit}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600">{m.supplier_or_note}</td>
                    <td className="px-4 py-3 text-right text-xs text-stone-500">
                      {formatDateTime(m.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-2xl w-full p-6 max-h-[92vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-stone-900 mb-4">
              {editingProduct ? 'Edit Product & Fixed Selling Price' : 'Add New Agro Product'}
            </h3>
            {productModalError && (
              <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-3.5 py-2.5 rounded-xl text-sm">
                {productModalError}
              </div>
            )}
            <form onSubmit={handleSaveProduct} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="e.g. Confidor Super (Imidacloprid)"
                />
                {!editingProduct && modalSuggestions.length > 0 && (
                  <div className="mt-2 bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
                    <div className="text-xs font-semibold text-amber-900">
                      Similar products already in inventory — restock or edit instead of creating a duplicate:
                    </div>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {modalSuggestions.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-2 border border-amber-200"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ProductThumbnail
                                name={s.name}
                                category={s.category}
                                imageUrl={s.image_url}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-stone-900 truncate">
                                  {s.name}
                                </div>
                                <div className="text-[11px] text-stone-500 truncate">
                                  {[s.category, s.brand, s.pack_size].filter(Boolean).join(' • ')} •{' '}
                                  <span className="font-semibold text-emerald-800">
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
                                className="px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Restock (+ In)
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const resolved = await resolveFullProduct(s);
                                  if (resolved) openEditProductModal(resolved);
                                }}
                                className="px-2 py-1 rounded-md border border-stone-300 bg-stone-50 hover:bg-stone-100 text-stone-700 text-[11px] font-semibold cursor-pointer"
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
                <label className="block text-xs font-semibold text-stone-700 mb-1">Category *</label>
                <select
                  value={formState.category}
                  onChange={(e) =>
                    setFormState({ ...formState, category: e.target.value as ProductCategory })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Brand / Company
                </label>
                <input
                  type="text"
                  value={formState.brand}
                  onChange={(e) => setFormState({ ...formState, brand: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="e.g. Bayer, IFFCO, Syngenta"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Unit *</label>
                <select
                  value={formState.unit}
                  onChange={(e) => setFormState({ ...formState, unit: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Pack Size</label>
                <input
                  type="text"
                  value={formState.pack_size}
                  onChange={(e) => setFormState({ ...formState, pack_size: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="e.g. 250 ml, 50 Kg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Fixed Selling Price (₹) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="any"
                  value={formState.selling_price}
                  onChange={(e) => setFormState({ ...formState, selling_price: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-emerald-400 bg-emerald-50/40 text-sm font-semibold"
                  placeholder="Default billing rate"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Purchase / Cost Price (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={formState.cost_price}
                  onChange={(e) => setFormState({ ...formState, cost_price: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  placeholder="0"
                />
              </div>

              {!editingProduct && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Opening Stock Qty
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formState.stock_qty}
                    onChange={(e) => setFormState({ ...formState, stock_qty: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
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
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Batch No.</label>
                <input
                  type="text"
                  value={formState.batch_no}
                  onChange={(e) => setFormState({ ...formState, batch_no: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Expiry Date
                </label>
                <input
                  type="date"
                  value={formState.expiry_date}
                  onChange={(e) => setFormState({ ...formState, expiry_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">SKU / Code</label>
                <input
                  type="text"
                  value={formState.sku}
                  onChange={(e) => setFormState({ ...formState, sku: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Product Image (upload to Supabase Storage or paste URL — placeholder shown if blank)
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
                    className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-stone-300 text-sm"
                    placeholder="https://... (leave empty for category placeholder)"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-300 bg-stone-50 hover:bg-stone-100 text-xs font-semibold text-stone-700 cursor-pointer">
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

              <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-sm font-medium text-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-stone-900">
                {stockMode === 'IN' ? 'Stock In (Restock)' : 'Manual Stock Adjustment'}
              </h3>
              <p className="text-sm text-stone-500">
                {stockModalProduct.name} • Current: {stockModalProduct.stock_qty}{' '}
                {stockModalProduct.unit}
              </p>
            </div>
            <form onSubmit={handleStockSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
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
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              {stockMode === 'IN' && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Purchase Cost per {stockModalProduct.unit} (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={stockUnitCost}
                    onChange={(e) => setStockUnitCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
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
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStockModalProduct(null)}
                  className="px-4 py-2 rounded-xl border border-stone-300 text-sm font-medium text-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  Update Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
