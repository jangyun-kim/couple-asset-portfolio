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

/** 받침이 있으면 `과`, 없으면 `와` */
const and = (word: string) => ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? '과' : '와')

/** 계약 금액과의 차이. 상대가 공개된 거래가면 비율만으로도 금액이 드러나므로, 금액을 숨기면 모두 가린다. */
export function Diff({ value, basis, colored }: { value: number; basis: Basis; colored: boolean }) {
  const { money, hidden } = useStore()
  const gap = value - basis.value
  if (hidden) return <span>{basis.label}보다 {money(0)}</span>
  if (gap === 0) return <span>{basis.label + and(basis.label)} 같아요</span>
  const sign = gap > 0 ? '+' : '−'
  const rate = ((Math.abs(gap) / basis.value) * 100).toFixed(1)
  return (
    <span className={colored ? tone(gap) : undefined}>
      {basis.label}보다 {sign}
      {money(Math.abs(gap))} ({sign}
      {rate}%)
    </span>
  )
}
