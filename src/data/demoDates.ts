import { monthNumber, monthNumberOfDate } from '../domain/events'
import type { Portfolio } from '../domain/types'

/** 가짜 데이터의 날짜가 기준으로 삼은 달 */
const SEED_MONTH = '2026-12'

const two = (n: number) => String(n).padStart(2, '0')

/** YYYY-MM을 by개월 옮긴다. 형식이 틀리면 그대로 둔다. */
function shiftMonth(month: string, by: number): string {
  const n = monthNumber(month)
  return n === null ? month : `${Math.floor((n + by) / 12)}-${two(((n + by) % 12) + 1)}`
}

/** YYYY-MM-DD를 by개월 옮긴다. 옮긴 달에 없는 날은 말일로 맞춘다. 날짜가 틀리면 그대로 둔다. */
function shiftDate(date: string, by: number): string {
  if (monthNumberOfDate(date) === null) return date
  const month = shiftMonth(date.slice(0, 7), by)
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
  return `${month}-${two(Math.min(Number(date.slice(8)), lastDay))}`
}

const shiftMaturity = <T extends { maturity?: string }>(item: T, by: number): T =>
  item.maturity === undefined ? item : { ...item, maturity: shiftDate(item.maturity, by) }

/** 체험 데이터가 언제 열어도 최신으로 보이도록, 2026-12와 today 사이의 개월 수만큼 날짜를 옮긴다. */
export function shiftDemoDates(p: Portfolio, today: string): Portfolio {
  const now = monthNumberOfDate(today)
  const by = now === null ? 0 : now - monthNumber(SEED_MONTH)!
  if (by === 0) return p
  return {
    ...p,
    assets: p.assets.map((a) => shiftMaturity(a, by)),
    loans: p.loans.map((l) => shiftMaturity(l, by)),
    schedules: p.schedules.map((s) => ({ ...s, date: shiftDate(s.date, by) })),
    goals: p.goals.map((g) => (g.targetMonth === undefined ? g : { ...g, targetMonth: shiftMonth(g.targetMonth, by) })),
    snapshots: p.snapshots.map((s) => ({ ...s, month: shiftMonth(s.month, by) })),
  }
}
