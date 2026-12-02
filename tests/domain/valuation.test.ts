import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import type { AmountAsset, Asset, Portfolio, StockAsset } from '../../src/domain/types'
import { byCategory, returnRate, stockSummary, summarize, unitPrice, valueOf } from '../../src/domain/valuation'

const stock = (ticker: string) => DEMO.assets.find((a): a is StockAsset => a.category === 'stock' && a.ticker === ticker)!
const amountAsset = (name: string) => DEMO.assets.find((a): a is AmountAsset => a.category !== 'stock' && a.name === name)!
const noFx: Portfolio = { ...DEMO, fx: null }
const noQuotes: Portfolio = { ...DEMO, quotes: {} }
const empty: Portfolio = { ...DEMO, assets: [], loans: [] }

describe('summarize', () => {
  it('데모 포트폴리오의 총자산, 대출, 순자산', () => {
    expect(summarize(DEMO, 'all')).toMatchObject({ total: 442e6, debt: 190e6, net: 252e6, unpriced: [] })
  })

  it('명의별 합계를 더하면 전체와 같다', () => {
    const parts = DEMO.owners.map((o) => summarize(DEMO, o.id))
    expect(parts.reduce((t, s) => t + s.total, 0)).toBe(442e6)
    expect(parts.reduce((t, s) => t + s.debt, 0)).toBe(190e6)
    expect(summarize(DEMO, DEMO.owners[0].id).debt).toBe(10e6)
  })

  it('환율이 없으면 해외 주식을 합계에서 빼고 시세 없음으로 알린다', () => {
    expect(summarize(noFx, 'all').total).toBe(442e6 - 35e6)
    expect(summarize(noFx, 'all').unpriced).toHaveLength(2)
  })

  it('빈 포트폴리오', () => {
    expect(summarize(empty, 'all')).toMatchObject({ total: 0, net: 0 })
  })
})

describe('unitPrice / valueOf', () => {
  it('조회값이 직접 입력한 현재가보다 우선한다', () => {
    expect(unitPrice({ ...stock('005930'), manualPrice: 1 }, DEMO)).toBe(75_000)
  })

  it('조회값이 없으면 직접 입력한 현재가, 그것도 없으면 null', () => {
    expect(unitPrice({ ...stock('005930'), manualPrice: 70_000 }, noQuotes)).toBe(70_000)
    expect(unitPrice(stock('005930'), noQuotes)).toBeNull()
    expect(valueOf(stock('005930'), noQuotes)).toBeNull()
  })

  it('숫자가 아닌 조회값은 쓰지 않는다', () => {
    const broken = { ...DEMO, quotes: { [stock('005930').id]: Number.NaN } }
    expect(unitPrice(stock('005930'), broken)).toBeNull()
  })

  it('해외 주식은 환율을 곱한다', () => {
    expect(valueOf(stock('AAPL'), DEMO)).toBe(14e6)
    expect(valueOf(stock('AAPL'), noFx)).toBeNull()
    expect(valueOf(stock('005930'), noFx)).toBe(15e6)
  })

  it('주식이 아니면 입력한 금액', () => {
    expect(valueOf(amountAsset('정기예금'), DEMO)).toBe(25e6)
  })
})

describe('byCategory', () => {
  it('큰 순서로 정렬하고 비중을 계산한다', () => {
    const list = byCategory(DEMO, 'all', { excludeHousing: false })
    expect(list[0]).toMatchObject({ category: 'jeonse', value: 300e6, count: 1 })
    expect(list[0].share).toBeCloseTo(300 / 442)
    expect(list.map((c) => c.value)).toEqual([...list.map((c) => c.value)].sort((a, b) => b - a))
    expect(list.some((c) => c.category === 'realestate')).toBe(false)
  })

  it('주거 자산을 빼면 비중의 분모에서도 빠진다', () => {
    const list = byCategory(DEMO, 'all', { excludeHousing: true })
    expect(list.some((c) => c.category === 'jeonse')).toBe(false)
    expect(list.find((c) => c.category === 'stock')!.share).toBeCloseTo(62 / 142)
  })

  it('시세 없는 종목은 금액에서 빼고 항목 수에는 남긴다', () => {
    const found = byCategory(noFx, 'all', { excludeHousing: false }).find((c) => c.category === 'stock')
    expect(found).toMatchObject({ value: 27e6, count: 4 })
  })

  it('빈 포트폴리오', () => {
    expect(byCategory(empty, 'all', { excludeHousing: false })).toEqual([])
  })
})

describe('stockSummary', () => {
  it('평가금액과 평가손익', () => {
    const s = stockSummary(DEMO, 'all', 'all')
    expect(s.value).toBe(62e6)
    expect(s.cost).toBe(52_640_000)
    expect(s.gain).toBe(9_360_000)
    expect(s.rate).toBeCloseTo(9_360_000 / 52_640_000)
  })

  it('국내와 해외를 나눈다', () => {
    expect(stockSummary(DEMO, 'all', 'domestic').value).toBe(27e6)
    expect(stockSummary(DEMO, 'all', 'overseas').value).toBe(35e6)
  })

  it('시세 없는 종목은 매수금액에서도 뺀다', () => {
    expect(stockSummary(noFx, 'all', 'all')).toMatchObject({ value: 27e6, cost: 23_800_000, gain: 3_200_000 })
    expect(stockSummary(noFx, 'all', 'overseas')).toEqual({ value: 0, cost: 0, gain: 0, rate: null })
  })

  it('빈 포트폴리오의 수익률은 null', () => {
    expect(stockSummary(empty, 'all', 'all').rate).toBeNull()
  })
})

describe('returnRate', () => {
  it('해외 주식은 달러 가격 기준이라 환율이 없어도 계산한다', () => {
    expect(returnRate(stock('AAPL'), noFx)).toBeCloseTo(250 / 190 - 1)
  })

  it('시세가 없거나 평균 단가가 0이면 null', () => {
    expect(returnRate(stock('005930'), noQuotes)).toBeNull()
    expect(returnRate({ ...stock('005930'), avgPrice: 0 }, DEMO)).toBeNull()
  })

  it('원금이 있는 자산만 수익률을 계산한다', () => {
    expect(returnRate(amountAsset('연금저축펀드'), DEMO)).toBeCloseTo(14 / 12 - 1)
    expect(returnRate(amountAsset('정기예금'), DEMO)).toBeNull()
  })
})

describe('잘못된 숫자', () => {
  const samsung = () => stock('005930')
  const withAsset = (changed: Asset): Portfolio => ({ ...DEMO, assets: DEMO.assets.map((a) => (a.id === changed.id ? changed : a)) })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])('수량이 %s이면 시세 없는 항목으로 다룬다', (quantity) => {
    const broken = { ...samsung(), quantity }
    const p = withAsset(broken)
    expect(valueOf(broken, p)).toBeNull()
    expect(summarize(p, 'all')).toMatchObject({ total: 427e6, net: 237e6, unpriced: [broken] })
    expect(byCategory(p, 'all', { excludeHousing: false }).find((c) => c.category === 'stock')!.value).toBe(47e6)
    expect(stockSummary(p, 'all', 'domestic')).toMatchObject({ value: 12e6, cost: 10_800_000, gain: 1_200_000 })
  })

  it('수량 0은 평가금액 0', () => {
    const none = { ...samsung(), quantity: 0 }
    expect(valueOf(none, withAsset(none))).toBe(0)
    expect(summarize(withAsset(none), 'all').unpriced).toEqual([])
  })

  it.each([0, -65_000, Number.NaN, Number.POSITIVE_INFINITY])(
    '평균 단가가 %s인 종목은 평가금액에만 넣고 손익과 수익률에서 뺀다',
    (avgPrice) => {
      const p = withAsset({ ...samsung(), avgPrice })
      const s = stockSummary(p, 'all', 'domestic')
      expect(s).toMatchObject({ value: 27e6, cost: 10_800_000, gain: 1_200_000 })
      expect(s.rate).toBeCloseTo(1_200_000 / 10_800_000)
      expect(returnRate({ ...samsung(), avgPrice }, p)).toBeNull()
    },
  )

  it('평균 단가가 있는 종목이 없으면 손익 0, 수익률 null', () => {
    const only = { ...DEMO, assets: [{ ...samsung(), avgPrice: 0 }] }
    expect(stockSummary(only, 'all', 'all')).toEqual({ value: 15e6, cost: 0, gain: 0, rate: null })
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY])('주식이 아닌 금액이 %s이면 null', (amount) => {
    const broken = { ...amountAsset('연금저축펀드'), amount }
    const p = withAsset(broken)
    expect(valueOf(broken, p)).toBeNull()
    expect(returnRate(broken, p)).toBeNull()
    expect(summarize(p, 'all')).toMatchObject({ total: 428e6, unpriced: [broken] })
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY])('대출 잔액이 %s이면 0으로 계산한다', (balance) => {
    const p = { ...DEMO, loans: DEMO.loans.map((l) => (l.id === 'loan-credit' ? { ...l, balance } : l)) }
    expect(summarize(p, 'all')).toMatchObject({ total: 442e6, debt: 180e6, net: 262e6 })
  })
})

describe('DEMO', () => {
  it('id는 겹치지 않고 참조는 존재하는 항목을 가리킨다', () => {
    const items = [...DEMO.assets, ...DEMO.loans, ...DEMO.goals, ...DEMO.owners]
    expect(new Set(items.map((x) => x.id)).size).toBe(items.length)

    const owners = new Set(DEMO.owners.map((o) => o.id))
    for (const x of [...DEMO.assets, ...DEMO.loans]) expect(owners.has(x.ownerId)).toBe(true)

    const lease = DEMO.loans.find((l) => l.name === '전세자금대출')!
    expect(DEMO.assets.find((a) => a.id === lease.assetId)?.category).toBe('jeonse')
    const repay = DEMO.goals.find((g) => g.type === 'loan')!
    expect(DEMO.loans.find((l) => l.id === repay.refId)?.name).toBe('신용대출')
  })

  it('월별 기록은 2026-01부터 2026-11까지', () => {
    expect(DEMO.snapshots).toHaveLength(11)
    expect(DEMO.snapshots[0].month).toBe('2026-01')
    expect(DEMO.snapshots.at(-1)).toEqual({ month: '2026-11', net: 246_000_000 })
  })
})
