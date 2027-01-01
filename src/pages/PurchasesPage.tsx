/* =========================================================
 * MÓDULO DE COMPRAS Y MANTENEDOR DE PROVEEDORES
 * - Pestaña 1: Ingreso de mercadería con Zebra DS22 o búsqueda
 *   manual, conectado al RPC atómico `register_purchase`
 *   (suma stock, recalcula costo promedio ponderado y Kardex).
 * - Pestaña 2: Mantenedor CRUD de Proveedores (RUC, contacto).
 * ========================================================= */
import { useEffect, useMemo, useState } from 'react'
import type { SyntheticEvent } from 'react'
import {
  Truck,
  Building2,
  Plus,
  Search,
  ScanBarcode,
  Trash2,
  Edit2,
  X,
  CheckCircle2,
  FileText,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useBarcodeScanner } from '../hooks/useBarcodeScanner'
import type { Product, Purchase, Supplier } from '../types/database'

interface PurchaseDraftItem {
  product: Product
  quantity: string
  unit_cost: string
}

interface SupplierFormState {
  name: string
  ruc: string
  phone: string
  contact_name: string
  notes: string
}

const EMPTY_SUPPLIER: SupplierFormState = {
  name: '',
  ruc: '',
  phone: '',
  contact_name: '',
  notes: '',
}

const sanitizeCode = (value: string) => value.replace(/[\x00-\x1F\x7F]/g, '').trim()

export function PurchasesPage() {
  const [activeTab, setActiveTab] = useState<'purchases' | 'suppliers'>('purchases')
  const [products, setProducts] = useState<Product[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<string | null>(null)

  // Estado del formulario de Nueva Compra
  const [selectedSupplierId, setSelectedSupplierId] = useState('')
  const [documentNumber, setDocumentNumber] = useState('')
  const [purchaseNotes, setPurchaseNotes] = useState('')
  const [productSearch, setProductSearch] = useState('')
  const [draftItems, setDraftItems] = useState<PurchaseDraftItem[]>([])
  const [savingPurchase, setSavingPurchase] = useState(false)
  const [purchaseError, setPurchaseError] = useState<string | null>(null)

  // Modal de Proveedor (CRUD)
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false)
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null)
  const [supplierForm, setSupplierForm] = useState<SupplierFormState>(EMPTY_SUPPLIER)
  const [savingSupplier, setSavingSupplier] = useState(false)
  const [supplierError, setSupplierError] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 3500)
  }

  /* ---------------------------------------------------------
   * Cargar productos, proveedores e historial de compras
   * --------------------------------------------------------- */
  const fetchAll = async () => {
    setLoading(true)
    const [prodRes, supRes, purRes] = await Promise.all([
      supabase.from('products').select('*').order('name'),
      supabase.from('suppliers').select('*').order('name'),
      supabase
        .from('purchases')
        .select('*, suppliers(name)')
        .order('created_at', { ascending: false })
        .limit(20),
    ])

    if (prodRes.data) setProducts(prodRes.data as Product[])
    if (supRes.data) setSuppliers(supRes.data as Supplier[])
    if (purRes.data) setPurchases(purRes.data as Purchase[])
    setLoading(false)
  }

  useEffect(() => {
    fetchAll()
  }, [])

  /* ---------------------------------------------------------
   * Agregar producto a la orden de compra (por clic o Zebra DS22)
   * --------------------------------------------------------- */
  const addProductToDraft = (product: Product) => {
    setDraftItems((prev) => {
      const existing = prev.find((i) => i.product.id === product.id)
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id
            ? { ...i, quantity: String((Number(i.quantity) || 0) + 1) }
            : i
        )
      }
      return [
        ...prev,
        {
          product,
          quantity: '1',
          unit_cost: String(product.cost_price || 0),
        },
      ]
    })
    setProductSearch('')
  }

  useBarcodeScanner({
    enabled: activeTab === 'purchases' && !isSupplierModalOpen,
    onScan: (rawCode) => {
      const code = sanitizeCode(rawCode)
      const found = products.find((p) => p.barcode === code || p.sku === code)
      if (!found) {
        setPurchaseError(`Código no registrado en Productos: ${code}. Créalo primero en Inventario.`)
        return
      }
      setPurchaseError(null)
      addProductToDraft(found)
      showToast(`Agregado a compra: ${found.name}`)
    },
  })

  const filteredProducts = useMemo(() => {
    const term = productSearch.trim().toLowerCase()
    if (!term) return []
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          (p.barcode ?? '').toLowerCase().includes(term) ||
          (p.sku ?? '').toLowerCase().includes(term)
      )
      .slice(0, 6)
  }, [products, productSearch])

  const purchaseTotal = useMemo(
    () =>
      draftItems.reduce((acc, item) => {
        const q = Number(item.quantity) || 0
        const c = Number(item.unit_cost) || 0
        return acc + Number((q * c).toFixed(2))
      }, 0),
    [draftItems]
  )

  /* ---------------------------------------------------------
   * Guardar Compra Atómica vía RPC `register_purchase`
   * --------------------------------------------------------- */
  const handleRegisterPurchase = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPurchaseError(null)

    if (draftItems.length === 0) {
      setPurchaseError('Agrega al menos un producto a la compra.')
      return
    }

    const itemsPayload = draftItems.map((item) => ({
      product_id: item.product.id,
      quantity: Number(item.quantity),
      unit_cost: Number(item.unit_cost),
    }))

    const hasInvalid = itemsPayload.some(
      (i) => Number.isNaN(i.quantity) || i.quantity <= 0 || Number.isNaN(i.unit_cost) || i.unit_cost < 0
    )

    if (hasInvalid) {
      setPurchaseError('Verifica que todas las cantidades sean mayores a 0 y los costos válidos.')
      return
    }

    setSavingPurchase(true)
    const { error } = await supabase.rpc('register_purchase', {
      p_supplier_id: selectedSupplierId || null,
      p_document_number: documentNumber.trim() || null,
      p_notes: purchaseNotes.trim() || null,
      p_items: itemsPayload,
    })
    setSavingPurchase(false)

    if (error) {
      setPurchaseError(error.message)
      return
    }

    setDraftItems([])
    setDocumentNumber('')
    setPurchaseNotes('')
    showToast('Compra registrada. Stock actualizado y costo promedio recalculado.')
    fetchAll()
  }

  /* ---------------------------------------------------------
   * CRUD de Proveedores
   * --------------------------------------------------------- */
  const openCreateSupplier = () => {
    setEditingSupplier(null)
    setSupplierError(null)
    setSupplierForm(EMPTY_SUPPLIER)
    setIsSupplierModalOpen(true)
  }

  const openEditSupplier = (supplier: Supplier) => {
    setEditingSupplier(supplier)
    setSupplierError(null)
    setSupplierForm({
      name: supplier.name,
      ruc: supplier.ruc ?? '',
      phone: supplier.phone ?? '',
      contact_name: supplier.contact_name ?? '',
      notes: supplier.notes ?? '',
    })
    setIsSupplierModalOpen(true)
  }

  const handleSaveSupplier = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    setSupplierError(null)

    if (!supplierForm.name.trim()) {
      setSupplierError('El nombre o razón social es obligatorio.')
      return
    }

    setSavingSupplier(true)
    const payload = {
      name: supplierForm.name.trim(),
      ruc: supplierForm.ruc.trim() || null,
      phone: supplierForm.phone.trim() || null,
      contact_name: supplierForm.contact_name.trim() || null,
      notes: supplierForm.notes.trim() || null,
    }

    const { error } = editingSupplier
      ? await supabase.from('suppliers').update(payload).eq('id', editingSupplier.id)
      : await supabase.from('suppliers').insert(payload)

    setSavingSupplier(false)

    if (error) {
      setSupplierError(
        error.code === '23505'
          ? 'Ya existe un proveedor registrado con ese RUC.'
          : error.message
      )
      return
    }

    setIsSupplierModalOpen(false)
    showToast(editingSupplier ? 'Proveedor actualizado.' : 'Proveedor registrado.')
    fetchAll()
  }

  if (loading) {
    return <div className="p-8 text-slate-400">Cargando módulo de compras...</div>
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Cabecera + Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <Truck className="w-6 h-6 text-emerald-400" />
            Compras y Proveedores
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Registra ingresos de mercadería con actualización automática de stock y costo promedio.
          </p>
        </div>

        <div className="inline-flex bg-slate-900 border border-slate-800 rounded-xl p-1">
          <button
            type="button"
            onClick={() => setActiveTab('purchases')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition cursor-pointer flex items-center gap-2 ${
              activeTab === 'purchases'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <FileText className="w-4 h-4" />
            Ingreso de Compras
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('suppliers')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition cursor-pointer flex items-center gap-2 ${
              activeTab === 'suppliers'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Building2 className="w-4 h-4" />
            Proveedores ({suppliers.length})
          </button>
        </div>
      </div>

      {toast && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* =========================================================
       * PESTAÑA 1: REGISTRAR COMPRA + HISTORIAL
       * ========================================================= */}
      {activeTab === 'purchases' ? (
        <div className="space-y-6">
          <form
            onSubmit={handleRegisterPurchase}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Nueva Compra / Ingreso de Mercadería</h3>
              <span className="text-xs text-amber-400 flex items-center gap-1.5">
                <ScanBarcode className="w-4 h-4" />
                Escanea productos con tu Zebra DS22
              </span>
            </div>

            {purchaseError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
                {purchaseError}
              </div>
            )}

            {/* Cabecera de la compra */}
            <div className="grid sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Proveedor</label>
                <select
                  value={selectedSupplierId}
                  onChange={(e) => setSelectedSupplierId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="">Compra directa / Sin proveedor</option>
                  {suppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name} {sup.ruc ? `(${sup.ruc})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">
                  N° Boleta o Factura (opcional)
                </label>
                <input
                  type="text"
                  value={documentNumber}
                  onChange={(e) => setDocumentNumber(e.target.value)}
                  placeholder="Ej. F001-004512"
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Observaciones</label>
                <input
                  type="text"
                  value={purchaseNotes}
                  onChange={(e) => setPurchaseNotes(e.target.value)}
                  placeholder="Ej. Pedido semanal abarrotes"
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Buscador rápido de productos */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Buscar producto por nombre, código o SKU para agregarlo a la compra..."
                className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
              />

              {filteredProducts.length > 0 && (
                <ul className="absolute z-20 left-0 right-0 mt-1 bg-slate-800 border border-slate-700 rounded-xl shadow-xl divide-y divide-slate-700 overflow-hidden">
                  {filteredProducts.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => addProductToDraft(p)}
                        className="w-full px-4 py-2.5 text-left hover:bg-slate-700 flex items-center justify-between text-sm cursor-pointer"
                      >
                        <div>
                          <span className="text-white font-medium">{p.name}</span>
                          <span className="ml-2 text-xs text-slate-400 font-mono">
                            {p.barcode ?? p.sku ?? ''}
                          </span>
                        </div>
                        <span className="text-xs text-emerald-400 font-mono">
                          Costo actual: S/ {Number(p.cost_price).toFixed(2)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Tabla de ítems de la compra */}
            {draftItems.length > 0 && (
              <div className="overflow-x-auto border border-slate-800 rounded-xl">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-900/70 text-xs uppercase text-slate-400">
                      <th className="py-2.5 px-3">Producto</th>
                      <th className="py-2.5 px-3 w-32">Cantidad</th>
                      <th className="py-2.5 px-3 w-36">Costo Unit. (S/)</th>
                      <th className="py-2.5 px-3 text-right w-32">Subtotal</th>
                      <th className="py-2.5 px-3 w-12"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {draftItems.map((item) => {
                      const sub = (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0)
                      return (
                        <tr key={item.product.id}>
                          <td className="py-2.5 px-3">
                            <p className="text-white font-medium">{item.product.name}</p>
                            <p className="text-xs text-slate-500">
                              Stock actual: {item.product.stock} · Costo anterior: S/{' '}
                              {Number(item.product.cost_price).toFixed(2)}
                            </p>
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              step={item.product.unit_type === 'weight' ? '0.001' : '1'}
                              min="0.001"
                              value={item.quantity}
                              onChange={(e) =>
                                setDraftItems((prev) =>
                                  prev.map((i) =>
                                    i.product.id === item.product.id
                                      ? { ...i, quantity: e.target.value }
                                      : i
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded bg-slate-800 border border-slate-700 font-mono text-white text-sm"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={item.unit_cost}
                              onChange={(e) =>
                                setDraftItems((prev) =>
                                  prev.map((i) =>
                                    i.product.id === item.product.id
                                      ? { ...i, unit_cost: e.target.value }
                                      : i
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded bg-slate-800 border border-slate-700 font-mono text-white text-sm"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-400">
                            S/ {sub.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setDraftItems((prev) =>
                                  prev.filter((i) => i.product.id !== item.product.id)
                                )
                              }
                              className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-800">
              <div className="text-sm text-slate-300">
                Total Compra:{' '}
                <span className="text-xl font-bold font-mono text-emerald-400 ml-1">
                  S/ {purchaseTotal.toFixed(2)}
                </span>
              </div>

              <button
                type="submit"
                disabled={savingPurchase || draftItems.length === 0}
                className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold text-sm cursor-pointer"
              >
                {savingPurchase ? 'Registrando ingreso...' : 'Registrar Ingreso al Inventario'}
              </button>
            </div>
          </form>

          {/* Historial de compras recientes */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 font-semibold text-sm text-white">
              Últimas Compras Registradas
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-xs uppercase text-slate-400">
                    <th className="py-2.5 px-4">Fecha</th>
                    <th className="py-2.5 px-4">Proveedor</th>
                    <th className="py-2.5 px-4">Documento</th>
                    <th className="py-2.5 px-4">Notas</th>
                    <th className="py-2.5 px-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {purchases.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        Aún no hay compras registradas.
                      </td>
                    </tr>
                  ) : (
                    purchases.map((pur) => (
                      <tr key={pur.id} className="hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 text-slate-300">
                          {new Date(pur.created_at).toLocaleString('es-PE')}
                        </td>
                        <td className="py-2.5 px-4 text-white font-medium">
                          {pur.suppliers?.name ?? 'Compra directa'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-300">
                          {pur.document_number ?? 'S/N'}
                        </td>
                        <td className="py-2.5 px-4 text-slate-400">{pur.notes ?? '—'}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold text-emerald-400">
                          S/ {Number(pur.total).toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* =========================================================
         * PESTAÑA 2: MANTENEDOR DE PROVEEDORES
         * ========================================================= */
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openCreateSupplier}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nuevo Proveedor
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-xs uppercase text-slate-400">
                    <th className="py-3 px-4">Proveedor / Distribuidora</th>
                    <th className="py-3 px-4">RUC</th>
                    <th className="py-3 px-4">Teléfono</th>
                    <th className="py-3 px-4">Contacto / Vendedor</th>
                    <th className="py-3 px-4">Notas</th>
                    <th className="py-3 px-4 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {suppliers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        No hay proveedores registrados. Haz clic en{' '}
                        <span className="text-emerald-400 font-medium">Nuevo Proveedor</span>.
                      </td>
                    </tr>
                  ) : (
                    suppliers.map((sup) => (
                      <tr key={sup.id} className="hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-medium text-white">{sup.name}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-300">
                          {sup.ruc ?? '—'}
                        </td>
                        <td className="py-3 px-4 text-slate-300">{sup.phone ?? '—'}</td>
                        <td className="py-3 px-4 text-slate-300">{sup.contact_name ?? '—'}</td>
                        <td className="py-3 px-4 text-slate-400">{sup.notes ?? '—'}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEditSupplier(sup)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            Editar
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
       * MODAL: CREAR / EDITAR PROVEEDOR
       * ========================================================= */}
      {isSupplierModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h3 className="text-lg font-bold text-white">
                {editingSupplier ? 'Editar Proveedor' : 'Nuevo Proveedor'}
              </h3>
              <button
                type="button"
                onClick={() => setIsSupplierModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="p-6 space-y-4">
              {supplierError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
                  {supplierError}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">
                  Nombre o Razón Social *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={supplierForm.name}
                  onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })}
                  placeholder="Ej. Distribuidora Norte S.A.C."
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">RUC</label>
                  <input
                    type="text"
                    maxLength={11}
                    value={supplierForm.ruc}
                    onChange={(e) => setSupplierForm({ ...supplierForm, ruc: e.target.value })}
                    placeholder="20123456789"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Teléfono / WhatsApp</label>
                  <input
                    type="text"
                    value={supplierForm.phone}
                    onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })}
                    placeholder="949 000 000"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Nombre de Contacto / Preventista</label>
                <input
                  type="text"
                  value={supplierForm.contact_name}
                  onChange={(e) =>
                    setSupplierForm({ ...supplierForm, contact_name: e.target.value })
                  }
                  placeholder="Ej. Carlos Pérez (visita lunes y jueves)"
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Notas</label>
                <input
                  type="text"
                  value={supplierForm.notes}
                  onChange={(e) => setSupplierForm({ ...supplierForm, notes: e.target.value })}
                  placeholder="Línea de productos que abastece"
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsSupplierModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingSupplier}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm cursor-pointer"
                >
                  {savingSupplier ? 'Guardando...' : 'Guardar Proveedor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}