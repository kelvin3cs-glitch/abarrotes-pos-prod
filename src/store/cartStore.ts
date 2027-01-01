/* =========================================================
 * STORE GLOBAL DEL CARRITO DE COMPRAS (ZUSTAND)
 * Cero latencia al escanear productos con el Zebra DS22.
 * ========================================================= */
import { create } from 'zustand'
import type { CartItem, Product } from '../types/database'

interface CartState {
  items: CartItem[]
  discount: number
  addProduct: (product: Product, quantity?: number) => void
  updateQuantity: (productId: string, quantity: number) => void
  removeItem: (productId: string) => void
  setDiscount: (discount: number) => void
  clearCart: () => void
}

export const useCartStore = create<CartState>((set) => ({
  items: [],
  discount: 0,

  addProduct: (product, quantity = 1) =>
    set((state) => {
      const existingIndex = state.items.findIndex(
        (item) => item.product.id === product.id
      )

      if (existingIndex >= 0) {
        const updated = [...state.items]
        const current = updated[existingIndex]
        const nextQty = Number((current.quantity + quantity).toFixed(3))
        updated[existingIndex] = { ...current, quantity: nextQty }
        return { items: updated }
      }

      return {
        items: [
          ...state.items,
          {
            product,
            quantity: Number(quantity.toFixed(3)),
            unit_price: Number(product.sale_price),
          },
        ],
      }
    }),

  updateQuantity: (productId, quantity) =>
    set((state) => {
      if (quantity <= 0) {
        return { items: state.items.filter((i) => i.product.id !== productId) }
      }
      return {
        items: state.items.map((item) =>
          item.product.id === productId
            ? { ...item, quantity: Number(quantity.toFixed(3)) }
            : item
        ),
      }
    }),

  removeItem: (productId) =>
    set((state) => ({
      items: state.items.filter((i) => i.product.id !== productId),
    })),

  setDiscount: (discount) =>
    set({ discount: Math.max(0, Number(discount.toFixed(2))) }),

  clearCart: () => set({ items: [], discount: 0 }),
}))