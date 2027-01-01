/* =========================================================
 * MÓDULO DE PRODUCTOS E INVENTARIO (CRUD + ZEBRA DS22)
 * - Escaneo rápido con Zebra DS22 para buscar o crear.
 * - Mantenedor integrado de Categorías (Crear / Renombrar / Eliminar).
 * - Visor de Kardex por producto (entradas, salidas y saldos).
 * ========================================================= */
import { useEffect, useMemo, useState } from 'react'
import type { SyntheticEvent } from 'react'
import {
  Plus,
  Search,
  Edit2,
  ScanBarcode,
  AlertTriangle,
  X,
  CheckCircle2,
  Package,
  Tag,
  History,
  Trash2,
  Save,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useBarcodeScanner } from '../hooks/useBarcodeScanner'
import type {
  Category,
  InventoryMovement,
  InventoryMovementType,
  Product,
  UnitType,
} from '../types/database'

interface ProductFormState {
  barcode: string
  sku: string
  name: string
  category_id: string
  unit_type: UnitType
  cost_price: string
  sale_price: string
  stock: string
  min_stock: string
  expiration_date: string
  is_active: boolean
}

const EMPTY_FORM: ProductFormState = {
  barcode: '',
  sku: '',
  name: '',
  category_id: '',
  unit_type: 'unit',
  cost_price: '0',
  sale_price: '',
  stock: '0',
  min_stock: '5',
  expiration_date: '',
  is_active: true,
}

const UNIT_LABELS: Record<UnitType, string> = {
  unit: 'Unidad',
  weight: 'Peso (Kg)',
  pack: 'Paquete',
}

const MOVEMENT_LABELS: Record<InventoryMovementType, { label: string; color: string }> = {
  sale: { label: 'Venta', color: 'text-red-400 bg-red-500/10 border-red-500/30' },
  purchase: { label: 'Compra', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' },
  adjustment: { label: 'Ajuste', color: 'text-sky-400 bg-sky-500/10 border-sky-500/30' },
  waste: { label: 'Merma', color: 'text-amber-400 bg-amber-500/10 border-amber-500/30' },
  void_sale: { label: 'Anulación', color: 'text-purple-400 bg-purple-500/10 border-purple-500/30' },
}

const sanitizeCode = (value: string) => value.replace(/[\x00-\x1F\x7F]/g, '').trim()

export function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)

  // Filtros
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [onlyLowStock, setOnlyLowStock] = useState(false)

  // Modal de creación / edición de producto
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  // Modal de Mantenedor de Categorías
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [editingCatId, setEditingCatId] = useState<string | null>(null)
  const [editingCatName, setEditingCatName] = useState('')
  const [catError, setCatError] = useState<string | null>(null)

  // Modal de Visor de Kardex
  const [kardexProduct, setKardexProduct] = useState<Product | null>(null)
  const [kardexMovements, setKardexMovements] = useState<InventoryMovement[]>([])
  const [loadingKardex, setLoadingKardex] = useState(false)

  /* ---------------------------------------------------------
   * Cargar productos y categorías desde Supabase
   * --------------------------------------------------------- */
  const fetchData = async () => {
    setLoading(true)
    const [prodRes, catRes] = await Promise.all([
      supabase.from('products').select('*').order('name'),
      supabase.from('categories').select('*').order('name'),
    ])

    if (prodRes.data) setProducts(prodRes.data as Product[])
    if (catRes.data) setCategories(catRes.data as Category[])
    setLoading(false)
  }

  useEffect(() => {
    fetchData()
  }, [])

  const showToast = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(null), 3500)
  }

  /* ---------------------------------------------------------
   * Abrir modales de Producto y Kardex
   * --------------------------------------------------------- */
  const openCreateModal = (prefilledBarcode = '') => {
    setEditingProduct(null)
    setFormError(null)
    setForm({
      ...EMPTY_FORM,
      barcode: prefilledBarcode,
    })
    setIsModalOpen(true)
  }

  const openEditModal = (product: Product) => {
    setEditingProduct(product)
    setFormError(null)
    setForm({
      barcode: product.barcode ?? '',
      sku: product.sku ?? '',
      name: product.name,
      category_id: product.category_id ?? '',
      unit_type: product.unit_type,
      cost_price: String(product.cost_price),
      sale_price: String(product.sale_price),
      stock: String(product.stock),
      min_stock: String(product.min_stock),
      expiration_date: product.expiration_date ?? '',
      is_active: product.is_active,
    })
    setIsModalOpen(true)
  }

  const openKardexModal = async (product: Product) => {
    setKardexProduct(product)
    setLoadingKardex(true)
    const { data } = await supabase
      .from('inventory_movements')
      .select('*')
      .eq('product_id', product.id)
      .order('created_at', { ascending: false })
      .limit(50)

    setKardexMovements((data as InventoryMovement[]) ?? [])
    setLoadingKardex(false)
  }

  /* ---------------------------------------------------------
   * Integración Zebra DS22 en Inventario
   * --------------------------------------------------------- */
  useBarcodeScanner({
    enabled: !isModalOpen && !isCategoryModalOpen && !kardexProduct,
    onScan: (rawCode) => {
      const cleanCode = sanitizeCode(rawCode)
      const existing = products.find(
        (p) => p.barcode === cleanCode || p.sku === cleanCode
      )

      if (existing) {
        showToast(`Producto encontrado: ${existing.name}`)
        openEditModal(existing)
      } else {
        showToast(`Código nuevo detectado (${cleanCode}). Completa los datos para registrarlo.`)
        openCreateModal(cleanCode)
      }
    },
  })

  /* ---------------------------------------------------------
   * CRUD de Productos
   * --------------------------------------------------------- */
  const handleSave = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    setFormError(null)

    const cost = Number(form.cost_price)
    const sale = Number(form.sale_price)
    const stock = Number(form.stock)
    const minStock = Number(form.min_stock)

    if (!form.name.trim()) {
      setFormError('El nombre del producto es obligatorio.')
      return
    }
    if (Number.isNaN(sale) || sale < 0) {
      setFormError('Ingresa un precio de venta válido.')
      return
    }

    setSaving(true)

    const payload = {
      barcode: sanitizeCode(form.barcode) || null,
      sku: sanitizeCode(form.sku) || null,
      name: form.name.trim(),
      category_id: form.category_id || null,
      unit_type: form.unit_type,
      cost_price: Number.isNaN(cost) ? 0 : cost,
      sale_price: sale,
      stock: Number.isNaN(stock) ? 0 : stock,
      min_stock: Number.isNaN(minStock) ? 5 : minStock,
      expiration_date: form.expiration_date || null,
      is_active: form.is_active,
      updated_at: new Date().toISOString(),
    }

    const { error } = editingProduct
      ? await supabase.from('products').update(payload).eq('id', editingProduct.id)
      : await supabase.from('products').insert(payload)

    setSaving(false)

    if (error) {
      if (error.code === '23505') {
        setFormError('Ya existe otro producto con ese mismo código de barras o SKU.')
      } else {
        setFormError(error.message)
      }
      return
    }

    setIsModalOpen(false)
    showToast(editingProduct ? 'Producto actualizado correctamente.' : 'Producto registrado correctamente.')
    fetchData()
  }

  /* ---------------------------------------------------------
   * CRUD de Categorías
   * --------------------------------------------------------- */
  const handleCreateCategory = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    setCatError(null)
    const trimmed = newCategoryName.trim()
    if (!trimmed) return

    const { error } = await supabase.from('categories').insert({ name: trimmed })
    if (error) {
      setCatError(
        error.code === '23505'
          ? 'Ya existe una categoría con ese nombre.'
          : error.message
      )
      return
    }

    setNewCategoryName('')
    showToast(`Categoría "${trimmed}" creada.`)
    fetchData()
  }

  const handleUpdateCategory = async (id: string) => {
    setCatError(null)
    const trimmed = editingCatName.trim()
    if (!trimmed) return

    const { error } = await supabase
      .from('categories')
      .update({ name: trimmed })
      .eq('id', id)

    if (error) {
      setCatError(
        error.code === '23505'
          ? 'Ya existe otra categoría con ese nombre.'
          : error.message
      )
      return
    }

    setEditingCatId(null)
    setEditingCatName('')
    fetchData()
  }

  const handleDeleteCategory = async (cat: Category) => {
    setCatError(null)
    const confirmed = window.confirm(
      `¿Eliminar la categoría "${cat.name}"? Los productos asignados quedarán como "Sin categoría".`
    )
    if (!confirmed) return

    const { error } = await supabase.from('categories').delete().eq('id', cat.id)
    if (error) {
      setCatError(error.message)
      return
    }
    fetchData()
  }

  /* ---------------------------------------------------------
   * Cálculos y filtros derivados
   * --------------------------------------------------------- */
  const categoryMap = useMemo(() => {
    const map = new Map<string, string>()
    categories.forEach((c) => map.set(c.id, c.name))
    return map
  }, [categories])

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase()
    return products.filter((p) => {
      if (selectedCategory && p.category_id !== selectedCategory) return false
      if (onlyLowStock && p.stock > p.min_stock) return false
      if (!term) return true

      return (
        p.name.toLowerCase().includes(term) ||
        (p.barcode ?? '').toLowerCase().includes(term) ||
        (p.sku ?? '').toLowerCase().includes(term)
      )
    })
  }, [products, search, selectedCategory, onlyLowStock])

  const lowStockCount = useMemo(
    () => products.filter((p) => p.is_active && p.stock <= p.min_stock).length,
    [products]
  )

  const costNum = Number(form.cost_price) || 0
  const saleNum = Number(form.sale_price) || 0
  const profit = saleNum - costNum
  const marginPct = costNum > 0 ? (profit / costNum) * 100 : 0

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <Package className="w-6 h-6 text-emerald-400" />
            Productos e Inventario
          </h2>
          <p className="text-sm text-slate-400 mt-0.5 flex items-center gap-1.5">
            <ScanBarcode className="w-4 h-4 text-amber-400" />
            Escanea cualquier código con tu Zebra DS22 para buscarlo o crearlo al instante.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setCatError(null)
              setIsCategoryModalOpen(true)
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium text-sm transition cursor-pointer"
          >
            <Tag className="w-4 h-4 text-sky-400" />
            Categorías ({categories.length})
          </button>

          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nuevo Producto
          </button>
        </div>
      </div>

      {/* Notificación flotante */}
      {toast && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Barra de filtros */}
      <div className="grid sm:grid-cols-12 gap-3 bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="sm:col-span-6 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, código de barras o SKU..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="sm:col-span-3">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
          >
            <option value="">Todas las categorías</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-3 flex items-center">
          <button
            type="button"
            onClick={() => setOnlyLowStock((prev) => !prev)}
            className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium border transition cursor-pointer ${
              onlyLowStock
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
            Stock bajo ({lowStockCount})
          </button>
        </div>
      </div>

      {/* Tabla de productos */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/80 text-xs uppercase text-slate-400">
                <th className="py-3 px-4">Producto</th>
                <th className="py-3 px-4">Código / SKU</th>
                <th className="py-3 px-4">Categoría</th>
                <th className="py-3 px-4 text-right">Costo</th>
                <th className="py-3 px-4 text-right">Precio Venta</th>
                <th className="py-3 px-4 text-right">Stock</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Cargando productos...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No hay productos registrados todavía. Escanea un código con tu Zebra DS22 o haz clic en{' '}
                    <span className="text-emerald-400 font-medium">Nuevo Producto</span>.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((prod) => {
                  const isLow = prod.stock <= prod.min_stock
                  return (
                    <tr key={prod.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-3 px-4">
                        <div className="font-medium text-white">{prod.name}</div>
                        <div className="text-xs text-slate-400">
                          {UNIT_LABELS[prod.unit_type]}
                          {prod.expiration_date ? ` · Vence: ${prod.expiration_date}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-300">
                        <div>{prod.barcode ?? '—'}</div>
                        {prod.sku && <div className="text-slate-500">SKU: {prod.sku}</div>}
                      </td>
                      <td className="py-3 px-4 text-slate-300">
                        {prod.category_id ? categoryMap.get(prod.category_id) ?? '—' : 'Sin categoría'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-400">
                        S/ {Number(prod.cost_price).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-emerald-400">
                        S/ {Number(prod.sale_price).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-xs font-semibold ${
                            isLow
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                              : 'bg-slate-800 text-slate-200'
                          }`}
                        >
                          {prod.unit_type === 'weight'
                            ? `${Number(prod.stock).toFixed(3)} kg`
                            : Number(prod.stock)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 text-xs rounded-full ${
                            prod.is_active
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-slate-700 text-slate-400'
                          }`}
                        >
                          {prod.is_active ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openKardexModal(prod)}
                            title="Ver Kardex"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs transition cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" />
                            Kardex
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(prod)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs transition cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            Editar
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* =========================================================
       * MODAL 1: CREAR / EDITAR PRODUCTO
       * ========================================================= */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h3 className="text-lg font-bold text-white">
                {editingProduct ? 'Editar Producto' : 'Nuevo Producto'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
                  {formError}
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">
                    Código de Barras / QR (Zebra DS22)
                  </label>
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: sanitizeCode(e.target.value) })}
                    placeholder="Ej. 7750182001234"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">
                    SKU corto (para granel: pan, huevos)
                  </label>
                  <input
                    type="text"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: sanitizeCode(e.target.value) })}
                    placeholder="Ej. 101"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-medium text-slate-300">Nombre del producto *</label>
                  <input
                    type="text"
                    required
                    autoFocus={!editingProduct}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ej. Leche Gloria Azul 400g"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Tipo de venta</label>
                  <select
                    value={form.unit_type}
                    onChange={(e) => setForm({ ...form, unit_type: e.target.value as UnitType })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="unit">Unidad</option>
                    <option value="weight">A granel (Kg)</option>
                    <option value="pack">Paquete / Sixpack</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Categoría</label>
                  <select
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="">Sin categoría</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">
                    Fecha de vencimiento (opcional)
                  </label>
                  <input
                    type="date"
                    value={form.expiration_date}
                    onChange={(e) => setForm({ ...form, expiration_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Precio Costo (S/)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.cost_price}
                    onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Precio Venta (S/) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.sale_price}
                    onChange={(e) => setForm({ ...form, sale_price: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">
                    Stock {form.unit_type === 'weight' ? '(Kg)' : 'Actual'}
                  </label>
                  <input
                    type="number"
                    step={form.unit_type === 'weight' ? '0.001' : '1'}
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Stock Mínimo</label>
                  <input
                    type="number"
                    step={form.unit_type === 'weight' ? '0.001' : '1'}
                    min="0"
                    value={form.min_stock}
                    onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-800">
                <div className="text-xs text-slate-400">
                  Ganancia estimada:{' '}
                  <span className={profit >= 0 ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                    S/ {profit.toFixed(2)}
                  </span>
                  {costNum > 0 && (
                    <span className="ml-1.5 text-slate-300">({marginPct.toFixed(1)}%)</span>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                    className="rounded border-slate-600 accent-emerald-500"
                  />
                  Producto activo para venta
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm cursor-pointer"
                >
                  {saving ? 'Guardando...' : editingProduct ? 'Guardar cambios' : 'Registrar producto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================
       * MODAL 2: MANTENEDOR DE CATEGORÍAS
       * ========================================================= */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Tag className="w-5 h-5 text-sky-400" />
                Mantenedor de Categorías
              </h3>
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {catError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
                  {catError}
                </div>
              )}

              <form onSubmit={handleCreateCategory} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Nueva categoría (ej. Licores, Mascotas...)"
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Agregar
                </button>
              </form>

              <ul className="divide-y divide-slate-800 max-h-80 overflow-y-auto border border-slate-800 rounded-xl">
                {categories.map((cat) => (
                  <li key={cat.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    {editingCatId === cat.id ? (
                      <div className="flex-1 flex items-center gap-2">
                        <input
                          type="text"
                          autoFocus
                          value={editingCatName}
                          onChange={(e) => setEditingCatName(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleUpdateCategory(cat.id)}
                          className="flex-1 px-2.5 py-1 rounded bg-slate-800 border border-emerald-500 text-sm text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateCategory(cat.id)}
                          className="p-1.5 rounded bg-emerald-600 text-white cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCatId(null)}
                          className="p-1.5 rounded bg-slate-800 text-slate-400 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="text-sm text-slate-200">{cat.name}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatId(cat.id)
                              setEditingCatName(cat.name)
                            }}
                            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(cat)}
                            className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-slate-800 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
       * MODAL 3: VISOR DE KARDEX POR PRODUCTO
       * ========================================================= */}
      {kardexProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-3xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <History className="w-5 h-5 text-sky-400" />
                  Kardex — {kardexProduct.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Stock actual:{' '}
                  <span className="text-emerald-400 font-mono font-semibold">
                    {kardexProduct.unit_type === 'weight'
                      ? `${Number(kardexProduct.stock).toFixed(3)} kg`
                      : kardexProduct.stock}
                  </span>{' '}
                  · Costo promedio: S/ {Number(kardexProduct.cost_price).toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKardexProduct(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6">
              {loadingKardex ? (
                <p className="text-center text-sm text-slate-400 py-8">Cargando movimientos...</p>
              ) : kardexMovements.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">
                  Este producto aún no tiene movimientos registrados (ventas o compras).
                </p>
              ) : (
                <div className="overflow-x-auto max-h-96 overflow-y-auto border border-slate-800 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 bg-slate-900/90 text-slate-400 uppercase">
                        <th className="py-2.5 px-3">Fecha y Hora</th>
                        <th className="py-2.5 px-3">Tipo</th>
                        <th className="py-2.5 px-3 text-right">Cantidad</th>
                        <th className="py-2.5 px-3 text-right">Anterior</th>
                        <th className="py-2.5 px-3 text-right">Nuevo</th>
                        <th className="py-2.5 px-3">Detalle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {kardexMovements.map((m) => {
                        const badge = MOVEMENT_LABELS[m.movement_type]
                        const qty = Number(m.quantity)
                        return (
                          <tr key={m.id} className="hover:bg-slate-800/40">
                            <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                              {new Date(m.created_at).toLocaleString('es-PE')}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${badge.color}`}>
                                {badge.label}
                              </span>
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono font-semibold ${
                                qty >= 0 ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {qty > 0 ? `+${qty}` : qty}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                              {Number(m.previous_stock)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-white font-semibold">
                              {Number(m.new_stock)}
                            </td>
                            <td className="py-2.5 px-3 text-slate-300">{m.notes ?? '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}