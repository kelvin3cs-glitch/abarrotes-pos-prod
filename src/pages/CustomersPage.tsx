/* =========================================================
 * MÓDULO DE CLIENTES Y FIADOS (CUENTAS POR COBRAR)
 * - CRUD completo de clientes con límite de crédito.
 * - Registro de abonos vía RPC `register_customer_payment`
 *   vinculado automáticamente al turno de caja abierto.
 * - Visor de Estado de Cuenta (cargos por fiado y abonos).
 * ========================================================= */
import { useEffect, useMemo, useState } from 'react'
import type { SyntheticEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Users,
  Plus,
  Search,
  Edit2,
  HandCoins,
  History,
  X,
  CheckCircle2,
  AlertTriangle,
  Banknote,
  Smartphone,
  CreditCard,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import type {
  CashPaymentMethod,
  CashSession,
  Customer,
  CustomerPayment,
} from '../types/database'

interface CustomerFormState {
  name: string
  document_number: string
  phone: string
  credit_limit: string
  is_active: boolean
}

const EMPTY_FORM: CustomerFormState = {
  name: '',
  document_number: '',
  phone: '',
  credit_limit: '0',
  is_active: true,
}

interface AccountLedgerEntry {
  id: string
  date: string
  type: 'fiado' | 'abono'
  amount: number
  detail: string
}

const PAYMENT_METHODS: { id: CashPaymentMethod; label: string }[] = [
  { id: 'efectivo', label: 'Efectivo' },
  { id: 'yape', label: 'Yape' },
  { id: 'plin', label: 'Plin' },
  { id: 'tarjeta', label: 'Tarjeta' },
]

export function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [activeSession, setActiveSession] = useState<CashSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<string | null>(null)

  // Filtros
  const [search, setSearch] = useState('')
  const [onlyWithDebt, setOnlyWithDebt] = useState(false)

  // Modal Crear / Editar Cliente
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Modal Registrar Abono
  const [payingCustomer, setPayingCustomer] = useState<Customer | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState<CashPaymentMethod>('efectivo')
  const [payNotes, setPayNotes] = useState('')
  const [payError, setPayError] = useState<string | null>(null)
  const [submittingPay, setSubmittingPay] = useState(false)

  // Modal Estado de Cuenta (Historial)
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null)
  const [ledger, setLedger] = useState<AccountLedgerEntry[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(null), 3500)
  }

  /* ---------------------------------------------------------
   * Cargar clientes y verificar sesión de caja abierta
   * --------------------------------------------------------- */
  const fetchData = async () => {
    setLoading(true)
    const [custRes, sessionRes] = await Promise.all([
      supabase.from('customers').select('*').order('name'),
      supabase
        .from('cash_sessions')
        .select('*')
        .eq('status', 'open')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

    if (custRes.data) setCustomers(custRes.data as Customer[])
    setActiveSession((sessionRes.data as CashSession | null) ?? null)
    setLoading(false)
  }

  useEffect(() => {
    fetchData()
  }, [])

  /* ---------------------------------------------------------
   * CRUD de Clientes
   * --------------------------------------------------------- */
  const openCreateModal = () => {
    setEditingCustomer(null)
    setFormError(null)
    setForm(EMPTY_FORM)
    setIsModalOpen(true)
  }

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer)
    setFormError(null)
    setForm({
      name: customer.name,
      document_number: customer.document_number ?? '',
      phone: customer.phone ?? '',
      credit_limit: String(customer.credit_limit),
      is_active: customer.is_active,
    })
    setIsModalOpen(true)
  }

  const handleSaveCustomer = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    setFormError(null)

    if (!form.name.trim()) {
      setFormError('El nombre del cliente es obligatorio.')
      return
    }

    const creditLimit = Number(form.credit_limit)
    if (Number.isNaN(creditLimit) || creditLimit < 0) {
      setFormError('Ingresa un límite de crédito válido (0 para sin límite).')
      return
    }

    setSaving(true)
    const payload = {
      name: form.name.trim(),
      document_number: form.document_number.trim() || null,
      phone: form.phone.trim() || null,
      credit_limit: creditLimit,
      is_active: form.is_active,
    }

    const { error } = editingCustomer
      ? await supabase.from('customers').update(payload).eq('id', editingCustomer.id)
      : await supabase.from('customers').insert(payload)

    setSaving(false)

    if (error) {
      setFormError(
        error.code === '23505'
          ? 'Ya existe otro cliente con ese mismo DNI / RUC.'
          : error.message
      )
      return
    }

    setIsModalOpen(false)
    showToast(editingCustomer ? 'Cliente actualizado.' : 'Cliente registrado correctamente.')
    fetchData()
  }

  /* ---------------------------------------------------------
   * Registrar Abono vía RPC `register_customer_payment`
   * --------------------------------------------------------- */
  const openPaymentModal = (customer: Customer) => {
    setPayingCustomer(customer)
    setPayAmount(Number(customer.current_debt).toFixed(2))
    setPayMethod('efectivo')
    setPayNotes('')
    setPayError(null)
  }

  const handleRegisterPayment = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!payingCustomer || !activeSession) return
    setPayError(null)

    const amount = Number(payAmount)
    if (Number.isNaN(amount) || amount <= 0) {
      setPayError('Ingresa un monto mayor a S/ 0.00.')
      return
    }
    if (amount > Number(payingCustomer.current_debt)) {
      setPayError(
        `El abono no puede superar la deuda actual (S/ ${Number(payingCustomer.current_debt).toFixed(2)}).`
      )
      return
    }

    setSubmittingPay(true)
    const { data, error } = await supabase.rpc('register_customer_payment', {
      p_customer_id: payingCustomer.id,
      p_session_id: activeSession.id,
      p_payment_method: payMethod,
      p_amount: amount,
      p_notes: payNotes.trim() || null,
    })
    setSubmittingPay(false)

    if (error) {
      setPayError(error.message)
      return
    }

    const newDebt = Number(data ?? 0)
    setPayingCustomer(null)
    showToast(
      `Abono de S/ ${amount.toFixed(2)} registrado. Nuevo saldo de ${payingCustomer.name}: S/ ${newDebt.toFixed(2)}.`
    )
    fetchData()
  }

  /* ---------------------------------------------------------
   * Cargar Estado de Cuenta (Ventas al fiado + Abonos)
   * --------------------------------------------------------- */
  const openHistoryModal = async (customer: Customer) => {
    setHistoryCustomer(customer)
    setLoadingHistory(true)

    const [salesRes, payRes] = await Promise.all([
      supabase
        .from('sales')
        .select('id, ticket_number, created_at, status, sale_payments(payment_method, amount)')
        .eq('customer_id', customer.id)
        .eq('status', 'completed')
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('customer_payments')
        .select('*')
        .eq('customer_id', customer.id)
        .order('created_at', { ascending: false })
        .limit(40),
    ])

    const entries: AccountLedgerEntry[] = []

    type SaleCreditRow = {
      id: string
      ticket_number: number
      created_at: string
      sale_payments: { payment_method: string; amount: number }[] | null
    }

    ;((salesRes.data as SaleCreditRow[]) ?? []).forEach((sale) => {
      const fiadoAmount = (sale.sale_payments ?? [])
        .filter((p) => p.payment_method === 'fiado')
        .reduce((acc, p) => acc + Number(p.amount), 0)

      if (fiadoAmount > 0) {
        entries.push({
          id: `sale-${sale.id}`,
          date: sale.created_at,
          type: 'fiado',
          amount: fiadoAmount,
          detail: `Compra al fiado — Ticket #${String(sale.ticket_number).padStart(6, '0')}`,
        })
      }
    })

    ;((payRes.data as CustomerPayment[]) ?? []).forEach((pay) => {
      entries.push({
        id: `pay-${pay.id}`,
        date: pay.created_at,
        type: 'abono',
        amount: Number(pay.amount),
        detail: `Abono (${pay.payment_method.toUpperCase()})${pay.notes ? ` · ${pay.notes}` : ''}`,
      })
    })

    entries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    setLedger(entries)
    setLoadingHistory(false)
  }

  /* ---------------------------------------------------------
   * Totales y filtros
   * --------------------------------------------------------- */
  const stats = useMemo(() => {
    const withDebt = customers.filter((c) => Number(c.current_debt) > 0)
    const totalDebt = withDebt.reduce((acc, c) => acc + Number(c.current_debt), 0)
    return {
      totalCustomers: customers.length,
      debtorsCount: withDebt.length,
      totalDebt,
    }
  }, [customers])

  const filteredCustomers = useMemo(() => {
    const term = search.trim().toLowerCase()
    return customers.filter((c) => {
      if (onlyWithDebt && Number(c.current_debt) <= 0) return false
      if (!term) return true
      return (
        c.name.toLowerCase().includes(term) ||
        (c.document_number ?? '').toLowerCase().includes(term) ||
        (c.phone ?? '').toLowerCase().includes(term)
      )
    })
  }, [customers, search, onlyWithDebt])

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <Users className="w-6 h-6 text-emerald-400" />
            Clientes y Fiados
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Control de líneas de crédito, cuentas por cobrar y abonos en caja.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nuevo Cliente
        </button>
      </div>

      {toast && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Tarjetas de resumen */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Clientes Registrados</p>
          <p className="text-2xl font-bold text-white font-mono mt-1">{stats.totalCustomers}</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Clientes con Saldo Pendiente</p>
          <p className="text-2xl font-bold text-amber-400 font-mono mt-1">{stats.debtorsCount}</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-400">Total por Cobrar (Fiados)</p>
          <p className="text-2xl font-bold text-red-400 font-mono mt-1">
            S/ {stats.totalDebt.toFixed(2)}
          </p>
        </div>
      </div>

      {/* Filtros */}
      <div className="grid sm:grid-cols-12 gap-3 bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="sm:col-span-9 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente por nombre, DNI/RUC o teléfono..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="sm:col-span-3">
          <button
            type="button"
            onClick={() => setOnlyWithDebt((prev) => !prev)}
            className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium border transition cursor-pointer ${
              onlyWithDebt
                ? 'bg-red-500/20 border-red-500/40 text-red-300'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <HandCoins className="w-4 h-4" />
            Solo con deuda ({stats.debtorsCount})
          </button>
        </div>
      </div>

      {/* Tabla de clientes */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/80 text-xs uppercase text-slate-400">
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">DNI / RUC</th>
                <th className="py-3 px-4">Teléfono</th>
                <th className="py-3 px-4 text-right">Límite Crédito</th>
                <th className="py-3 px-4 text-right">Deuda Actual</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Cargando clientes...
                  </td>
                </tr>
              ) : filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No hay clientes para mostrar. Registra tu primer cliente con{' '}
                    <span className="text-emerald-400 font-medium">Nuevo Cliente</span>.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((c) => {
                  const debt = Number(c.current_debt)
                  const limit = Number(c.credit_limit)
                  return (
                    <tr key={c.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-3 px-4">
                        <div className="font-medium text-white">{c.name}</div>
                        {!c.is_active && (
                          <span className="text-[11px] text-slate-500">Inactivo</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-300">
                        {c.document_number ?? '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-300">{c.phone ?? '—'}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-400">
                        {limit > 0 ? `S/ ${limit.toFixed(2)}` : 'Sin límite'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded font-mono text-xs font-bold ${
                            debt > 0
                              ? 'bg-red-500/15 text-red-400 border border-red-500/30'
                              : 'bg-emerald-500/10 text-emerald-400'
                          }`}
                        >
                          S/ {debt.toFixed(2)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {debt > 0 && (
                            <button
                              type="button"
                              onClick={() => openPaymentModal(c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              <HandCoins className="w-3.5 h-3.5" />
                              Abonar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openHistoryModal(c)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" />
                            Estado
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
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
       * MODAL 1: CREAR / EDITAR CLIENTE
       * ========================================================= */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h3 className="text-lg font-bold text-white">
                {editingCustomer ? 'Editar Cliente' : 'Nuevo Cliente'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomer} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
                  {formError}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Nombre completo *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ej. María López Quispe"
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">DNI / RUC (opcional)</label>
                  <input
                    type="text"
                    maxLength={11}
                    value={form.document_number}
                    onChange={(e) => setForm({ ...form, document_number: e.target.value })}
                    placeholder="45128930"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Teléfono / WhatsApp</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="949 123 456"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">
                  Límite de crédito (S/) — deja 0 para sin límite
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={form.credit_limit}
                  onChange={(e) => setForm({ ...form, credit_limit: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                  className="rounded border-slate-600 accent-emerald-500"
                />
                Cliente activo
              </label>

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
                  {saving ? 'Guardando...' : 'Guardar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================
       * MODAL 2: REGISTRAR ABONO DE FIADO
       * ========================================================= */}
      {payingCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <HandCoins className="w-5 h-5 text-emerald-400" />
                Registrar Abono
              </h3>
              <button
                type="button"
                onClick={() => setPayingCustomer(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!activeSession ? (
              <div className="p-6 text-center space-y-4">
                <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto" />
                <p className="text-sm text-slate-300">
                  Debes tener un turno de caja abierto para recibir abonos de clientes.
                </p>
                <Link
                  to="/caja"
                  className="inline-block px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm"
                >
                  Ir a Abrir Caja
                </Link>
              </div>
            ) : (
              <form onSubmit={handleRegisterPayment} className="p-6 space-y-4">
                <div className="p-3.5 rounded-xl bg-slate-800/80 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-white">{payingCustomer.name}</p>
                    <p className="text-xs text-slate-400">Deuda pendiente</p>
                  </div>
                  <span className="text-xl font-bold font-mono text-red-400">
                    S/ {Number(payingCustomer.current_debt).toFixed(2)}
                  </span>
                </div>

                {payError && (
                  <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
                    {payError}
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-300">Monto a abonar (S/) *</label>
                    <button
                      type="button"
                      onClick={() => setPayAmount(Number(payingCustomer.current_debt).toFixed(2))}
                      className="text-xs text-emerald-400 hover:underline cursor-pointer"
                    >
                      Pagar deuda total
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.10"
                    min="0.10"
                    max={Number(payingCustomer.current_debt)}
                    required
                    autoFocus
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xl font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Método de pago</label>
                  <div className="grid grid-cols-2 gap-2">
                    {PAYMENT_METHODS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPayMethod(opt.id)}
                        className={`flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium border cursor-pointer ${
                          payMethod === opt.id
                            ? 'bg-sky-600/20 border-sky-500 text-sky-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        {opt.id === 'efectivo' && <Banknote className="w-4 h-4" />}
                        {(opt.id === 'yape' || opt.id === 'plin') && (
                          <Smartphone className="w-4 h-4" />
                        )}
                        {opt.id === 'tarjeta' && <CreditCard className="w-4 h-4" />}
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Notas / N° Operación</label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingPay}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
                >
                  {submittingPay ? 'Registrando abono...' : 'Confirmar Abono'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* =========================================================
       * MODAL 3: ESTADO DE CUENTA DEL CLIENTE
       * ========================================================= */}
      {historyCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <History className="w-5 h-5 text-sky-400" />
                  Estado de Cuenta — {historyCustomer.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Saldo pendiente actual:{' '}
                  <span className="font-mono font-bold text-red-400">
                    S/ {Number(historyCustomer.current_debt).toFixed(2)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryCustomer(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6">
              {loadingHistory ? (
                <p className="text-center text-sm text-slate-400 py-8">Cargando movimientos...</p>
              ) : ledger.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">
                  Este cliente no registra compras al fiado ni abonos todavía.
                </p>
              ) : (
                <div className="overflow-x-auto max-h-96 overflow-y-auto border border-slate-800 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 bg-slate-900/90 text-slate-400 uppercase">
                        <th className="py-2.5 px-3">Fecha y Hora</th>
                        <th className="py-2.5 px-3">Tipo</th>
                        <th className="py-2.5 px-3">Detalle</th>
                        <th className="py-2.5 px-3 text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {ledger.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-800/40">
                          <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                            {new Date(item.date).toLocaleString('es-PE')}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                                item.type === 'fiado'
                                  ? 'bg-red-500/10 border-red-500/30 text-red-400'
                                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                              }`}
                            >
                              {item.type === 'fiado' ? 'Cargo Fiado' : 'Abono'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-200">{item.detail}</td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono font-bold ${
                              item.type === 'fiado' ? 'text-red-400' : 'text-emerald-400'
                            }`}
                          >
                            {item.type === 'fiado' ? '+' : '-'} S/ {item.amount.toFixed(2)}
                          </td>
                        </tr>
                      ))}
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