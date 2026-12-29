import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'

type ToastFn = (msg: string) => void

interface ToastItem {
  id: number
  msg: string
}

const ToastContext = createContext<ToastFn | null>(null)
const TOAST_DURATION_MS = 3000

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextIdRef = useRef(1)
  const timersRef = useRef<number[]>([])

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer)
      }
    }
  }, [])

  const showToast = useCallback<ToastFn>((msg) => {
    const id = nextIdRef.current++
    setItems((prev) => [...prev, { id, msg }])
    const timer = window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id))
      timersRef.current = timersRef.current.filter((t) => t !== timer)
    }, TOAST_DURATION_MS)
    timersRef.current.push(timer)
  }, [])

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      {items.length > 0 && (
        <div className="toast-wrap" role="status" aria-live="polite">
          {items.map((item) => (
            <div key={item.id} className="toast">
              {item.msg}
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  )
}

// oxlint-disable-next-line react/only-export-components
export function useToast(): ToastFn {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider')
  }
  return ctx
}
