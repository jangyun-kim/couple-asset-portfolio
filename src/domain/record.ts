import type { Portfolio } from './types'
import { finiteOrNull, summarize } from './valuation'

const SEOUL_MONTH = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' })

/** 서울 날짜의 YYYY-MM */
function seoulMonth(now: Date): string {
  const parts = SEOUL_MONTH.formatToParts(now)
  const part = (type: 'year' | 'month') => parts.find((p) => p.type === type)!.value
  return `${part('year')}-${part('month')}`
}

/**
 * 이번 달 월별 기록에 새로 적을 전체 순자산(원 단위 반올림).
 * 자산과 대출이 하나도 없거나, 평가할 수 없는 항목이 있거나, 합이 유한한 수가 아니거나,
 * 이번 달에 같은 값이 이미 있으면 null.
 */
export function monthlyRecord(p: Portfolio, now: Date): { month: string; net: number } | null {
  if (p.assets.length === 0 && p.loans.length === 0) return null
  const { net, unpriced } = summarize(p, 'all')
  const value = finiteOrNull(net)
  if (unpriced.length > 0 || value === null) return null
  const month = seoulMonth(now)
  const rounded = Math.round(value)
  return p.snapshots.some((s) => s.month === month && s.net === rounded) ? null : { month, net: rounded }
}
