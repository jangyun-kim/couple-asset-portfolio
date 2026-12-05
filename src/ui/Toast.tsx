import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { isVeiled } from './veil'

export type ToastAction = { label: string; run(): void }
export type ShowToast = (message: string, action?: ToastAction) => void

const PLAIN_MS = 2200
const ACTION_MS = 4500
const EXIT_MS = 450
const TICK_MS = 200

const ToastContext = createContext<ShowToast | null>(null)

export function useToast(): ShowToast {
  const show = useContext(ToastContext)
  if (!show) throw new Error('ToastProvider가 필요합니다')
  return show
}

type State = { message: string; action?: ToastAction; shown: boolean }

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<State | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const hide = useCallback(() => {
    clearTimeout(timer.current)
    setToast((t) => t && { ...t, shown: false })
    // 올라가는 움직임이 끝난 뒤 내용을 지운다.
    timer.current = setTimeout(() => setToast(null), EXIT_MS)
  }, [])

  const show = useCallback<ShowToast>(
    (message, action) => {
      clearTimeout(timer.current)
      setToast({ message, action, shown: true })
      // 화면이 가려진 동안은 시간을 세지 않아, 잠긴 사이의 알림을 풀고 나서 볼 수 있다.
      const count = (left: number) => {
        const step = Math.min(TICK_MS, left)
        timer.current = setTimeout(() => {
          const rest = isVeiled() ? left : left - step
          if (rest > 0) count(rest)
          else hide()
        }, step)
      }
      count(action ? ACTION_MS : PLAIN_MS)
    },
    [hide],
  )

  useEffect(() => () => clearTimeout(timer.current), [])

  const action = toast?.shown ? toast.action : undefined

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className={toast?.shown ? 'toast show' : 'toast'} role="status">
        {toast && <span>{toast.message}</span>}
        {action && (
          <button
            type="button"
            onClick={() => {
              hide()
              action.run()
            }}
          >
            {action.label}
          </button>
        )}
      </div>
    </ToastContext.Provider>
  )
}
