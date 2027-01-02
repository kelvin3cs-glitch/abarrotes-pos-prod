/* =========================================================
 * MÓDULO DE DASHBOARD, REPORTES, ANULACIONES Y MERMAS
 * - Pestaña 1: Analítica de ventas, utilidad bruta real,
 *   valorización de inventario y Top 10 productos.
 * - Pestaña 2: Historial de tickets y anulación atómica (admin).
 * - Pestaña 3: Alertas de vencimiento, stock bajo y registro
 *   de mermas / ajustes de inventario.
 * ========================================================= */
import { useEffect, useMemo, useState } from 'react'
import type { SyntheticEvent } from 'react'
import {
  BarChart3,
  TrendingUp,
  Receipt,
  AlertTriangle,
  PackageX,
  Calendar,
  Ban,
  CheckCircle2,
  Coins,
  Layers,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { Product } from '../types/database'

type DatePreset = 'today' | '7d' | 'month' | 'all'

interface SaleDetailRow {
  id: string
  ticket_number: number
  subtotal: number
  discount: number
  total: number
  status: 'completed' | 'voided'
  created_at: string
  customers: { name: string } | null
  sale_items: {
    quantity: number
    unit_cost: number
    unit_price: number
    subtotal: number
    products: { name: string; unit_type: string } | null
  }[]
  sale_payments: {
    payment_method: string
    amount: number
  }[]
}

const getStartDateIso = (preset: DatePreset): string | null => {
  const now = new Date()
  if (preset === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    return start.toISOString()
  }
  if (preset === '7d') {
    const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    return start.toISOString()
  }
  if (preset === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1)
    return start.toISOString()
  }
  return null
}

export function ReportsPage() {
  const { profile } = useAuth()
  const [activeTab, setActiveTab] = useState<'analytics' | 'sales' | 'alerts'>('analytics')
  const [datePreset, setDatePreset] = useState<DatePreset>('month')
  const [sales, setSales] = useState<SaleDetailRow[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Estado formulario de Mermas / Ajustes
  const [adjProductId, setAdjProductId] = useState('')
  const [adjType, setAdjType] = useState<'waste' | 'adjustment'>('waste')
  const [adjQuantity, setAdjQuantity] = useState('')
  const [adjNotes, setAdjNotes] = useState('')
  const [submittingAdj, setSubmittingAdj] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 3500)
  }

  /* ---------------------------------------------------------
   * Cargar ventas (según periodo) e inventario completo
   * --------------------------------------------------------- */
  const fetchReportsData = async () => {
    setLoading(true)
    setErrorMsg(null)

    let salesQuery = supabase
      .from('sales')
      .select(
        `
        id, ticket_number, subtotal, discount, total, status, created_at,
        customers(name),
        sale_items(quantity, unit_cost, unit_price, subtotal, products(name, unit_type)),
        sale_payments(payment_method, amount)
      `
      )
      .order('created_at', { ascending: false })
      .limit(300)

    const startIso = getStartDateIso(datePreset)
    if (startIso) {
      salesQuery = salesQuery.gte('created_at', startIso)
    }

    const [salesRes, prodRes] = await Promise.all([
      salesQuery,
      supabase.from('products').select('*').order('name'),
    ])

    if (salesRes.data) setSales(salesRes.data as unknown as SaleDetailRow[])
    if (prodRes.data) setProducts(prodRes.data as Product[])
    setLoading(false)
  }

  useEffect(() => {
    fetchReportsData()
  }, [datePreset])

  /* ---------------------------------------------------------
   * Cálculos de Analítica y Utilidad Real
   * --------------------------------------------------------- */
  const analytics = useMemo(() => {
    const completed = sales.filter((s) => s.status === 'completed')
    let revenue = 0
    let cogs = 0

    const paymentsByMethod: Record<string, number> = {
      efectivo: 0,
      yape: 0,
      plin: 0,
      tarjeta: 0,
      fiado: 0,
    }

    const productSalesMap = new Map<
      string,
      { name: string; qty: number; revenue: number; profit: number }
    >()

    completed.forEach((sale) => {
      revenue += Number(sale.total)

      ;(sale.sale_payments ?? []).forEach((p) => {
        paymentsByMethod[p.payment_method] =
          (paymentsByMethod[p.payment_method] ?? 0) + Number(p.amount)
      })

      ;(sale.sale_items ?? []).forEach((item) => {
        const qty = Number(item.quantity)
        const itemCost = qty * Number(item.unit_cost)
        const itemRev = Number(item.subtotal)
        cogs += itemCost

        const prodName = item.products?.name ?? 'Producto eliminado'
        const current = productSalesMap.get(prodName) ?? {
          name: prodName,
          qty: 0,
          revenue: 0,
          profit: 0,
        }
        current.qty += qty
        current.revenue += itemRev
        current.profit += itemRev - itemCost
        productSalesMap.set(prodName, current)
      })
    })

    const grossProfit = revenue - cogs
    const marginPct = revenue > 0 ? (grossProfit / revenue) * 100 : 0

    const topProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10)

    // Valorización total del inventario activo
    const activeProducts = products.filter((p) => p.is_active)
    const inventoryCostValue = activeProducts.reduce(
      (acc, p) => acc + Math.max(0, Number(p.stock)) * Number(p.cost_price),
      0
    )
    const inventorySaleValue = activeProducts.reduce(
      (acc, p) => acc + Math.max(0, Number(p.stock)) * Number(p.sale_price),
      0
    )

    return {
      ticketsCount: completed.length,
      voidedCount: sales.length - completed.length,
      revenue,
      cogs,
      grossProfit,
      marginPct,
      paymentsByMethod,
      topProducts,
      inventoryCostValue,
      inventorySaleValue,
    }
  }, [sales, products])

  /* ---------------------------------------------------------
   * Alertas de Vencimiento (<= 30 días) y Stock Bajo
   * --------------------------------------------------------- */
  const alerts = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const limit30 = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000)

    const expiring = products
      .filter((p) => p.is_active && p.expiration_date)
      .map((p) => {
        const expDate = new Date(`${p.expiration_date}T00:00:00`)
        const daysLeft = Math.ceil(
          (expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
        )
        return { ...p, daysLeft }
      })
      .filter((p) => p.daysLeft <= 30)
      .sort((a, b) => a.daysLeft - b.daysLeft)

    const lowStock = products
      .filter((p) => p.is_active && Number(p.stock) <= Number(p.min_stock))
      .sort((a, b) => Number(a.stock) - Number(b.stock))

    return { expiring, lowStock, limit30 }
  }, [products])

  /* ---------------------------------------------------------
   * Anular Ticket (RPC `void_sale`)
   * --------------------------------------------------------- */
  const handleVoidSale = async (sale: SaleDetailRow) => {
    const reason = window.prompt(
      `¿Seguro que deseas ANULAR el Ticket #${String(sale.ticket_number).padStart(6, '0')} por S/ ${Number(sale.total).toFixed(2)}?\n\nIngresa el motivo de anulación:`
    )
    if (reason === null) return

    setErrorMsg(null)
    const { error } = await supabase.rpc('void_sale', {
      p_sale_id: sale.id,
      p_reason: reason.trim() || 'Anulación desde reportes',
    })

    if (error) {
      setErrorMsg(error.message)
      return
    }

    showToast(
      `Ticket #${String(sale.ticket_number).padStart(6, '0')} anulado. Stock devuelto al inventario.`
    )
    fetchReportsData()
  }

  /* ---------------------------------------------------------
   * Registrar Merma o Ajuste (RPC `register_inventory_adjustment`)
   * --------------------------------------------------------- */
  const handleRegisterAdjustment = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    setErrorMsg(null)

    const qty = Number(adjQuantity)
    if (!adjProductId || Number.isNaN(qty) || qty === 0) {
      setErrorMsg('Selecciona un producto e ingresa una cantidad válida distinta de 0.')
      return
    }

    setSubmittingAdj(true)
    const { data, error } = await supabase.rpc('register_inventory_adjustment', {
      p_product_id: adjProductId,
      p_movement_type: adjType,
      p_quantity: qty,
      p_notes: adjNotes.trim() || null,
    })
    setSubmittingAdj(false)

    if (error) {
      setErrorMsg(error.message)
      return
    }

    setAdjQuantity('')
    setAdjNotes('')
    showToast(`Movimiento registrado en Kardex. Nuevo stock: ${data}`)
    fetchReportsData()
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Cabecera y pestañas */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-emerald-400" />
            Dashboard y Reportes
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Utilidad bruta real, valorización de inventario, anulaciones y control de mermas.
          </p>
        </div>

        <div className="inline-flex bg-slate-900 border border-slate-800 rounded-xl p-1">
          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium transition cursor-pointer flex items-center gap-2 ${
              activeTab === 'analytics'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            Analítica
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sales')}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium transition cursor-pointer flex items-center gap-2 ${
              activeTab === 'sales'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Ventas ({sales.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('alerts')}
            className={`px-3.5 py-2 rounded-lg text-sm font-medium transition cursor-pointer flex items-center gap-2 ${
              activeTab === 'alerts'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <AlertTriangle className="w-4 h-4" />
            Alertas y Mermas ({alerts.expiring.length + alerts.lowStock.length})
          </button>
        </div>
      </div>

      {/* Selector de periodo (para Analítica y Ventas) */}
      {activeTab !== 'alerts' && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400 flex items-center gap-1 mr-1">
            <Calendar className="w-3.5 h-3.5" />
            Periodo:
          </span>
          {(
            [
              { id: 'today', label: 'Hoy' },
              { id: '7d', label: 'Últimos 7 días' },
              { id: 'month', label: 'Este mes' },
              { id: 'all', label: 'Todo el historial' },
            ] as { id: DatePreset; label: string }[]
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDatePreset(p.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition ${
                datePreset === p.id
                  ? 'bg-sky-600/20 border-sky-500 text-sky-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {toast && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center text-slate-400">Cargando reportes...</div>
      ) : activeTab === 'analytics' ? (
        /* =========================================================
         * PESTAÑA 1: ANALÍTICA, UTILIDAD Y TOP 10
         * ========================================================= */
        <div className="space-y-6">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400">Ventas Netas ({analytics.ticketsCount} tickets)</p>
              <p className="text-2xl font-bold text-white font-mono mt-1">
                S/ {analytics.revenue.toFixed(2)}
              </p>
              {analytics.voidedCount > 0 && (
                <p className="text-[11px] text-red-400 mt-1">
                  {analytics.voidedCount} ticket(s) anulado(s)
                </p>
              )}
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5 text-emerald-400" />
                Utilidad Bruta Real
              </p>
              <p className="text-2xl font-bold text-emerald-400 font-mono mt-1">
                S/ {analytics.grossProfit.toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Margen: {analytics.marginPct.toFixed(1)}% · Costo: S/ {analytics.cogs.toFixed(2)}
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                Valorización Inventario (Costo)
              </p>
              <p className="text-2xl font-bold text-sky-400 font-mono mt-1">
                S/ {analytics.inventoryCostValue.toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Capital invertido en mercadería
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400">Valor Potencial de Venta</p>
              <p className="text-2xl font-bold text-amber-400 font-mono mt-1">
                S/ {analytics.inventorySaleValue.toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Utilidad proyectada: S/{' '}
                {(analytics.inventorySaleValue - analytics.inventoryCostValue).toFixed(2)}
              </p>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            {/* Desglose por método de pago */}
            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <h3 className="font-bold text-white text-sm">Ventas por Método de Pago</h3>
              <div className="space-y-3">
                {Object.entries(analytics.paymentsByMethod).map(([method, amount]) => {
                  const pct = analytics.revenue > 0 ? (amount / analytics.revenue) * 100 : 0
                  return (
                    <div key={method} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="uppercase font-medium text-slate-300">{method}</span>
                        <span className="font-mono text-white">
                          S/ {amount.toFixed(2)} ({pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Top 10 Productos */}
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800 font-bold text-white text-sm">
                Top 10 Productos Más Vendidos
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase">
                      <th className="py-2.5 px-4">Producto</th>
                      <th className="py-2.5 px-4 text-right">Cantidad</th>
                      <th className="py-2.5 px-4 text-right">Venta Total</th>
                      <th className="py-2.5 px-4 text-right">Utilidad</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {analytics.topProducts.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-500">
                          Sin ventas completadas en este periodo.
                        </td>
                      </tr>
                    ) : (
                      analytics.topProducts.map((item) => (
                        <tr key={item.name} className="hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 font-medium text-white">{item.name}</td>
                          <td className="py-2.5 px-4 text-right font-mono text-slate-300">
                            {Number(item.qty.toFixed(3))}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-white">
                            S/ {item.revenue.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-emerald-400 font-semibold">
                            S/ {item.profit.toFixed(2)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : activeTab === 'sales' ? (
        /* =========================================================
         * PESTAÑA 2: HISTORIAL DE VENTAS Y ANULACIONES
         * ========================================================= */
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-xs uppercase text-slate-400">
                  <th className="py-3 px-4">Ticket</th>
                  <th className="py-3 px-4">Fecha</th>
                  <th className="py-3 px-4">Cliente / Detalle</th>
                  <th className="py-3 px-4">Pago</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-center">Estado</th>
                  <th className="py-3 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sales.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No hay ventas registradas en este periodo.
                    </td>
                  </tr>
                ) : (
                  sales.map((sale) => (
                    <tr key={sale.id} className="hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-xs text-white font-semibold">
                        #{String(sale.ticket_number).padStart(6, '0')}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap">
                        {new Date(sale.created_at).toLocaleString('es-PE')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-white">
                          {sale.customers?.name ?? 'Cliente general'}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate max-w-xs">
                          {(sale.sale_items ?? [])
                            .map((i) => `${i.quantity}x ${i.products?.name ?? 'Prod'}`)
                            .join(', ')}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300 uppercase">
                        {(sale.sale_payments ?? [])
                          .map((p) => `${p.payment_method} (${Number(p.amount).toFixed(2)})`)
                          .join(' + ')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-400">
                        S/ {Number(sale.total).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs ${
                            sale.status === 'completed'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-red-500/15 text-red-400'
                          }`}
                        >
                          {sale.status === 'completed' ? 'Completada' : 'Anulada'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {sale.status === 'completed' && profile?.role === 'admin' && (
                          <button
                            type="button"
                            onClick={() => handleVoidSale(sale)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            Anular
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* =========================================================
         * PESTAÑA 3: ALERTAS DE VENCIMIENTO, STOCK BAJO Y MERMAS
         * ========================================================= */
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Formulario de Mermas y Ajustes */}
          <form
            onSubmit={handleRegisterAdjustment}
            className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 h-fit"
          >
            <div>
              <h3 className="font-bold text-white flex items-center gap-2">
                <PackageX className="w-5 h-5 text-amber-400" />
                Registrar Merma o Ajuste de Stock
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Descuenta productos vencidos/dañados o corrige diferencias de inventario con rastro en Kardex.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAdjType('waste')}
                className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                  adjType === 'waste'
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                Merma / Vencido (-)
              </button>
              <button
                type="button"
                onClick={() => setAdjType('adjustment')}
                className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                  adjType === 'adjustment'
                    ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                Ajuste Conteo (+/-)
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Producto *</label>
              <select
                required
                value={adjProductId}
                onChange={(e) => setAdjProductId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="">Selecciona un producto...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Stock: {p.stock})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">
                {adjType === 'waste'
                  ? 'Cantidad a dar de baja (ej. 2 o 0.500)'
                  : 'Diferencia de ajuste (positivo suma, negativo resta)'}
              </label>
              <input
                type="number"
                step="0.001"
                required
                value={adjQuantity}
                onChange={(e) => setAdjQuantity(e.target.value)}
                placeholder={adjType === 'waste' ? 'Ej. 1' : 'Ej. -2 o 5'}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Motivo / Observación *</label>
              <input
                type="text"
                required
                value={adjNotes}
                onChange={(e) => setAdjNotes(e.target.value)}
                placeholder="Ej. Envase roto, producto vencido, consumo tienda"
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <button
              type="submit"
              disabled={submittingAdj}
              className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold text-sm cursor-pointer"
            >
              {submittingAdj ? 'Registrando...' : 'Aplicar Movimiento al Inventario'}
            </button>
          </form>

          {/* Listas de Alertas */}
          <div className="lg:col-span-7 space-y-6">
            {/* Próximos a vencer */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800 font-bold text-white text-sm flex items-center justify-between">
                <span>Próximos a Vencer (30 días o menos)</span>
                <span className="text-xs font-mono text-amber-400">{alerts.expiring.length}</span>
              </div>
              {alerts.expiring.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  No tienes productos vencidos ni próximos a vencer en los próximos 30 días.
                </p>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {alerts.expiring.map((p) => (
                    <li key={p.id} className="px-5 py-3 flex items-center justify-between text-sm">
                      <div>
                        <p className="font-medium text-white">{p.name}</p>
                        <p className="text-xs text-slate-400">
                          Vence: {p.expiration_date} · Stock: {p.stock}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          p.daysLeft <= 0
                            ? 'bg-red-500/20 text-red-400'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {p.daysLeft <= 0 ? 'VENCIDO' : `En ${p.daysLeft} días`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Stock bajo */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800 font-bold text-white text-sm flex items-center justify-between">
                <span>Productos con Stock Bajo / Agotado</span>
                <span className="text-xs font-mono text-red-400">{alerts.lowStock.length}</span>
              </div>
              {alerts.lowStock.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  Todo tu inventario está por encima del stock mínimo configurado.
                </p>
              ) : (
                <ul className="divide-y divide-slate-800">
                  {alerts.lowStock.map((p) => (
                    <li key={p.id} className="px-5 py-3 flex items-center justify-between text-sm">
                      <div>
                        <p className="font-medium text-white">{p.name}</p>
                        <p className="text-xs text-slate-400">Stock mínimo: {p.min_stock}</p>
                      </div>
                      <span className="px-2.5 py-0.5 rounded font-mono text-xs font-bold bg-red-500/15 text-red-400">
                        Actual: {p.stock}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}