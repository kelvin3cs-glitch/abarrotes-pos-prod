/* =========================================================
 * LAYOUT PRINCIPAL CON SIDEBAR DE NAVEGACIÓN
 * ========================================================= */
import { NavLink, Outlet } from 'react-router-dom'
import {
  ShoppingCart,
  Package,
  Wallet,
  Users,
  Truck,
  BarChart3,
  LogOut,
  Store,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'

const NAV_ITEMS = [
  { to: '/pos', label: 'Punto de Venta', icon: ShoppingCart },
  { to: '/productos', label: 'Productos e Inventario', icon: Package },
  { to: '/caja', label: 'Caja y Turnos', icon: Wallet },
  { to: '/clientes', label: 'Clientes y Fiados', icon: Users },
  { to: '/compras', label: 'Compras', icon: Truck },
  { to: '/reportes', label: 'Reportes', icon: BarChart3 },
]

export function Layout() {
  const { profile, session, signOut } = useAuth()

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100">
      {/* Barra lateral */}
      <aside className="w-64 shrink-0 bg-slate-900 border-r border-slate-800 flex flex-col justify-between">
        <div>
          <div className="p-5 border-b border-slate-800 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-white leading-tight">Abarrotes POS</h1>
              <p className="text-xs text-slate-400">Gestión Integral</p>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Usuario activo y cierre de sesión */}
        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="px-2">
            <p className="text-sm font-medium text-white truncate">
              {profile?.full_name ?? session?.user.email}
            </p>
            <span className="inline-block mt-0.5 px-2 py-0.5 text-[10px] uppercase tracking-wider font-semibold rounded bg-sky-500/15 text-sky-400 border border-sky-500/30">
              {profile?.role ?? 'usuario'}
            </span>
          </div>
          <button
            onClick={signOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Contenido de cada módulo */}
      <main className="flex-1 overflow-y-auto p-6">
        <Outlet />
      </main>
    </div>
  )
}