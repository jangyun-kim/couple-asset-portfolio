import type { ReactNode } from 'react'
import { useStore } from '../state/store'
import type { Basis } from './TradeCard'
import { tone } from './parts'

/** 이름과 값 한 줄, 그 아래의 설명 */
export function Line({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <>
      <div className="between">
        <span>{label}</span>
        <b>{value}</b>
      </div>
      {children && <div className="mu">{children}</div>}
    </>
  )
}

/** 계약 금액과의 차이. 금액을 숨기면 부호도 숨긴다. */
export function Diff({ value, basis, colored }: { value: number; basis: Basis; colored: boolean }) {
  const { money, hidden } = useStore()
  const gap = value - basis.value
  if (gap === 0) return <span>{basis.label}와 같아요</span>
  const sign = gap > 0 ? '+' : '−'
  const rate = ((Math.abs(gap) / basis.value) * 100).toFixed(1)
  return (
    <span className={colored ? tone(gap) : undefined}>
      {basis.label}보다 {hidden ? '' : sign}
      {money(Math.abs(gap))} ({sign}
      {rate}%)
    </span>
  )
}
