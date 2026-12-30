/* =========================================================
 * PANTALLA INICIAL DE VERIFICACIÓN:
 * 1. Autenticación con Supabase
 * 2. Lectura de perfil (role) y categorías desde PostgreSQL
 * 3. Prueba en vivo del lector de códigos Zebra DS22
 * ========================================================= */
import { useEffect, useState } from 'react'
import type { SyntheticEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { ScanBarcode, CheckCircle2, LogOut, Database, ShieldCheck } from 'lucide-react'
import { supabase } from './lib/supabase'
import { useBarcodeScanner } from './hooks/useBarcodeScanner'
import type { Category, Profile } from './types/database'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [scannedCodes, setScannedCodes] = useState<string[]>([])

  // Estado del formulario de login
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  /* ---------------------------------------------------------
   * Escuchar cambios de sesión de Supabase Auth
   * --------------------------------------------------------- */
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })

    return () => subscription.unsubscribe()
  }, [])

  /* ---------------------------------------------------------
   * Cargar perfil y categorías al iniciar sesión
   * --------------------------------------------------------- */
  useEffect(() => {
    if (!session) {
      setProfile(null)
      setCategories([])
      return
    }

    const loadInitialData = async () => {
      const [profileRes, categoriesRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', session.user.id).single(),
        supabase.from('categories').select('*').order('name'),
      ])

      if (profileRes.data) setProfile(profileRes.data as Profile)
      if (categoriesRes.data) setCategories(categoriesRes.data as Category[])
    }

    loadInitialData()
  }, [session])

  /* ---------------------------------------------------------
   * Escucha global del lector Zebra DS22 (con o sin Enter)
   * --------------------------------------------------------- */
  useBarcodeScanner({
    enabled: Boolean(session),
    onScan: (code) => {
      setScannedCodes((prev) => [code, ...prev.slice(0, 9)])
    },
  })

  const handleLogin = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    setAuthError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setAuthError(error.message)
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200">
        Cargando sistema...
      </div>
    )
  }

  /* ---------------------------------------------------------
   * Vista de Login
   * --------------------------------------------------------- */
  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl"
        >
          <div className="text-center space-y-1">
            <h1 className="text-xl font-bold text-white">Abarrotes POS</h1>
            <p className="text-sm text-slate-400">Inicia sesión con tu usuario de Supabase</p>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
              {authError}
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Correo electrónico</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-sm focus:outline-none focus:border-emerald-500"
              placeholder="admin@tienda.com"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">Contraseña</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-sm focus:outline-none focus:border-emerald-500"
              placeholder="••••••••"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition cursor-pointer"
          >
            Ingresar al Sistema
          </button>
        </form>
      </div>
    )
  }

  /* ---------------------------------------------------------
   * Vista de Verificación de Conexión y Escáner Zebra DS22
   * --------------------------------------------------------- */
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Abarrotes POS — Diagnóstico Base</h1>
            <p className="text-sm text-slate-400">
              Conectado como{' '}
              <span className="text-emerald-400 font-medium">
                {profile?.full_name ?? session.user.email}
              </span>
            </p>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Salir
          </button>
        </header>

        <div className="grid md:grid-cols-2 gap-4">
          {/* Tarjeta 1: Estado de Supabase */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-emerald-400 font-semibold">
              <Database className="w-5 h-5" />
              Conexión Supabase OK
            </div>
            <div className="flex items-center gap-2 text-sm text-slate-300">
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              Rol asignado:{' '}
              <span className="uppercase font-bold text-white">
                {profile?.role ?? 'cargando...'}
              </span>
            </div>
            <div className="pt-2">
              <p className="text-xs text-slate-400 mb-2">
                Categorías cargadas desde PostgreSQL ({categories.length}):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <span
                    key={cat.id}
                    className="px-2.5 py-1 text-xs rounded-full bg-slate-800 border border-slate-700 text-slate-200"
                  >
                    {cat.name}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Tarjeta 2: Prueba del Lector Zebra DS22 */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-amber-400 font-semibold">
              <ScanBarcode className="w-5 h-5" />
              Prueba de Lector Zebra DS22
            </div>
            <p className="text-xs text-slate-400">
              Haz clic en cualquier zona vacía de esta página y escanea un código de barras o QR:
            </p>
            {scannedCodes.length === 0 ? (
              <div className="p-6 text-center border border-dashed border-slate-700 rounded-lg text-sm text-slate-500">
                Esperando lectura del escáner...
              </div>
            ) : (
              <ul className="space-y-1.5">
                {scannedCodes.map((code, idx) => (
                  <li
                    key={`${code}-${idx}`}
                    className="flex items-start justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs font-mono text-emerald-300 break-all"
                  >
                    <span>{code}</span>
                    {idx === 0 && (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}