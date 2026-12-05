import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { monthlyRecord } from '../../src/domain/record'
import type { Asset, Portfolio } from '../../src/domain/types'

const NOW = new Date('2026-12-05T03:00:00Z')

const cash = (amount: number): Asset => ({ id: 'asset-extra', ownerId: 'owner-me', category: 'cash', kind: '입출금', name: '통장', memo: '', amount })
const plus = (amount: number): Portfolio => ({ ...DEMO, assets: [...DEMO.assets, cash(amount)] })

describe('monthlyRecord', () => {
  it('records the whole net worth for this month', () => {
    expect(monthlyRecord(DEMO, NOW)).toEqual({ month: '2026-12', net: 252_000_000 })
  })

  it.each([
    ['2026-11-30T14:59:59Z', '2026-11'],
    ['2026-11-30T15:30:00Z', '2026-12'],
    ['2026-12-31T15:00:00Z', '2027-01'],
  ])('takes the month in Seoul at %s', (at, month) => {
    expect(monthlyRecord({ ...DEMO, snapshots: [] }, new Date(at))?.month).toBe(month)
  })

  it('rounds to whole won', () => {
    expect(monthlyRecord(plus(0.6), NOW)?.net).toBe(252_000_001)
  })

  it('records a negative net worth', () => {
    expect(monthlyRecord({ ...DEMO, assets: [] }, NOW)?.net).toBe(-190_000_000)
  })

  it('is nothing when the month already has the same value', () => {
    expect(monthlyRecord({ ...DEMO, snapshots: [{ month: '2026-12', net: 252_000_000 }] }, NOW)).toBeNull()
    expect(monthlyRecord({ ...plus(0.4), snapshots: [{ month: '2026-12', net: 252_000_000 }] }, NOW)).toBeNull()
  })

  it('is due again when the value of this month changed', () => {
    expect(monthlyRecord({ ...DEMO, snapshots: [{ month: '2026-12', net: 1 }] }, NOW)).toEqual({ month: '2026-12', net: 252_000_000 })
  })

  it('is nothing when there are no assets and no loans at all', () => {
    expect(monthlyRecord({ ...DEMO, assets: [], loans: [], snapshots: [] }, NOW)).toBeNull()
    expect(monthlyRecord({ ...DEMO, assets: [cash(0)], loans: [], snapshots: [] }, NOW)).toEqual({ month: '2026-12', net: 0 })
  })

  it.each([
    ['a stock without a price', { ...DEMO, quotes: {} }],
    ['no exchange rate', { ...DEMO, fx: null }],
    ['a total that is not a finite number', { ...DEMO, assets: [cash(1e308), { ...cash(1e308), id: 'asset-more' }] }],
  ])('is nothing with %s', (_, p) => {
    expect(monthlyRecord(p, NOW)).toBeNull()
  })
})
