import { describe, expect, it } from 'vitest'
import { REGIONS } from '../../src/data/regions'
import { areaKey, complexesOf, recentMonths, summarizeTrades, type Deal, type TradeLink } from '../../src/domain/trade'

const LINK: TradeLink = { sgg: '11110', dong: '예시동', apt: '예시단지', area: 84 }
const deal = (patch: Partial<Deal>): Deal => ({
  dong: '예시동',
  apt: '예시단지',
  area: 84.8,
  floor: 10,
  price: 500_000_000,
  date: '2026-11-01',
  direct: false,
  cancelled: false,
  ...patch,
})

describe('trade summary', () => {
  it('groups areas by their whole square metres', () => {
    expect([84, 84.01, 84.97, 85].map(areaKey)).toEqual([84, 84, 84, 85])
  })

  it('lists months back from today', () => {
    expect(recentMonths('2026-02-15', 4)).toEqual(['202602', '202601', '202512', '202511'])
  })

  it('takes the newest deal and averages the last three months', () => {
    const result = summarizeTrades(
      [
        deal({ date: '2026-09-05', price: 400_000_000 }),
        deal({ date: '2026-11-20', price: 600_000_000, floor: 20 }),
        deal({ date: '2026-09-04', price: 100_000_000 }),
      ],
      LINK,
      '2026-12-05',
    )
    expect(result.latest).toMatchObject({ date: '2026-11-20', floor: 20 })
    expect(result.average).toEqual({ price: 500_000_000, count: 2 })
  })

  it('leaves out other complexes, other areas and cancelled deals', () => {
    const result = summarizeTrades(
      [deal({ apt: '다른단지' }), deal({ dong: '다른동' }), deal({ area: 59.9 }), deal({ cancelled: true })],
      LINK,
      '2026-12-05',
    )
    expect(result).toEqual({ latest: null, average: null })
  })

  it('shows a direct deal as the latest but keeps it out of the average', () => {
    const result = summarizeTrades([deal({ date: '2026-12-01', direct: true, price: 100_000_000 }), deal({})], LINK, '2026-12-05')
    expect(result.latest?.direct).toBe(true)
    expect(result.average).toEqual({ price: 500_000_000, count: 1 })
  })

  it('keeps an older latest deal when the last three months are empty', () => {
    const result = summarizeTrades([deal({ date: '2026-03-01' })], LINK, '2026-12-05')
    expect(result.latest?.date).toBe('2026-03-01')
    expect(result.average).toBeNull()
  })

  it('lists each complex once with its areas', () => {
    expect(complexesOf([deal({ area: 84.9 }), deal({ area: 59.2 }), deal({ area: 84.1 }), deal({ apt: '가단지' }), deal({ apt: '빈', cancelled: true })])).toEqual([
      { dong: '예시동', apt: '가단지', areas: [84] },
      { dong: '예시동', apt: '예시단지', areas: [59, 84] },
    ])
  })
})

describe('regions', () => {
  const all = REGIONS.flatMap(([, list]) => list)

  it('has unique five digit codes', () => {
    expect(all.every(([code]) => /^\d{5}$/.test(code))).toBe(true)
    expect(new Set(all.map(([code]) => code)).size).toBe(all.length)
  })

  it('offers districts instead of the city that has them', () => {
    const codes = new Set(all.map(([code]) => code))
    expect(codes.has('11710')).toBe(true)
    expect(codes.has('41111')).toBe(true)
    expect(codes.has('41110')).toBe(false)
    expect(codes.has('36110')).toBe(true)
  })
})
