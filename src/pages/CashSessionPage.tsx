/* =========================================================
 * MÓDULO DE CAJA Y TURNOS (APERTURA, MOVIMIENTOS Y ARQUEO)
 * - Apertura de caja con monto inicial (sencillo).
 * - Resumen en tiempo real separado por método de pago.
 * - Registro de entradas y salidas de efectivo.
 * - Cierre de turno con cálculo de sobrante / faltante.
 * ========================================================= */
import { useEffect, useState } from 'react'
import type { SyntheticEvent } from 'react'
import {
  Wallet,
  LockOpen,
  Lock,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  AlertTriangle,
  History,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { CashMovement, CashSession } from '../types/database'

interface SessionSummary {
  efectivo: number
  yape: number
  plin: number
  tarjeta: number
  fiado: number
  salesCount: number
  cashIn: number
  cashOut: number
}

const EMPTY_SUMMARY: SessionSummary = {
  efectivo: 0,
  yape: 0,
  plin: 0,
  tarjeta: 0,
  fiado: 0,
  salesCount: 0,
  cashIn: 0,
  cashOut: 0,
}

export function CashSessionPage() {
  const { session: authSession } = useAuth()
  const [activeSession, setActiveSession] = useState<CashSession | null>(null)
  const [history, setHistory] = useState<CashSession[]>([])
  const [movements, setMovements] = useState<CashMovement[]>([])
  const [summary, setSummary] = useState<SessionSummary>(EMPTY_SUMMARY)
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<string | null>(null)

  // Formulario apertura
  const [openingAmount, setOpeningAmount] = useState('100')
  const [openingNotes, setOpeningNotes] = useState('')

  // Formulario movimiento manual (entrada / salida)
  const [movType, setMovType] = useState<'in' | 'out'>('out')
  const [movAmount, setMovAmount] = useState('')
  const [movReason, setMovReason] = useState('')

  // Formulario cierre / arqueo
  const [countedCash, setCountedCash] = useState('')
  const [closingNotes, setClosingNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 3500)
  }

  /* ---------------------------------------------------------
   * Cargar sesión abierta, resumen financiero e historial
   * --------------------------------------------------------- */
  const fetchCashData = async () => {
    setLoading(true)

    const [openRes, historyRes] = await Promise.all([
      supabase
        .from('cash_sessions')
        .select('*')
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('cash_sessions')
        .select('*')
        .eq('status', 'closed')
        .order('closed_at', { ascending: false })
        .limit(10),
    ])

    const current = (openRes.data as CashSession | null) ?? null
    setActiveSession(current)
    setHistory((historyRes.data as CashSession[]) ?? [])

    if (!current) {
      setMovements([])
      setSummary(EMPTY_SUMMARY)
      setLoading(false)
      return
    }

    const [salesRes, movRes, custPayRes] = await Promise.all([
      supabase
        .from('sales')
        .select('id, status, sale_payments(payment_method, amount)')
        .eq('session_id', current.id)
        .eq('status', 'completed'),
      supabase
        .from('cash_movements')
        .select('*')
        .eq('session_id', current.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('customer_payments')
        .select('payment_method, amount')
        .eq('session_id', current.id),
    ])

    const nextSummary: SessionSummary = {
      ...EMPTY_SUMMARY,
      salesCount: salesRes.data?.length ?? 0,
    }

    // Sumar pagos de ventas
    type SaleRow = {
      sale_payments: { payment_method: string; amount: number }[] | null
    }
    ;((salesRes.data as SaleRow[]) ?? []).forEach((sale) => {
      ;(sale.sale_payments ?? []).forEach((p) => {
        const amt = Number(p.amount)
        if (p.payment_method === 'efectivo') nextSummary.efectivo += amt
        if (p.payment_method === 'yape') nextSummary.yape += amt
        if (p.payment_method === 'plin') nextSummary.plin += amt
        if (p.payment_method === 'tarjeta') nextSummary.tarjeta += amt
        if (p.payment_method === 'fiado') nextSummary.fiado += amt
      })
    })

    // Sumar abonos de clientes (fiados cobrados en este turno)
    ;((custPayRes.data as { payment_method: string; amount: number }[]) ?? []).forEach(
      (cp) => {
        const amt = Number(cp.amount)
        if (cp.payment_method === 'efectivo') nextSummary.efectivo += amt
        if (cp.payment_method === 'yape') nextSummary.yape += amt
        if (cp.payment_method === 'plin') nextSummary.plin += amt
        if (cp.payment_method === 'tarjeta') nextSummary.tarjeta += amt
      }
    )

    // Sumar movimientos manuales de caja
    const movList = (movRes.data as CashMovement[]) ?? []
    movList.forEach((m) => {
      if (m.movement_type === 'in') nextSummary.cashIn += Number(m.amount)
      else nextSummary.cashOut += Number(m.amount)
    })

    setMovements(movList)
    setSummary(nextSummary)
    setLoading(false)
  }

  useEffect(() => {
    fetchCashData()
  }, [])

  const expectedCash = activeSession
    ? Number(activeSession.opening_amount) +
      summary.efectivo +
      summary.cashIn -
      summary.cashOut
    : 0

  const totalSales =
    summary.efectivo + summary.yape + summary.plin + summary.tarjeta + summary.fiado

  /* ---------------------------------------------------------
   * Abrir turno de caja
   * --------------------------------------------------------- */
  const handleOpenCash = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!authSession) return

    const amount = Number(openingAmount)
    if (Number.isNaN(amount) || amount < 0) return

    setSubmitting(true)
    const { error } = await supabase.from('cash_sessions').insert({
      user_id: authSession.user.id,
      opening_amount: amount,
      notes: openingNotes.trim() || null,
      status: 'open',
    })
    setSubmitting(false)

    if (!error) {
      setOpeningNotes('')
      showToast('Caja abierta correctamente. Ya puedes realizar ventas en el POS.')
      fetchCashData()
    }
  }

  /* ---------------------------------------------------------
   * Registrar entrada o salida manual de efectivo
   * --------------------------------------------------------- */
  const handleAddMovement = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!activeSession || !authSession) return

    const amount = Number(movAmount)
    if (Number.isNaN(amount) || amount <= 0 || !movReason.trim()) return

    setSubmitting(true)
    const { error } = await supabase.from('cash_movements').insert({
      session_id: activeSession.id,
      user_id: authSession.user.id,
      movement_type: movType,
      amount,
      reason: movReason.trim(),
    })
    setSubmitting(false)

    if (!error) {
      setMovAmount('')
      setMovReason('')
      showToast('Movimiento de efectivo registrado.')
      fetchCashData()
    }
  }

  /* ---------------------------------------------------------
   * Cerrar turno de caja (Arqueo)
   * --------------------------------------------------------- */
  const handleCloseCash = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!activeSession) return

    const counted = Number(countedCash)
    if (Number.isNaN(counted) || counted < 0) return

    const diff = Number((counted - expectedCash).toFixed(2))

    setSubmitting(true)
    const { error } = await supabase
      .from('cash_sessions')
      .update({
        closed_at: new Date().toISOString(),
        expected_cash: Number(expectedCash.toFixed(2)),
        counted_cash: counted,
        difference: diff,
        notes: closingNotes.trim() || activeSession.notes,
        status: 'closed',
      })
      .eq('id', activeSession.id)
    setSubmitting(false)

    if (!error) {
      setCountedCash('')
      setClosingNotes('')
      showToast('Turno de caja cerrado y arqueo guardado.')
      fetchCashData()
    }
  }

  if (loading) {
    return <div className="p-8 text-slate-400">Cargando estado de caja...</div>
  }

  const countedNum = countedCash === '' ? null : Number(countedCash)
  const previewDiff = countedNum !== null ? countedNum - expectedCash : null

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <Wallet className="w-6 h-6 text-emerald-400" />
            Caja y Turnos
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Control de apertura, ingresos/egresos de efectivo y arqueo diario.
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border ${
            activeSession
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
          }`}
        >
          {activeSession ? <LockOpen className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          {activeSession ? 'CAJA ABIERTA' : 'CAJA CERRADA'}
        </span>
      </div>

      {toast && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Caso 1: Caja cerrada -> Formulario de Apertura */}
      {!activeSession ? (
        <form
          onSubmit={handleOpenCash}
          className="max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-white">Abrir Turno de Caja</h3>
            <p className="text-xs text-slate-400">
              Ingresa el efectivo inicial (sencillo) con el que arrancas el día.
            </p>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Fondo inicial en efectivo (S/)</label>
            <input
              type="number"
              step="0.10"
              min="0"
              required
              value={openingAmount}
              onChange={(e) => setOpeningAmount(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-white text-lg font-mono focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Observación (opcional)</label>
            <input
              type="text"
              value={openingNotes}
              onChange={(e) => setOpeningNotes(e.target.value)}
              placeholder="Ej. Turno mañana"
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm cursor-pointer"
          >
            {submitting ? 'Abriendo...' : 'Abrir Caja'}
          </button>
        </form>
      ) : (
        /* Caso 2: Caja abierta -> Resumen + Movimientos + Arqueo */
        <div className="space-y-6">
          {/* Tarjetas de resumen */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400">Efectivo Esperado en Cajón</p>
              <p className="text-2xl font-bold text-emerald-400 font-mono mt-1">
                S/ {expectedCash.toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Inicio: S/ {Number(activeSession.opening_amount).toFixed(2)}
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400">Ventas en Efectivo</p>
              <p className="text-xl font-bold text-white font-mono mt-1">
                S/ {summary.efectivo.toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                {summary.salesCount} ticket(s) hoy
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400">Yape / Plin</p>
              <p className="text-xl font-bold text-purple-400 font-mono mt-1">
                S/ {(summary.yape + summary.plin).toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Yape: {summary.yape.toFixed(2)} · Plin: {summary.plin.toFixed(2)}
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400">Tarjeta / Fiado</p>
              <p className="text-xl font-bold text-sky-400 font-mono mt-1">
                S/ {(summary.tarjeta + summary.fiado).toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Tarj: {summary.tarjeta.toFixed(2)} · Fiado: {summary.fiado.toFixed(2)}
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-400">Total Recaudado</p>
              <p className="text-xl font-bold text-amber-400 font-mono mt-1">
                S/ {totalSales.toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                +Entr: {summary.cashIn.toFixed(2)} / -Sal: {summary.cashOut.toFixed(2)}
              </p>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            {/* Movimientos manuales de caja */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <h3 className="font-bold text-white">Entradas y Salidas de Efectivo</h3>
              <form onSubmit={handleAddMovement} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMovType('out')}
                    className={`flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium border cursor-pointer ${
                      movType === 'out'
                        ? 'bg-red-500/15 border-red-500/40 text-red-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <ArrowUpCircle className="w-4 h-4" />
                    Salida (Gasto)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovType('in')}
                    className={`flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium border cursor-pointer ${
                      movType === 'in'
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <ArrowDownCircle className="w-4 h-4" />
                    Entrada (Sencillo)
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    step="0.10"
                    min="0.10"
                    required
                    value={movAmount}
                    onChange={(e) => setMovAmount(e.target.value)}
                    placeholder="Monto S/"
                    className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    required
                    value={movReason}
                    onChange={(e) => setMovReason(e.target.value)}
                    placeholder="Motivo (ej. Pago distribuidor pan)"
                    className="col-span-2 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-medium cursor-pointer"
                >
                  Registrar Movimiento
                </button>
              </form>

              {movements.length > 0 && (
                <ul className="divide-y divide-slate-800 pt-2 max-h-48 overflow-y-auto">
                  {movements.map((m) => (
                    <li key={m.id} className="py-2 flex items-center justify-between text-sm">
                      <div>
                        <p className="text-slate-200">{m.reason}</p>
                        <p className="text-[11px] text-slate-500">
                          {new Date(m.created_at).toLocaleTimeString('es-PE')}
                        </p>
                      </div>
                      <span
                        className={`font-mono font-semibold ${
                          m.movement_type === 'in' ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {m.movement_type === 'in' ? '+' : '-'} S/ {Number(m.amount).toFixed(2)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Arqueo y Cierre de Caja */}
            <form
              onSubmit={handleCloseCash}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
            >
              <div>
                <h3 className="font-bold text-white">Cierre de Turno y Arqueo</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Cuenta el dinero físico en tu cajón e ingrésalo para cerrar el turno.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-800/70 flex items-center justify-between text-sm">
                <span className="text-slate-300">Efectivo esperado según sistema:</span>
                <span className="font-mono font-bold text-emerald-400">
                  S/ {expectedCash.toFixed(2)}
                </span>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">
                  Efectivo contado físicamente (S/) *
                </label>
                <input
                  type="number"
                  step="0.10"
                  min="0"
                  required
                  value={countedCash}
                  onChange={(e) => setCountedCash(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-lg font-mono text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {previewDiff !== null && (
                <div
                  className={`p-3 rounded-xl text-sm flex items-center justify-between border ${
                    Math.abs(previewDiff) < 0.01
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : previewDiff > 0
                        ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-300'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    {Math.abs(previewDiff) < 0.01
                      ? 'Caja cuadrada exactamente'
                      : previewDiff > 0
                        ? 'Sobrante en caja'
                        : 'Faltante en caja'}
                  </span>
                  <span className="font-mono font-bold">
                    {previewDiff > 0 ? '+' : ''} S/ {previewDiff.toFixed(2)}
                  </span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Notas de cierre</label>
                <input
                  type="text"
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Opcional"
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold text-sm cursor-pointer"
              >
                {submitting ? 'Cerrando...' : 'Cerrar Turno de Caja'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Historial de últimos cierres */}
      {history.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center gap-2 text-sm font-semibold text-white">
            <History className="w-4 h-4 text-slate-400" />
            Últimos Cierres de Caja
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase text-slate-400">
                  <th className="py-2.5 px-4">Apertura</th>
                  <th className="py-2.5 px-4">Cierre</th>
                  <th className="py-2.5 px-4 text-right">Inicial</th>
                  <th className="py-2.5 px-4 text-right">Esperado</th>
                  <th className="py-2.5 px-4 text-right">Contado</th>
                  <th className="py-2.5 px-4 text-right">Diferencia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 text-slate-300">
                      {new Date(h.opened_at).toLocaleString('es-PE')}
                    </td>
                    <td className="py-2.5 px-4 text-slate-300">
                      {h.closed_at ? new Date(h.closed_at).toLocaleString('es-PE') : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-400">
                      S/ {Number(h.opening_amount).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-200">
                      S/ {Number(h.expected_cash ?? 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-white">
                      S/ {Number(h.counted_cash ?? 0).toFixed(2)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono font-semibold ${
                        Number(h.difference ?? 0) === 0
                          ? 'text-emerald-400'
                          : Number(h.difference ?? 0) > 0
                            ? 'text-sky-400'
                            : 'text-red-400'
                      }`}
                    >
                      S/ {Number(h.difference ?? 0).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}