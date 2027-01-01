/* =========================================================
 * PANTALLA DE PUNTO DE VENTA (POS RÁPIDO)
 * - Integración directa con Zebra DS22 (escaneo -> carrito).
 * - Venta a granel por Kg o por monto en Soles (ej. S/ 2.50).
 * - Pago simple o mixto: Efectivo, Yape, Plin, Tarjeta y FIADO.
 * - Ejecución atómica mediante RPC `process_sale` en Supabase.
 * - Ticket térmico listo para imprimir (80mm / 58mm).
 * ========================================================= */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ShoppingCart,
  Search,
  ScanBarcode,
  Trash2,
  Plus,
  Minus,
  Scale,
  Banknote,
  Smartphone,
  CreditCard,
  BookOpen,
  Printer,
  CheckCircle2,
  AlertTriangle,
  X,
  Lock,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useBarcodeScanner } from '../hooks/useBarcodeScanner'
import { useCartStore } from '../store/cartStore'
import type {
  CashSession,
  Customer,
  PaymentMethod,
  Product,
  SalePaymentInput,
  SaleReceipt,
} from '../types/database'

const sanitizeCode = (value: string) => value.replace(/[\x00-\x1F\x7F]/g, '').trim()

const PAYMENT_OPTIONS: { id: PaymentMethod; label: string }[] = [
  { id: 'efectivo', label: 'Efectivo' },
  { id: 'yape', label: 'Yape' },
  { id: 'plin', label: 'Plin' },
  { id: 'tarjeta', label: 'Tarjeta' },
  { id: 'fiado', label: 'Fiado' },
]

export function PosPage() {
  const { items, discount, addProduct, updateQuantity, removeItem, setDiscount, clearCart } =
    useCartStore()

  const [products, setProducts] = useState<Product[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [activeSession, setActiveSession] = useState<CashSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Modal de venta a granel (Kg o Monto en S/)
  const [weightProduct, setWeightProduct] = useState<Product | null>(null)
  const [weightMode, setWeightMode] = useState<'kg' | 'soles'>('soles')
  const [weightValue, setWeightValue] = useState('')

  // Modal de cobro
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false)
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [paymentMode, setPaymentMode] = useState<'single' | 'mixed'>('single')
  const [singleMethod, setSingleMethod] = useState<PaymentMethod>('efectivo')
  const [cashReceived, setCashReceived] = useState('')
  const [referenceCode, setReferenceCode] = useState('')
  const [mixedPayments, setMixedPayments] = useState<Record<string, string>>({
    efectivo: '',
    yape: '',
    plin: '',
    tarjeta: '',
    fiado: '',
  })
  const [processingSale, setProcessingSale] = useState(false)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)

  // Ticket generado tras cobrar
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null)

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text })
    window.setTimeout(() => setFeedback(null), 3000)
  }

  /* ---------------------------------------------------------
   * Cargar productos activos, clientes y sesión de caja abierta
   * --------------------------------------------------------- */
  const loadPosData = async () => {
    setLoading(true)
    const [prodRes, custRes, sessionRes] = await Promise.all([
      supabase.from('products').select('*').eq('is_active', true).order('name'),
      supabase.from('customers').select('*').eq('is_active', true).order('name'),
      supabase
        .from('cash_sessions')
        .select('*')
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

    if (prodRes.data) setProducts(prodRes.data as Product[])
    if (custRes.data) setCustomers(custRes.data as Customer[])
    setActiveSession((sessionRes.data as CashSession | null) ?? null)
    setLoading(false)
  }

  useEffect(() => {
    loadPosData()
  }, [])

  /* ---------------------------------------------------------
   * Agregar producto (si es a granel abre modal de peso/monto)
   * --------------------------------------------------------- */
  const handleSelectProduct = (product: Product) => {
    if (product.unit_type === 'weight') {
      setWeightProduct(product)
      setWeightMode('soles')
      setWeightValue('')
      return
    }
    addProduct(product, 1)
    notify('ok', `+1 ${product.name}`)
  }

  const handleConfirmWeight = () => {
    if (!weightProduct) return
    const val = Number(weightValue)
    if (Number.isNaN(val) || val <= 0) return

    const qtyKg =
      weightMode === 'kg'
        ? val
        : Number((val / Number(weightProduct.sale_price)).toFixed(3))

    if (qtyKg <= 0) return
    addProduct(weightProduct, qtyKg)
    notify('ok', `+${qtyKg.toFixed(3)} kg de ${weightProduct.name}`)
    setWeightProduct(null)
    setWeightValue('')
  }

  /* ---------------------------------------------------------
   * Escaneo continuo con Zebra DS22
   * --------------------------------------------------------- */
  useBarcodeScanner({
    enabled: Boolean(activeSession) && !isCheckoutOpen && !weightProduct && !receipt,
    onScan: (rawCode) => {
      const code = sanitizeCode(rawCode)
      const found = products.find((p) => p.barcode === code || p.sku === code)
      if (!found) {
        notify('err', `Código no registrado en inventario: ${code}`)
        return
      }
      handleSelectProduct(found)
    },
  })

  /* ---------------------------------------------------------
   * Totales del carrito y cliente seleccionado
   * --------------------------------------------------------- */
  const subtotal = useMemo(
    () =>
      items.reduce(
        (acc, item) => acc + Number((item.quantity * item.unit_price).toFixed(2)),
        0
      ),
    [items]
  )

  const total = Math.max(0, Number((subtotal - discount).toFixed(2)))

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  )

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return products.slice(0, 24)
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          (p.barcode ?? '').toLowerCase().includes(term) ||
          (p.sku ?? '').toLowerCase().includes(term)
      )
      .slice(0, 24)
  }, [products, search])

  /* ---------------------------------------------------------
   * Abrir modal de cobro
   * --------------------------------------------------------- */
  const openCheckout = () => {
    if (items.length === 0) return
    setCheckoutError(null)
    setSelectedCustomerId('')
    setPaymentMode('single')
    setSingleMethod('efectivo')
    setCashReceived(total.toFixed(2))
    setReferenceCode('')
    setMixedPayments({ efectivo: '', yape: '', plin: '', tarjeta: '', fiado: '' })
    setIsCheckoutOpen(true)
  }

  /* ---------------------------------------------------------
   * Procesar venta atómica vía RPC `process_sale`
   * --------------------------------------------------------- */
  const handleProcessSale = async () => {
    if (!activeSession || items.length === 0) return
    setCheckoutError(null)

    let paymentsPayload: SalePaymentInput[] = []
    let amountPaid = total

    if (paymentMode === 'single') {
      if (singleMethod === 'efectivo') {
        const received = Number(cashReceived)
        if (Number.isNaN(received) || received < total) {
          setCheckoutError(`El efectivo recibido debe ser al menos S/ ${total.toFixed(2)}.`)
          return
        }
        amountPaid = received
        paymentsPayload = [{ payment_method: 'efectivo', amount: total }]
      } else if (singleMethod === 'fiado') {
        if (!selectedCustomerId) {
          setCheckoutError('Selecciona un cliente para registrar una venta al fiado.')
          return
        }
        amountPaid = 0
        paymentsPayload = [{ payment_method: 'fiado', amount: total }]
      } else {
        paymentsPayload = [
          {
            payment_method: singleMethod,
            amount: total,
            reference_code: referenceCode.trim() || null,
          },
        ]
      }
    } else {
      const entries = Object.entries(mixedPayments)
        .map(([method, val]) => ({
          payment_method: method as PaymentMethod,
          amount: Number(val) || 0,
        }))
        .filter((e) => e.amount > 0)

      const sumMixed = Number(
        entries.reduce((acc, e) => acc + e.amount, 0).toFixed(2)
      )

      if (Math.abs(sumMixed - total) > 0.01) {
        setCheckoutError(
          `La suma de los pagos mixtos (S/ ${sumMixed.toFixed(2)}) debe ser igual al total (S/ ${total.toFixed(2)}).`
        )
        return
      }

      const hasFiado = entries.some((e) => e.payment_method === 'fiado')
      if (hasFiado && !selectedCustomerId) {
        setCheckoutError('Selecciona un cliente para incluir un monto al fiado.')
        return
      }

      paymentsPayload = entries
      amountPaid = Number(
        entries
          .filter((e) => e.payment_method !== 'fiado')
          .reduce((acc, e) => acc + e.amount, 0)
          .toFixed(2)
      )
    }

    setProcessingSale(true)

    const itemsPayload = items.map((item) => ({
      product_id: item.product.id,
      quantity: item.quantity,
      unit_price: item.unit_price,
    }))

    const { data, error } = await supabase.rpc('process_sale', {
      p_session_id: activeSession.id,
      p_customer_id: selectedCustomerId || null,
      p_discount: discount,
      p_amount_paid: amountPaid,
      p_items: itemsPayload,
      p_payments: paymentsPayload,
    })

    setProcessingSale(false)

    if (error) {
      setCheckoutError(error.message)
      return
    }

    const result = data as {
      sale_id: string
      ticket_number: number
      total: number
      change_given: number
    }

    setReceipt({
      sale_id: result.sale_id,
      ticket_number: result.ticket_number,
      customer_name: selectedCustomer?.name ?? null,
      total: Number(result.total),
      discount,
      amount_paid: amountPaid,
      change_given: Number(result.change_given),
      created_at: new Date().toISOString(),
      items: items.map((i) => ({
        name: i.product.name,
        unit_type: i.product.unit_type,
        quantity: i.quantity,
        unit_price: i.unit_price,
        subtotal: Number((i.quantity * i.unit_price).toFixed(2)),
      })),
      payments: paymentsPayload,
    })

    setIsCheckoutOpen(false)
    clearCart()
    loadPosData()
  }

  if (loading) {
    return <div className="p-8 text-slate-400">Cargando Punto de Venta...</div>
  }

  if (!activeSession) {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-white">Debes abrir caja antes de vender</h2>
        <p className="text-sm text-slate-400">
          Para evitar descuadres de efectivo, cada venta debe quedar vinculada a un turno de caja abierto.
        </p>
        <Link
          to="/caja"
          className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition"
        >
          Ir a Abrir Caja
        </Link>
      </div>
    )
  }

  const cashChangePreview =
    paymentMode === 'single' && singleMethod === 'efectivo'
      ? Math.max(0, (Number(cashReceived) || 0) - total)
      : 0

  const needsCustomer =
    (paymentMode === 'single' && singleMethod === 'fiado') ||
    (paymentMode === 'mixed' && Number(mixedPayments.fiado) > 0)

  return (
    <div className="grid lg:grid-cols-12 gap-5 h-[calc(100vh-3rem)]">
      {/* COLUMNA IZQUIERDA: Buscador + Catálogo Rápido */}
      <div className="lg:col-span-7 flex flex-col gap-4 overflow-hidden">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-emerald-400" />
              Punto de Venta
            </h2>
            <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
              <ScanBarcode className="w-3.5 h-3.5 text-amber-400" />
              Lector Zebra DS22 activo en segundo plano
            </p>
          </div>

          {feedback && (
            <div
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/15 border-red-500/30 text-red-300'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5" />
              )}
              {feedback.text}
            </div>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar producto por nombre, código o SKU..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-sm text-white focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="flex-1 overflow-y-auto grid sm:grid-cols-2 xl:grid-cols-3 gap-3 content-start pr-1">
          {filteredProducts.map((prod) => (
            <button
              key={prod.id}
              type="button"
              onClick={() => handleSelectProduct(prod)}
              className="text-left p-3.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/60 hover:bg-slate-800/70 transition flex flex-col justify-between gap-2 cursor-pointer"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-sm text-white line-clamp-2">
                    {prod.name}
                  </span>
                  {prod.unit_type === 'weight' && (
                    <Scale className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  )}
                </div>
                <p className="text-[11px] font-mono text-slate-500 mt-1">
                  {prod.barcode ?? prod.sku ?? 'Sin código'}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                <span className="font-bold text-emerald-400 font-mono text-sm">
                  S/ {Number(prod.sale_price).toFixed(2)}
                  {prod.unit_type === 'weight' ? '/kg' : ''}
                </span>
                <span
                  className={`text-[11px] font-mono ${
                    prod.stock <= prod.min_stock ? 'text-amber-400' : 'text-slate-400'
                  }`}
                >
                  Stock: {prod.unit_type === 'weight' ? `${Number(prod.stock).toFixed(2)}kg` : prod.stock}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* COLUMNA DERECHA: Carrito y Resumen de Cobro */}
      <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <span className="font-bold text-white text-sm">
            Ticket Actual ({items.length} ítems)
          </span>
          {items.length > 0 && (
            <button
              type="button"
              onClick={clearCart}
              className="text-xs text-red-400 hover:text-red-300 cursor-pointer"
            >
              Vaciar carrito
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-800 px-4">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 p-6 space-y-2">
              <ScanBarcode className="w-10 h-10 text-slate-700" />
              <p className="text-sm">Escanea un producto con tu Zebra DS22 o selecciónalo a la izquierda.</p>
            </div>
          ) : (
            items.map((item) => {
              const lineTotal = item.quantity * item.unit_price
              const isWeight = item.product.unit_type === 'weight'

              return (
                <div key={item.product.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white truncate">{item.product.name}</p>
                    <p className="text-xs text-slate-400 font-mono">
                      S/ {item.unit_price.toFixed(2)} {isWeight ? '× kg' : 'c/u'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {!isWeight ? (
                      <>
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.product.id, item.quantity - 1)}
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center font-mono text-sm text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.product.id, item.quantity + 1)}
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="px-2 py-1 rounded bg-amber-500/15 text-amber-300 font-mono text-xs">
                        {item.quantity.toFixed(3)} kg
                      </span>
                    )}
                  </div>

                  <div className="text-right w-20">
                    <p className="font-mono font-semibold text-sm text-emerald-400">
                      S/ {lineTotal.toFixed(2)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeItem(item.product.id)}
                    className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )
            })
          )}
        </div>

        <div className="p-4 border-t border-slate-800 bg-slate-900/95 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Subtotal</span>
            <span className="font-mono">S/ {subtotal.toFixed(2)}</span>
          </div>

          <div className="flex items-center justify-between gap-4 text-xs text-slate-400">
            <span>Descuento (S/)</span>
            <input
              type="number"
              step="0.10"
              min="0"
              value={discount || ''}
              onChange={(e) => setDiscount(Number(e.target.value) || 0)}
              placeholder="0.00"
              className="w-24 px-2 py-1 rounded bg-slate-800 border border-slate-700 text-right font-mono text-white text-xs focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800">
            <span className="font-bold text-white">TOTAL A COBRAR</span>
            <span className="text-2xl font-bold font-mono text-emerald-400">
              S/ {total.toFixed(2)}
            </span>
          </div>

          <button
            type="button"
            disabled={items.length === 0}
            onClick={openCheckout}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-sm transition cursor-pointer"
          >
            Cobrar S/ {total.toFixed(2)}
          </button>
        </div>
      </div>

      {/* =========================================================
       * MODAL 1: VENTA A GRANEL (POR MONTO S/ O POR KG)
       * ========================================================= */}
      {weightProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-white flex items-center gap-2">
                <Scale className="w-5 h-5 text-amber-400" />
                Venta a Granel
              </h3>
              <button
                type="button"
                onClick={() => setWeightProduct(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-sm text-slate-300">
              <p className="font-semibold text-white">{weightProduct.name}</p>
              <p className="text-xs text-slate-400">
                Precio: S/ {Number(weightProduct.sale_price).toFixed(2)} por kg
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setWeightMode('soles')}
                className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                  weightMode === 'soles'
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                Por Monto (S/)
              </button>
              <button
                type="button"
                onClick={() => setWeightMode('kg')}
                className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                  weightMode === 'kg'
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                Por Peso (Kg)
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-300">
                {weightMode === 'soles' ? '¿Cuántos soles lleva?' : '¿Cuántos kilos lleva?'}
              </label>
              <input
                type="number"
                step={weightMode === 'soles' ? '0.10' : '0.005'}
                min="0"
                autoFocus
                value={weightValue}
                onChange={(e) => setWeightValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleConfirmWeight()}
                placeholder={weightMode === 'soles' ? 'Ej. 4.00' : 'Ej. 0.500'}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-lg font-mono text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            {Number(weightValue) > 0 && (
              <div className="p-3 rounded-lg bg-slate-800 text-xs text-slate-300 flex justify-between font-mono">
                <span>Equivalente:</span>
                <span className="text-emerald-400 font-bold">
                  {weightMode === 'soles'
                    ? `${(Number(weightValue) / Number(weightProduct.sale_price)).toFixed(3)} kg`
                    : `S/ ${(Number(weightValue) * Number(weightProduct.sale_price)).toFixed(2)}`}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleConfirmWeight}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm cursor-pointer"
            >
              Agregar al Carrito
            </button>
          </div>
        </div>
      )}

      {/* =========================================================
       * MODAL 2: COBRO (PAGO SIMPLE O MIXTO + FIADO)
       * ========================================================= */}
      {isCheckoutOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Procesar Cobro</h3>
              <button
                type="button"
                onClick={() => setIsCheckoutOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-800/80 flex items-center justify-between">
              <span className="text-sm text-slate-300">Total a pagar</span>
              <span className="text-2xl font-bold font-mono text-emerald-400">
                S/ {total.toFixed(2)}
              </span>
            </div>

            {checkoutError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
                {checkoutError}
              </div>
            )}

            {/* Selector de Cliente (obligatorio si hay Fiado) */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">
                Cliente {needsCustomer ? <span className="text-amber-400">* (Requerido para fiado)</span> : '(opcional)'}
              </label>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className={`w-full px-3 py-2 rounded-lg bg-slate-800 border text-sm text-white focus:outline-none ${
                  needsCustomer && !selectedCustomerId
                    ? 'border-amber-500'
                    : 'border-slate-700 focus:border-emerald-500'
                }`}
              >
                <option value="">Cliente general / Público</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {Number(c.current_debt) > 0 ? `(Deuda: S/ ${Number(c.current_debt).toFixed(2)})` : ''}
                  </option>
                ))}
              </select>

              {selectedCustomer && (
                <p className="text-[11px] text-slate-400 font-mono">
                  Deuda actual: S/ {Number(selectedCustomer.current_debt).toFixed(2)} · Límite:{' '}
                  {Number(selectedCustomer.credit_limit) > 0
                    ? `S/ ${Number(selectedCustomer.credit_limit).toFixed(2)}`
                    : 'Sin límite'}
                </p>
              )}
            </div>

            {/* Selector Pago Simple vs Mixto */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMode('single')}
                className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                  paymentMode === 'single'
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                Un solo método
              </button>
              <button
                type="button"
                onClick={() => setPaymentMode('mixed')}
                className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                  paymentMode === 'mixed'
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                Pago Mixto
              </button>
            </div>

            {paymentMode === 'single' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSingleMethod(opt.id)}
                      className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium border cursor-pointer ${
                        opt.id === 'fiado' ? 'col-span-2' : ''
                      } ${
                        singleMethod === opt.id
                          ? opt.id === 'fiado'
                            ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                            : 'bg-sky-600/20 border-sky-500 text-sky-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {opt.id === 'efectivo' && <Banknote className="w-4 h-4" />}
                      {(opt.id === 'yape' || opt.id === 'plin') && (
                        <Smartphone className="w-4 h-4" />
                      )}
                      {opt.id === 'tarjeta' && <CreditCard className="w-4 h-4" />}
                      {opt.id === 'fiado' && <BookOpen className="w-4 h-4" />}
                      {opt.label}
                    </button>
                  ))}
                </div>

                {singleMethod === 'efectivo' && (
                  <div className="space-y-2">
                    <label className="text-xs text-slate-300">Efectivo recibido (S/)</label>
                    <input
                      type="number"
                      step="0.10"
                      min="0"
                      autoFocus
                      value={cashReceived}
                      onChange={(e) => setCashReceived(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xl font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                    <div className="flex justify-between items-center text-sm pt-1">
                      <span className="text-slate-400">Vuelto a entregar:</span>
                      <span className="font-mono font-bold text-amber-400 text-lg">
                        S/ {cashChangePreview.toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}

                {(singleMethod === 'yape' ||
                  singleMethod === 'plin' ||
                  singleMethod === 'tarjeta') && (
                  <div className="space-y-1">
                    <label className="text-xs text-slate-300">
                      N° de operación / referencia (opcional)
                    </label>
                    <input
                      type="text"
                      value={referenceCode}
                      onChange={(e) => setReferenceCode(e.target.value)}
                      placeholder="Ej. 0048291"
                      className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                {singleMethod === 'fiado' && (
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                    El monto total (S/ {total.toFixed(2)}) se sumará a la cuenta por cobrar del cliente seleccionado.
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {PAYMENT_OPTIONS.map((opt) => (
                  <div key={opt.id} className="flex items-center justify-between gap-3">
                    <label className="text-sm text-slate-300 w-24">{opt.label}</label>
                    <input
                      type="number"
                      step="0.10"
                      min="0"
                      value={mixedPayments[opt.id]}
                      onChange={(e) =>
                        setMixedPayments((prev) => ({ ...prev, [opt.id]: e.target.value }))
                      }
                      placeholder="0.00"
                      className="flex-1 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-right font-mono text-white text-sm focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={processingSale}
              onClick={handleProcessSale}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
            >
              {processingSale ? 'Registrando venta...' : 'Confirmar Venta'}
            </button>
          </div>
        </div>
      )}

      {/* =========================================================
       * MODAL 3: TICKET DE VENTA (LISTO PARA IMPRESORA TÉRMICA)
       * ========================================================= */}
      {receipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div
              id="thermal-receipt"
              className="bg-white text-black rounded-xl p-4 font-mono text-xs space-y-2"
            >
              <div className="text-center border-b border-dashed border-black pb-2">
                <p className="font-bold text-sm">ABARROTES POS</p>
                <p>Ticket Interno #{String(receipt.ticket_number).padStart(6, '0')}</p>
                <p>{new Date(receipt.created_at).toLocaleString('es-PE')}</p>
                {receipt.customer_name && <p className="mt-1">Cliente: {receipt.customer_name}</p>}
              </div>

              <div className="border-b border-dashed border-black pb-2 space-y-1">
                {receipt.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span className="truncate">
                      {item.unit_type === 'weight'
                        ? `${item.quantity.toFixed(3)}kg`
                        : `${item.quantity}x`}{' '}
                      {item.name}
                    </span>
                    <span className="shrink-0">S/ {item.subtotal.toFixed(2)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-0.5">
                {receipt.discount > 0 && (
                  <div className="flex justify-between">
                    <span>Descuento:</span>
                    <span>- S/ {receipt.discount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm">
                  <span>TOTAL:</span>
                  <span>S/ {receipt.total.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Recibido:</span>
                  <span>S/ {receipt.amount_paid.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Vuelto:</span>
                  <span>S/ {receipt.change_given.toFixed(2)}</span>
                </div>
              </div>

              <div className="border-t border-dashed border-black pt-2 text-center text-[11px]">
                <p>
                  Pago:{' '}
                  {receipt.payments
                    .map((p) => `${p.payment_method.toUpperCase()} S/${p.amount.toFixed(2)}`)
                    .join(' + ')}
                </p>
                <p className="mt-1">¡Gracias por su compra!</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-medium cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Imprimir
              </button>
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer"
              >
                Nueva Venta
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}