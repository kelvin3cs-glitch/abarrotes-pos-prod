/* =========================================================
 * DEFINICIÓN DE TIPOS TYPESCRIPT PARA EL ESQUEMA SUPABASE
 * ========================================================= */
export type UserRole = 'admin' | 'cajero'
export type UnitType = 'unit' | 'weight' | 'pack'
export type PaymentMethod = 'efectivo' | 'yape' | 'plin' | 'tarjeta' | 'fiado'

export interface Profile {
  id: string
  full_name: string
  role: UserRole
  is_active: boolean
  created_at: string
}

export interface Category {
  id: string
  name: string
  created_at: string
}

export interface Product {
  id: string
  barcode: string | null
  sku: string | null
  name: string
  category_id: string | null
  unit_type: UnitType
  cost_price: number
  sale_price: number
  stock: number
  min_stock: number
  expiration_date: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface CashSession {
  id: string
  user_id: string
  opened_at: string
  closed_at: string | null
  opening_amount: number
  expected_cash: number | null
  counted_cash: number | null
  difference: number | null
  notes: string | null
  status: 'open' | 'closed'
}