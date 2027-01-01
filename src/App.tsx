/* =========================================================
 * ENRUTADOR PRINCIPAL DEL SISTEMA ABARROTES POS
 * ========================================================= */
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { Layout } from './components/Layout'
import { LoginPage } from './pages/LoginPage'
import { ProductsPage } from './pages/ProductsPage'
import { CashSessionPage } from './pages/CashSessionPage'
import { PosPage } from './pages/PosPage'
import { PurchasesPage } from './pages/PurchasesPage'
import { CustomersPage } from './pages/CustomersPage'

function ModulePlaceholder({ title }: { title: string }) {
  return (
    <div className="max-w-3xl mx-auto mt-12 p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-2">
      <h2 className="text-xl font-bold text-white">{title}</h2>
      <p className="text-sm text-slate-400">
        Este módulo se construirá en el siguiente sprint.
      </p>
    </div>
  )
}

function AppRoutes() {
  const { session, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300">
        Cargando sistema...
      </div>
    )
  }

  if (!session) {
    return <LoginPage />
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Navigate to="/pos" replace />} />
        <Route path="/pos" element={<PosPage />} />
        <Route path="/productos" element={<ProductsPage />} />
        <Route path="/caja" element={<CashSessionPage />} />
        <Route path="/clientes" element={<CustomersPage />} />
        <Route path="/compras" element={<PurchasesPage />} />
        <Route path="/reportes" element={<ModulePlaceholder title="Dashboard y Reportes" />} />
        <Route path="*" element={<Navigate to="/pos" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}