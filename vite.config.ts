/* =========================================================
 * CONFIGURACIÓN DE VITE + REACT + TAILWIND CSS V4
 * ========================================================= */
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
})