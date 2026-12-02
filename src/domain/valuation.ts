import type { Asset, Category, Portfolio, Scope, StockAsset } from './types'

const HOUSING: readonly Category[] = ['jeonse', 'realestate']

const inScope = <T extends { ownerId: string }>(items: T[], scope: Scope) =>
  scope === 'all' ? items : items.filter((x) => x.ownerId === scope)

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)

const positive = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v > 0

/** 해외 가격을 원으로 바꾸는 배율. 환율이 필요한데 없으면 null. */
function exchangeRate(a: StockAsset, p: Portfolio): number | null {
  if (a.market !== 'OVERSEAS') return 1
  return positive(p.fx) ? p.fx : null
}

/** 현재가(현지 통화). 조회값이 우선이고 없으면 직접 입력한 값. */
export function unitPrice(a: StockAsset, p: Portfolio): number | null {
  const quote = p.quotes[a.id]
  if (positive(quote)) return quote
  return positive(a.manualPrice) ? a.manualPrice : null
}

/** 원화 평가금액. 시세나 환율이 없으면 null. */
export function valueOf(a: Asset, p: Portfolio): number | null {
  if (a.category !== 'stock') return a.amount
  const price = unitPrice(a, p)
  const fx = exchangeRate(a, p)
  return price === null || fx === null ? null : a.quantity * price * fx
}

/** 평가금액을 알 수 없는 항목은 합계에서 빼고 unpriced로 돌려준다. */
export function summarize(p: Portfolio, scope: Scope): { total: number; debt: number; net: number; unpriced: Asset[] } {
  const unpriced: Asset[] = []
  let total = 0
  for (const a of inScope(p.assets, scope)) {
    const value = valueOf(a, p)
    if (value === null) unpriced.push(a)
    else total += value
  }
  const debt = sum(inScope(p.loans, scope).map((l) => l.balance))
  return { total, debt, net: total - debt, unpriced }
}

/** 종류별 합계. 0원인 종류는 빼고 금액이 큰 순서. share는 0~1. */
export function byCategory(
  p: Portfolio,
  scope: Scope,
  opts: { excludeHousing: boolean },
): { category: Category; value: number; share: number; count: number }[] {
  const groups = new Map<Category, { value: number; count: number }>()
  for (const a of inScope(p.assets, scope)) {
    if (opts.excludeHousing && HOUSING.includes(a.category)) continue
    const group = groups.get(a.category) ?? { value: 0, count: 0 }
    group.value += valueOf(a, p) ?? 0
    group.count += 1
    groups.set(a.category, group)
  }
  const list = [...groups].filter(([, g]) => g.value > 0)
  const total = sum(list.map(([, g]) => g.value))
  return list
    .map(([category, g]) => ({ category, value: g.value, share: g.value / total, count: g.count }))
    .sort((a, b) => b.value - a.value)
}

/** 주식 평가금액과 손익. 평가할 수 없는 종목은 평가금액과 매수금액 모두에서 뺀다. rate는 비율(0.1 = 10%). */
export function stockSummary(
  p: Portfolio,
  scope: Scope,
  filter: 'all' | 'domestic' | 'overseas',
): { value: number; cost: number; gain: number; rate: number | null } {
  let value = 0
  let cost = 0
  for (const a of inScope(p.assets, scope)) {
    if (a.category !== 'stock') continue
    if (filter !== 'all' && (a.market === 'OVERSEAS') !== (filter === 'overseas')) continue
    const current = valueOf(a, p)
    const fx = exchangeRate(a, p)
    if (current === null || fx === null) continue
    value += current
    cost += a.quantity * a.avgPrice * fx
  }
  const gain = value - cost
  return { value, cost, gain, rate: cost > 0 ? gain / cost : null }
}

/** 수익률(비율). 주식은 현지 통화 가격 기준, 그 밖은 원금이 있을 때만. */
export function returnRate(a: Asset, p: Portfolio): number | null {
  const current = a.category === 'stock' ? unitPrice(a, p) : a.amount
  const base = a.category === 'stock' ? a.avgPrice : a.principal
  return current !== null && positive(base) ? current / base - 1 : null
}
