/* =========================================================
 * HOOK DE CAPTURA GLOBAL PARA LECTOR ZEBRA DS22 (USB HID)
 * - Funciona CON sufijo Enter/Tab (disparo inmediato)
 * - Funciona SIN sufijo Enter (cierre automático tras 120 ms)
 * - Filtra secuencias Alt+Numpad (STX 0002 / ETX 0003)
 * - Mantiene soporte para AltGr (símbolos como |, @, \)
 * ========================================================= */
import { useEffect, useRef } from 'react'

interface UseBarcodeScannerOptions {
  onScan: (code: string) => void
  minLength?: number
  maxDelayMs?: number
  endTimeoutMs?: number
  enabled?: boolean
}

const MODIFIER_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'AltGraph',
  'Meta',
  'CapsLock',
  'Dead',
])

export function useBarcodeScanner({
  onScan,
  minLength = 3,
  maxDelayMs = 100,
  endTimeoutMs = 120,
  enabled = true,
}: UseBarcodeScannerOptions) {
  const bufferRef = useRef<string>('')
  const lastKeyTimeRef = useRef<number>(0)
  const timeoutRef = useRef<number | null>(null)
  const onScanRef = useRef(onScan)

  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    if (!enabled) return

    const flushBuffer = () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }

      const scannedValue = bufferRef.current.trim()
      bufferRef.current = ''

      if (scannedValue.length >= minLength) {
        onScanRef.current(scannedValue)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const isInputFocused =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)

      if (isInputFocused) return

      // Ignorar teclas modificadoras puras
      if (MODIFIER_KEYS.has(event.key)) return

      // Ignorar secuencias Alt+Numpad (ej. Alt+0002 / Alt+0003 del Zebra DS22)
      // sin bloquear AltGr, que en Windows se usa para caracteres especiales
      const isAltGraph = event.getModifierState('AltGraph')
      if ((event.altKey && !isAltGraph) || event.metaKey) return
      if (event.ctrlKey && !isAltGraph) return

      const now = Date.now()
      const timeDiff = now - lastKeyTimeRef.current
      lastKeyTimeRef.current = now

      if (timeDiff > maxDelayMs && bufferRef.current.length > 0) {
        bufferRef.current = ''
      }

      if (event.key === 'Enter' || event.key === 'Tab') {
        if (bufferRef.current.length >= minLength) {
          event.preventDefault()
          flushBuffer()
        } else {
          bufferRef.current = ''
        }
        return
      }

      if (event.key.length === 1) {
        bufferRef.current += event.key

        if (timeoutRef.current !== null) {
          window.clearTimeout(timeoutRef.current)
        }
        timeoutRef.current = window.setTimeout(flushBuffer, endTimeoutMs)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current)
      }
    }
  }, [minLength, maxDelayMs, endTimeoutMs, enabled])
}