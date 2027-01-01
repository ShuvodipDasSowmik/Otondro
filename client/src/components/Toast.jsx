import { createContext, useCallback, useContext, useRef, useState } from 'react'
import Icon from './Icon.jsx'

const ToastContext = createContext(null)
/** const toast = useToast(); toast('Saved.') or toast('It failed.', 'error') */
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const nextId = useRef(0)
  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), [])
  const toast = useCallback((message, tone = 'success') => {
    const id = ++nextId.current
    setToasts((list) => [...list, { id, message, tone }])
    setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 3200)
  }, [dismiss])

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="fixed bottom-4 inset-x-4 z-[60] flex flex-col items-center gap-3 pointer-events-none">
        {toasts.map((t) => {
          const error = t.tone === 'error'
          return (
            <div key={t.id} role={error ? 'alert' : 'status'} className={`pointer-events-auto flex items-start gap-3 rounded-card px-4 py-3 text-sm shadow-pop max-w-sm ${error ? 'bg-danger text-on-primary' : 'bg-ink text-on-ink'}`}>
              <Icon name={error ? 'alert' : 'check'} className="size-5" />
              <span>{t.message}</span>
              <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="ms-auto opacity-80 hover:opacity-100">
                <Icon name="x" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}
