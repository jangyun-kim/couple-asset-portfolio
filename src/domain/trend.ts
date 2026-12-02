import { monthNumber, monthNumberOfDate } from './events'
import type { Portfolio } from './types'
import { finiteOrNull, summarize } from './valuation'

const liveNet = (p: Portfolio) => finiteOrNull(summarize(p, 'all').net) ?? 0

/** 월별 기록을 달 번호로 정리한다. 달이나 금액이 틀린 기록은 뺀다. */
function recorded(p: Portfolio): Map<number, { month: string; net: number }> {
  const byMonth = new Map<number, { month: string; net: number }>()
  for (const s of p.snapshots) {
    const n = monthNumber(s.month)
    if (n !== null && Number.isFinite(s.net)) byMonth.set(n, { month: s.month, net: s.net })
  }
  return byMonth
}

/** 이번 달까지 최근 months개월의 순자산(전체). 기록이 없는 달은 빠지고, 이번 달은 실시간 값. */
export function trend(p: Portfolio, today: string, months: 3 | 6 | 12): { month: string; net: number }[] {
  const now = monthNumberOfDate(today)
  if (now === null) return []
  const past = [...recorded(p)]
    .filter(([n]) => n < now && n > now - months)
    .sort(([a], [b]) => a - b)
    .map(([, s]) => s)
  return [...past, { month: today.slice(0, 7), net: liveNet(p) }]
}

/** 바로 전 달 기록과 비교한 증감. rate는 비율. 전 달 기록이 없거나 0이면 null. */
export function monthChange(p: Portfolio, today: string): { amount: number; rate: number } | null {
  const now = monthNumberOfDate(today)
  const previous = now === null ? undefined : recorded(p).get(now - 1)
  if (!previous || previous.net === 0) return null
  const amount = liveNet(p) - previous.net
  const rate = finiteOrNull(amount / Math.abs(previous.net))
  return rate === null ? null : { amount, rate }
}
