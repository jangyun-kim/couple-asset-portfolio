import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { monthChange, trend } from '../../src/domain/trend'
import type { Portfolio } from '../../src/domain/types'

const TODAY = '2026-12-02'

describe('trend', () => {
  it('ends with the live net worth of the current month', () => {
    expect(trend(DEMO, TODAY, 3)).toEqual([
      { month: '2026-10', net: 241e6 },
      { month: '2026-11', net: 246e6 },
      { month: '2026-12', net: 252e6 },
    ])
    expect(trend(DEMO, TODAY, 6)).toHaveLength(6)
    expect(trend(DEMO, TODAY, 12)).toHaveLength(12)
  })

  it('sorts snapshots and ignores the current and later months', () => {
    const p: Portfolio = {
      ...DEMO,
      snapshots: [
        { month: '2027-01', net: 1 },
        { month: '2026-11', net: 2 },
        { month: '2026-12', net: 3 },
        { month: '2026-10', net: 4 },
      ],
    }
    expect(trend(p, TODAY, 12).map((x) => [x.month, x.net])).toEqual([['2026-10', 4], ['2026-11', 2], ['2026-12', 252e6]])
  })

  it('stays inside the calendar window across years and skips broken rows', () => {
    const p: Portfolio = {
      ...DEMO,
      snapshots: [
        { month: '2026-10', net: 1 },
        { month: '2026-11', net: 2 },
        { month: '2026-12', net: 3 },
        { month: 'bad', net: 4 },
        { month: '2027-01', net: NaN },
      ],
    }
    expect(trend(p, '2027-02-10', 3).map((x) => x.month)).toEqual(['2026-12', '2027-02'])
  })

  it('has only the current month without snapshots and nothing for a bad date', () => {
    expect(trend({ ...DEMO, snapshots: [] }, TODAY, 12)).toEqual([{ month: '2026-12', net: 252e6 }])
    expect(trend(DEMO, 'bad', 12)).toEqual([])
  })
})

describe('monthChange', () => {
  const only = (month: string, net: number): Portfolio => ({ ...DEMO, snapshots: [{ month, net }] })

  it('compares with the previous month', () => {
    expect(monthChange(DEMO, TODAY)).toEqual({ amount: 6e6, rate: 6 / 246 })
    expect(monthChange(only('2026-12', 126e6), '2027-01-05')).toEqual({ amount: 126e6, rate: 1 })
  })

  it('reports a rise from a negative net worth as positive', () => {
    expect(monthChange(only('2026-11', -252e6), TODAY)).toEqual({ amount: 504e6, rate: 2 })
  })

  it('is null without a usable previous month', () => {
    expect(monthChange({ ...DEMO, snapshots: [] }, TODAY)).toBeNull()
    expect(monthChange(only('2026-10', 1e6), TODAY)).toBeNull()
    expect(monthChange(only('2026-11', 0), TODAY)).toBeNull()
    expect(monthChange(only('2026-11', NaN), TODAY)).toBeNull()
    expect(monthChange(DEMO, 'bad')).toBeNull()
  })
})
