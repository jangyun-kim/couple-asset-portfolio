import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'

export type SwipeRowProps = {
  onDelete: () => void
  disabled?: boolean
  children: ReactNode
}

const LOCK = 8
const THRESHOLD = 44
const OPEN = 84
const MAX = 140

/** 왼쪽으로 밀면 삭제 버튼이 열린다. 세로로 먼저 움직이면 스크롤에 맡긴다. */
export function SwipeRow({ onDelete, disabled = false, children }: SwipeRowProps) {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const swallow = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stop = useRef<() => void>(undefined)
  const width = disabled ? 0 : offset
  const open = !dragging && width > 0

  useEffect(
    () => () => {
      stop.current?.()
      clearTimeout(timer.current)
    },
    [],
  )

  // 밀거나 닫은 터치에 뒤따르는 click은 행에 전달하지 않는다.
  const swallowClick = () => {
    swallow.current = true
    clearTimeout(timer.current)
    timer.current = setTimeout(() => (swallow.current = false), 60)
  }

  const start = (e: PointerEvent<HTMLDivElement>) => {
    stop.current?.()
    swallow.current = false
    if (disabled || e.button > 0 || (e.target as Element).closest('.swdel')) return

    const row = e.currentTarget
    const x0 = e.clientX
    const y0 = e.clientY
    const base = offset
    let locked = false
    let next = base

    const finish = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      setDragging(false)
    }
    const move = (m: globalThis.PointerEvent) => {
      const dx = x0 - m.clientX
      const dy = Math.abs(m.clientY - y0)
      if (!locked) {
        if (dy >= LOCK && dy > Math.abs(dx)) return finish()
        if (Math.abs(dx) < LOCK) return
        locked = true
        setDragging(true)
        row.querySelectorAll('[data-pressed]').forEach((el) => el.removeAttribute('data-pressed'))
      }
      next = Math.max(0, Math.min(MAX, base + dx))
      setOffset(next)
    }
    const up = () => {
      finish()
      if (locked) setOffset(next > THRESHOLD ? OPEN : 0)
      else if (base) setOffset(0)
      else return
      swallowClick()
    }
    const cancel = () => {
      finish()
      setOffset(base)
    }
    stop.current = finish
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  // pointer 이벤트 없이 온 click(키보드)도 열린 행에서는 닫기만 한다.
  const capture = (e: MouseEvent) => {
    if ((e.target as Element).closest('.swdel')) return
    if (!swallow.current && !open) return
    if (!swallow.current) setOffset(0)
    swallow.current = false
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div className={dragging ? 'swipe drag' : 'swipe'} onPointerDown={start} onClickCapture={capture}>
      {!disabled && (
        <button
          type="button"
          className="swdel"
          style={{ width }}
          tabIndex={open ? 0 : -1}
          aria-hidden={!open}
          onClick={(e) => {
            e.stopPropagation()
            setOffset(0)
            onDelete()
          }}
        >
          삭제
        </button>
      )}
      <div className="swc" style={{ transform: width ? `translateX(${-width}px)` : undefined }}>
        {children}
      </div>
    </div>
  )
}
