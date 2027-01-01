/* =========================================================
 * DEFINICIÓN DE TIPOS TYPESCRIPT PARA EL ESQUEMA SUPABASE
 * ========================================================= */
export type UserRole = 'admin' | 'cajero'
export type UnitType = 'unit' | 'weight' | 'pack'
export type PaymentMethod = 'efectivo' | 'yape' | 'plin' | 'tarjeta' | 'fiado'
export type CashPaymentMethod = 'efectivo' | 'yape' | 'plin' | 'tarjeta'
export type InventoryMovementType =
  | 'sale'
  | 'purchase'
  | 'adjustment'
  | 'waste'
  | 'void_sale'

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

export interface Supplier {
  id: string
  name: string
  ruc: string | null
  phone: string | null
  contact_name: string | null
  notes: string | null
  created_at: string
}

export interface Customer {
  id: string
  name: string
  document_number: string | null
  phone: string | null
  credit_limit: number
  current_debt: number
  is_active: boolean
  created_at: string
}

export interface CustomerPayment {
  id: string
  customer_id: string
  session_id: string
  user_id: string
  payment_method: CashPaymentMethod
  amount: number
  notes: string | null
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

export interface InventoryMovement {
  id: string
  product_id: string
  user_id: string
  movement_type: InventoryMovementType
  quantity: number
  previous_stock: number
  new_stock: number
  reference_id: string | null
  notes: string | null
  created_at: string
}

export interface Purchase {
  id: string
  supplier_id: string | null
  user_id: string
  document_number: string | null
  total: number
  notes: string | null
  created_at: string
  suppliers?: { name: string } | null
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

export interface CashMovement {
  id: string
  session_id: string
  user_id: string
  movement_type: 'in' | 'out'
  amount: number
  reason: string
  created_at: string
}

export interface CartItem {
  product: Product
  quantity: number
  unit_price: number
}

export interface SalePaymentInput {
  payment_method: PaymentMethod
  amount: number
  reference_code?: string | null
}

export interface SaleReceipt {
  sale_id: string
  ticket_number: number
  customer_name?: string | null
  total: number
  discount: number
  amount_paid: number
  change_given: number
  created_at: string
  items: {
    name: string
    unit_type: UnitType
    quantity: number
    unit_price: number
    subtotal: number
  }[]
  payments: SalePaymentInput[]
}