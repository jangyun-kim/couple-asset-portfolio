import { useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { LoadingButton } from './LoadingButton'
import { useToast } from './Toast'
import { useKeyboardFit } from './useKeyboardFit'

export type SheetProps = {
  title: string
  onCancel: () => void
  /** 저장하지 않고 닫는 버튼의 이름 */
  cancelLabel?: string
  /** 없으면 바로 반영되는 창이다. 오른쪽에 `완료`만 있고 바깥을 누르면 항상 닫힌다. */
  onSave?: () => void | Promise<void>
  saving?: boolean
  dirty?: boolean
  children: ReactNode
}

export function Sheet({ title, onCancel, cancelLabel = '취소', onSave, saving = false, dirty = false, children }: SheetProps) {
  const toast = useToast()
  const [pending, setPending] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  // 창 안에서 시작한 드래그가 바깥에서 끝나도 닫지 않는다.
  const startedOnVeil = useRef(true)
  const busy = saving || pending
  const veil = useKeyboardFit()

  const tapVeil = (e: MouseEvent) => {
    const started = startedOnVeil.current
    startedOnVeil.current = true
    if (e.target !== e.currentTarget || !started) return
    if (!onSave) return onCancel()
    if (busy) return
    if (!dirty) return onCancel()

    const el = panel.current!
    el.classList.remove('shake')
    void el.offsetWidth // 흔들림을 처음부터 다시 재생한다.
    el.classList.add('shake')
    toast(cancelLabel === '취소' ? '저장하거나 취소해 주세요' : `저장하거나 '${cancelLabel}'를 눌러 주세요`)
  }

  const save = async () => {
    setPending(true)
    try {
      await onSave?.()
    } finally {
      setPending(false)
    }
  }

  return createPortal(
    <div
      className="veil"
      ref={veil}
      onPointerDownCapture={(e) => (startedOnVeil.current = e.target === e.currentTarget)}
      onClick={tapVeil}
    >
      <div className="sheet" ref={panel} role="dialog" aria-modal="true" aria-label={title}>
        <div className="nav">
          {onSave ? (
            <button type="button" className="link" onClick={onCancel} disabled={busy}>
              {cancelLabel}
            </button>
          ) : (
            <span className="navgap" />
          )}
          <b>{title}</b>
          {onSave ? (
            <LoadingButton className="link strong" onPress={save} loading={saving} loadingLabel="저장 중">
              저장
            </LoadingButton>
          ) : (
            <button type="button" className="link" onClick={onCancel}>
              완료
            </button>
          )}
        </div>
        <div className="body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
