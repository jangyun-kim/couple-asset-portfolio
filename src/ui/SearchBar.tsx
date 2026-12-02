import { useEffect, useRef, useState } from 'react'
import { isBlank } from './useBlankTap'

export type SearchBarProps = {
  value: string
  onChange: (value: string) => void
}

/** 돋보기를 누르면 입력창으로 펼쳐진다. 검색어가 없으면 빈 공간 터치로 닫힌다. */
export function SearchBar({ value, onChange }: SearchBarProps) {
  const [expanded, setExpanded] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const open = expanded || value !== ''
  const empty = value.trim() === ''

  const close = () => {
    setExpanded(false)
    onChange('')
    input.current?.blur()
  }
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })

  useEffect(() => {
    if (!open || !empty) return
    const onClick = (e: MouseEvent) => {
      // 열린 메뉴나 입력 창을 누른 터치는 검색창의 몫이 아니다.
      if (e.target instanceof Element && e.target.closest('.mback,.veil')) return
      if (isBlank(e.target)) closeRef.current()
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [open, empty])

  return (
    <div className="searchrow">
      <div className={open ? 'search open' : 'search'} data-overlay={open && empty ? '' : undefined}>
        <button
          type="button"
          aria-label="검색 열기"
          aria-expanded={open}
          onClick={() => {
            setExpanded(true)
            // 아이폰은 터치 처리 안에서 focus해야 키보드가 열린다.
            input.current?.focus()
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
        </button>
        <input
          ref={input}
          type="search"
          name="search"
          aria-label="검색"
          placeholder="종목·계좌·명의 검색"
          value={value}
          tabIndex={open ? 0 : -1}
          aria-hidden={!open}
          onChange={(e) => onChange(e.target.value)}
        />
        {open && (
          <button type="button" aria-label="검색 닫기" onClick={close}>
            ✕
          </button>
        )}
      </div>
    </div>
  )
}
