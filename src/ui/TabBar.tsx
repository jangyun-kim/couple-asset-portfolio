import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

export type TabId = 'home' | 'check' | 'plan'

export type TabBarProps = {
  value: TabId
  onChange: (value: TabId) => void
}

const TABS: [id: TabId, label: string, icon: ReactNode][] = [
  ['home', '홈', <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />],
  ['check', '점검', <path d="M4 20V10M10 20V4M16 20v-8M22 20H2" />],
  [
    'plan',
    '일정',
    <>
      <rect x="4" y="5" width="16" height="15" rx="3" />
      <path d="M4 10h16M8 3v4M16 3v4" />
    </>,
  ],
]

export function TabBar({ value, onChange }: TabBarProps) {
  const drop = useRef<HTMLSpanElement>(null)
  const previous = useRef(value)
  const index = TABS.findIndex(([id]) => id === value)

  // 탭이 바뀔 때만 물방울이 눌렸다 펴진다.
  useEffect(() => {
    if (previous.current === value) return
    previous.current = value
    const el = drop.current!
    el.classList.remove('go')
    void el.offsetWidth
    el.classList.add('go')
  }, [value])

  return (
    <nav className="tab">
      {TABS.map(([id, label, icon]) => (
        <button
          type="button"
          key={id}
          className={id === value ? 'on' : undefined}
          aria-current={id === value ? 'page' : undefined}
          onClick={() => onChange(id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {icon}
          </svg>
          {label}
        </button>
      ))}
      <span className="drop" ref={drop} aria-hidden="true" style={{ '--i': index } as CSSProperties} />
    </nav>
  )
}
