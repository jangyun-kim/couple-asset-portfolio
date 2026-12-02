import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export type DropdownOption<T extends string = string> = T | readonly [value: T, label: string]

export type DropdownProps<T extends string = string> = {
  label: string
  value: T
  options: readonly DropdownOption<T>[]
  onChange: (value: T) => void
}

const MAX_HEIGHT = 360

export function Dropdown<T extends string = string>({ label, value, options, onChange }: DropdownProps<T>) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  const pairs = options.map((o): readonly [T, string] => (typeof o === 'string' ? [o, o] : o))
  const current = pairs.find(([v]) => v === value)?.[1] ?? ''

  // 아래에 자리가 있으면 아래로, 모자라고 위가 더 넓으면 위로 연다.
  useLayoutEffect(() => {
    const el = menu.current
    if (!open || !el) return
    const rect = button.current!.getBoundingClientRect()
    const top = rect.bottom - 6
    const below = window.innerHeight - top - 24
    const above = rect.top - 50
    const wanted = Math.min(el.scrollHeight + 2, MAX_HEIGHT)
    const down = below >= wanted || below >= above
    const height = Math.min(wanted, down ? below : above)
    el.style.maxHeight = `${height}px`
    el.style.top = `${down ? top : rect.top - height + 6}px`
    el.style.right = `${Math.max(8, window.innerWidth - rect.right + 6)}px`
    el.style.transformOrigin = down ? 'top right' : 'bottom right'
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="fl dd">
      <button
        type="button"
        ref={button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-labelledby={`${id}l ${id}v`}
        onClick={() => setOpen(true)}
      >
        <span id={`${id}v`}>{current}</span>
        <i aria-hidden="true">⌃⌄</i>
      </button>
      <span className="label" id={`${id}l`}>
        {label}
      </span>
      {open &&
        createPortal(
          <>
            <div
              className="mback"
              data-overlay=""
              onClick={(e) => {
                e.stopPropagation()
                setOpen(false)
              }}
            />
            <div
              className="menu"
              role="menu"
              aria-label={label}
              ref={menu}
              onClick={(e) => e.stopPropagation()}
            >
              {pairs.map(([v, text]) => (
                <button
                  type="button"
                  key={v}
                  role="menuitemradio"
                  aria-checked={v === value}
                  onClick={() => {
                    setOpen(false)
                    onChange(v)
                  }}
                >
                  <b aria-hidden="true">{v === value ? '✓' : ''}</b>
                  {text}
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </div>
  )
}
