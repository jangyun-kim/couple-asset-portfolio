import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export type DonutSegment = { id: string; label: string; value: number; color: string }

export type DonutProps = {
  segments: readonly DonutSegment[]
  center: readonly [label: string, value: string]
  /** 떠 있는 카드의 이름·비중 아래에 그릴 내용 */
  renderDetail: (id: string) => ReactNode
}

const RADIUS = 80
const LENGTH = 2 * Math.PI * RADIUS

type Size = { width: number; height: number }

/**
 * 상세 카드를 둘 곳. mid는 200×200 좌표의 조각 가운데이며, 조각이 있는 쪽에 붙인다.
 * 카드는 도넛 영역 밖으로 넘치지 않고, 영역보다 크면 왼쪽 위에 맞춘다.
 */
export function tipPosition(mid: { x: number; y: number }, wrap: Size, tip: Size): { left: number; top: number } {
  const dx = mid.x - 100
  const dy = mid.y - 100
  const side = Math.abs(dx) > Math.abs(dy)
  const left = side ? (dx < 0 ? 0 : wrap.width - tip.width) : (wrap.width - tip.width) / 2
  const top = side ? (wrap.height - tip.height) / 2 : dy < 0 ? wrap.height - tip.height : 0
  const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max))
  return { left: clamp(left, wrap.width - tip.width), top: clamp(top, wrap.height - tip.height) }
}

export function Donut({ segments, center, renderDetail }: DonutProps) {
  const [selected, setSelected] = useState<string | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLDivElement>(null)

  const shown = segments.filter((s) => s.value > 0)
  const total = shown.reduce((sum, s) => sum + s.value, 0)
  let passed = 0
  const arcs = shown.map((s) => {
    const share = s.value / total
    const length = share * LENGTH
    const angle = ((passed + length / 2) / LENGTH) * 2 * Math.PI - Math.PI / 2
    const arc = {
      ...s,
      percent: `${(share * 100).toFixed(1)}%`,
      length,
      offset: passed,
      mid: { x: 100 + RADIUS * Math.cos(angle), y: 100 + RADIUS * Math.sin(angle) },
    }
    passed += length
    return arc
  })
  const hot = arcs.find((a) => a.id === selected)

  // 카드 크기는 내용에 따라 달라지므로 그린 뒤에 재서 옮긴다.
  useLayoutEffect(() => {
    const el = tip.current
    const box = wrap.current
    if (!el || !box || !hot) return
    const { left, top } = tipPosition(
      hot.mid,
      { width: box.clientWidth, height: box.clientHeight },
      { width: el.offsetWidth, height: el.offsetHeight },
    )
    el.style.left = `${left}px`
    el.style.top = `${top}px`
    void el.offsetWidth // 처음 나타날 때도 튀어나오는 움직임이 보이게 한다.
    el.classList.add('show')
  })

  const open = hot !== undefined
  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      const target = e.target
      // 카드 안의 버튼은 누른 직후 화면에서 사라질 수 있다.
      if (!(target instanceof Element) || !target.isConnected) return
      if (wrap.current?.contains(target) && target.closest('.tip,[data-seg]')) return
      setSelected(null)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [open])

  const toggle = (id: string) => setSelected((s) => (s === id ? null : id))
  const onKey = (id: string) => (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    toggle(id)
  }

  return (
    <div className={hot ? 'dw sel' : 'dw'} ref={wrap}>
      <svg className="donut" viewBox="0 0 200 200">
        <circle cx="100" cy="100" r={RADIUS} fill="none" stroke="var(--sep)" strokeWidth="26" />
        {arcs.map((a) => (
          <circle
            key={a.id}
            data-seg={a.id}
            className={a.id === selected ? 'hot' : undefined}
            role="button"
            tabIndex={0}
            aria-label={`${a.label} ${a.percent}`}
            aria-pressed={a.id === selected}
            cx="100"
            cy="100"
            r={RADIUS}
            fill="none"
            stroke={a.color}
            strokeWidth="26"
            strokeDasharray={`${Math.max(a.length - 2, 1)} ${LENGTH}`}
            strokeDashoffset={-a.offset}
            transform="rotate(-90 100 100)"
            onClick={() => toggle(a.id)}
            onKeyDown={onKey(a.id)}
          />
        ))}
        <text x="100" y="94" textAnchor="middle" fontSize="12" fill="var(--mu)">
          {center[0]}
        </text>
        <text x="100" y="116" textAnchor="middle" fontSize="18" fontWeight="700" fill="var(--tx)">
          {center[1]}
        </text>
      </svg>
      {hot && (
        <div className="tip" ref={tip} data-overlay="">
          <div className="ln head">
            <b>
              <i className="dot" style={{ background: hot.color }} aria-hidden="true" />
              {hot.label}
            </b>
            <b>{hot.percent}</b>
          </div>
          {renderDetail(hot.id)}
        </div>
      )}
    </div>
  )
}
