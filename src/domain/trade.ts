/** 아파트 매매 실거래가의 계산. */

/** 부동산에 연결한 단지. area는 전용면적의 정수 부분(㎡). */
export interface TradeLink {
  /** 시·군·구 코드 5자리 */
  sgg: string
  dong: string
  apt: string
  area: number
}

export interface Deal {
  dong: string
  apt: string
  /** 전용면적(㎡) */
  area: number
  floor: number | null
  /** 원 */
  price: number
  /** 계약일 YYYY-MM-DD */
  date: string
  /** 직거래 */
  direct: boolean
  /** 해제된 거래 */
  cancelled: boolean
}

export interface TradeSummary {
  latest: Deal | null
  /** 최근 3개월의 직거래를 뺀 평균(원)과 건수 */
  average: { price: number; count: number } | null
}

export interface Complex {
  dong: string
  apt: string
  areas: number[]
}

export const AVERAGE_MONTHS = 3

export const areaKey = (area: number) => Math.floor(area)

/** 저장했던 값이 연결의 모양이면 그 연결, 아니면 undefined. */
export function tradeLink(v: unknown): TradeLink | undefined {
  const x = v as Partial<TradeLink> | null | undefined
  if (!x || typeof x.sgg !== 'string' || !/^\d{5}$/.test(x.sgg) || typeof x.dong !== 'string') return undefined
  if (typeof x.apt !== 'string' || !x.apt.trim() || typeof x.area !== 'number' || !Number.isInteger(x.area) || x.area <= 0) return undefined
  return { sgg: x.sgg, dong: x.dong, apt: x.apt, area: x.area }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** 오늘의 달부터 거슬러 count개의 YYYYMM */
export function recentMonths(today: string, count: number): string[] {
  const [year, month] = today.split('-').map(Number) as [number, number]
  return Array.from({ length: count }, (_, i) => {
    const at = year * 12 + (month - 1) - i
    return `${Math.floor(at / 12)}${pad((at % 12) + 1)}`
  })
}

/** 석 달 전의 같은 날. 그 달에 없는 날이어도 글의 비교에는 문제가 없다. */
function since(today: string): string {
  const ym = recentMonths(today, AVERAGE_MONTHS + 1)[AVERAGE_MONTHS]!
  return `${ym.slice(0, 4)}-${ym.slice(4)}-${today.slice(8)}`
}

export function summarizeTrades(deals: readonly Deal[], link: TradeLink, today: string): TradeSummary {
  const mine = deals
    .filter((d) => !d.cancelled && d.apt === link.apt && d.dong === link.dong && areaKey(d.area) === link.area)
    .sort((a, b) => b.date.localeCompare(a.date))
  const from = since(today)
  const counted = mine.filter((d) => !d.direct && d.date >= from)
  const sum = counted.reduce((total, d) => total + d.price, 0)
  return {
    latest: mine[0] ?? null,
    average: counted.length ? { price: Math.round(sum / counted.length), count: counted.length } : null,
  }
}

/** 거래에 나온 단지를 이름순으로. */
export function complexesOf(deals: readonly Deal[]): Complex[] {
  const found = new Map<string, { dong: string; apt: string; areas: Set<number> }>()
  for (const d of deals) {
    if (d.cancelled) continue
    const id = JSON.stringify([d.dong, d.apt])
    const complex = found.get(id) ?? { dong: d.dong, apt: d.apt, areas: new Set<number>() }
    complex.areas.add(areaKey(d.area))
    found.set(id, complex)
  }
  return [...found.values()]
    .map((c) => ({ dong: c.dong, apt: c.apt, areas: [...c.areas].sort((a, b) => a - b) }))
    .sort((a, b) => a.apt.localeCompare(b.apt, 'ko') || a.dong.localeCompare(b.dong, 'ko'))
}
