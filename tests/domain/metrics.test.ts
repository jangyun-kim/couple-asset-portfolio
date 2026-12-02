import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { jeonseComposition, metrics } from '../../src/domain/metrics'
import type { Portfolio, Scope } from '../../src/domain/types'

const EMPTY: Portfolio = {
  ...DEMO,
  assets: [],
  loans: [],
  goals: [],
  schedules: [],
  quotes: {},
  settings: { monthlyExpense: 0 },
}

const byId = (p: Portfolio, scope: Scope) => Object.fromEntries(metrics(p, scope).map((x) => [x.id, x]))

describe('metrics', () => {
  it('computes the check values for the whole portfolio', () => {
    const m = Object.fromEntries(metrics(DEMO, 'all').map((x) => [x.id, x.value]))
    expect(m.debt).toBeCloseTo(190 / 442)
    expect(m.invest).toBeCloseTo(70 / 142)
    expect(m.abroad).toBeCloseTo(35 / 62)
    expect(m.pension).toBe(20e6)
    expect(m.emergency).toBeCloseTo(8 / 3.5)
    expect(m.interest).toBeCloseTo((180e6 * 0.038 + 10e6 * 0.052) / 12)
  })

  it('lists emergency only for the whole portfolio', () => {
    expect(metrics(DEMO, 'all').map((x) => x.id)).toEqual(['debt', 'invest', 'abroad', 'pension', 'emergency', 'interest'])
    expect(metrics(DEMO, DEMO.owners[0].id).some((x) => x.id === 'emergency')).toBe(false)
  })

  it('reports the amounts and items behind each value', () => {
    const m = byId(DEMO, 'all')
    expect(m.debt.rows).toEqual([['대출 합계', 190e6], ['총자산', 442e6]])
    expect(m.invest.rows).toEqual([['주식 + 투자', 70e6], ['금융자산 (주거·기타 제외)', 142e6]])
    expect(m.abroad.rows).toEqual([['해외 주식', 35e6], ['주식 합계', 62e6]])
    expect(m.pension.rows).toEqual([['연금 합계', 20e6], ['금융자산 (주거·기타 제외)', 142e6]])
    expect(m.emergency.rows).toEqual([['현금 합계', 8e6], ['월 생활비 (직접 입력)', 3.5e6]])
    expect(m.interest.rows.map(([label]) => label)).toEqual(['전세자금대출', '신용대출', '연간 합계'])
    expect(m.interest.rows[2][1]).toBeCloseTo(180e6 * 0.038 + 10e6 * 0.052)
    expect(m.debt.itemIds).toEqual(['loan-jeonse', 'loan-credit'])
    expect(m.abroad.itemIds).toEqual(['asset-aapl', 'asset-voo'])
    expect(m.emergency.itemIds).toEqual(['asset-checking', 'asset-emergency'])
  })

  it('excludes etc assets from financial assets', () => {
    const car = { id: 'car', category: 'etc' as const, kind: '자동차', name: '자동차', ownerId: 'owner-me', memo: '', amount: 50e6 }
    const m = byId({ ...DEMO, assets: [...DEMO.assets, car] }, 'all')
    expect(m.invest.value).toBeCloseTo(70 / 142)
    expect(m.debt.value).toBeCloseTo(190 / 492)
  })

  it('returns null ratios when the denominator is 0', () => {
    const m = byId(EMPTY, 'all')
    for (const id of ['debt', 'invest', 'abroad', 'emergency']) expect(m[id].value).toBeNull()
    expect(m.pension.value).toBe(0)
    expect(m.interest.value).toBe(0)
  })

  it('never produces NaN from invalid numbers', () => {
    const p: Portfolio = {
      ...DEMO,
      fx: null,
      loans: [{ ...DEMO.loans[0], balance: Number.NaN }, { ...DEMO.loans[1], rate: Number.NaN }],
      settings: { monthlyExpense: Number.NaN },
    }
    const list = metrics(p, 'all')
    for (const x of list) {
      expect(Number.isNaN(x.value)).toBe(false)
      for (const [, amount] of x.rows) expect(Number.isFinite(amount)).toBe(true)
    }
    const m = byId(p, 'all')
    expect(m.emergency.value).toBeNull()
    expect(m.abroad.value).toBe(0)
    expect(m.interest.value).toBe(0)
  })
})

describe('jeonseComposition', () => {
  it('splits the deposit into own and borrowed money', () => {
    expect(jeonseComposition(DEMO, 'asset-jeonse')).toEqual({ own: 120e6, borrowed: 180e6 })
  })

  it('never reports negative own money', () => {
    const p = { ...DEMO, loans: [{ ...DEMO.loans[0], balance: 400e6 }] }
    expect(jeonseComposition(p, 'asset-jeonse')).toEqual({ own: 0, borrowed: 400e6 })
  })

  it('returns zeros for an unknown asset', () => {
    expect(jeonseComposition(DEMO, 'nope')).toEqual({ own: 0, borrowed: 0 })
  })
})
