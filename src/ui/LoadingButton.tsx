import { useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ProgressBar } from './ProgressBar'

export type LoadingButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  /** 오류는 onPress 안에서 알린다. 실패해도 버튼은 다시 누를 수 있게 풀린다. */
  onPress: () => Promise<void>
  loadingLabel?: ReactNode
  /** 바깥에서 알려주는 진행 상태 */
  loading?: boolean
}

export function LoadingButton({
  onPress,
  loadingLabel,
  loading = false,
  disabled,
  children,
  ...rest
}: LoadingButtonProps) {
  const [pending, setPending] = useState(false)
  // 다시 그려지기 전에 들어오는 두 번째 탭도 막는다.
  const locked = useRef(false)
  const busy = pending || loading

  const press = async () => {
    if (locked.current || loading) return
    locked.current = true
    setPending(true)
    try {
      await onPress()
    } finally {
      locked.current = false
      setPending(false)
    }
  }

  return (
    <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy} onClick={press}>
      {busy && <span className="spin" aria-hidden="true" />}
      {busy ? (loadingLabel ?? children) : children}
      <ProgressBar active={busy} />
    </button>
  )
}
