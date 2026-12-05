import { describe, expect, it } from 'vitest'
import { dealOf, homeInfo, housingOf } from '../../src/domain/home'
import type { Asset } from '../../src/domain/types'

const asset = (patch: Record<string, unknown>) =>
  ({ id: 'a', ownerId: 'o', name: '예시', memo: '', amount: 1, category: 'jeonse', kind: '전세보증금', ...patch }) as Asset

describe('home info', () => {
  it('keeps the stored values', () => {
    const full = { housing: '아파트', monthly: 500_000, signed: '2026-01-02', presale: { price: 700_000_000, expected: 800_000_000 } }
    expect(homeInfo(full)).toEqual(full)
    expect(homeInfo({ monthly: 0 })).toEqual({ monthly: 0 })
  })

  it.each([
    ['nothing', {}],
    ['not an object', 'text'],
    ['an unknown key', { housing: '아파트', other: 1 }],
    ['a blank housing', { housing: ' ' }],
    ['a negative rent', { monthly: -1 }],
    ['a broken date', { signed: '2026-02-30' }],
    ['a presale without a price', { presale: {} }],
    ['a broken expected price', { presale: { price: 1, expected: 0 } }],
    ['an unknown presale key', { presale: { price: 1, paid: 1 } }],
  ])('refuses %s', (_, value) => {
    expect(homeInfo(value)).toBeUndefined()
  })

  it('tells the deal from the category, kind and presale', () => {
    expect(dealOf(asset({}))).toBe('jeonse')
    expect(dealOf(asset({ kind: '월세보증금' }))).toBe('monthly')
    expect(dealOf(asset({ category: 'realestate', kind: '아파트' }))).toBe('sale')
    expect(dealOf(asset({ category: 'realestate', kind: '아파트', home: { presale: { price: 1 } } }))).toBe('presale')
    expect(dealOf(asset({ category: 'cash', kind: '입출금' }))).toBeUndefined()
  })

  it('reads the housing type from the kind of a property and from home of a lease', () => {
    expect(housingOf(asset({ category: 'realestate', kind: '빌라' }))).toBe('빌라')
    expect(housingOf(asset({ home: { housing: '아파트' } }))).toBe('아파트')
    expect(housingOf(asset({}))).toBe('')
  })
})
