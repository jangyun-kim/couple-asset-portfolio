import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { findSheetIssues, fromRows, toRows } from '../../src/data/google/schema'
import type { Asset, Loan } from '../../src/domain/types'
import {
  draftOf,
  emptyDraft,
  emptyGoal,
  emptySchedule,
  goalDraftOf,
  moveIn,
  switchDeal,
  priced,
  repriced,
  validateAsset,
  validateGoal,
  validateSchedule,
  type AssetDraft,
  type FormKind,
  type GoalDraft,
} from '../../src/forms/validate'

const draft = (category: FormKind, fields: Partial<AssetDraft> = {}): AssetDraft => ({
  ...emptyDraft('id-new', category, 'owner-me'),
  name: '이름',
  ...fields,
})

const stock = (fields: Partial<AssetDraft> = {}) => draft('stock', { ticker: '005930', quantity: '10', avgPrice: '65,000', ...fields })

function errors(d: AssetDraft): string[] {
  const result = validateAsset(d)
  return result.ok ? [] : Object.keys(result.errors).sort()
}

function saved(d: AssetDraft): Asset | Loan {
  const result = validateAsset(d)
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.asset
}

describe('validateAsset', () => {
  it('reads 만원 input as won and omits blank optional fields', () => {
    expect(saved(draft('cash', { amount: '1,200', memo: '  ' }))).toStrictEqual({
      id: 'id-new',
      category: 'cash',
      kind: '입출금',
      name: '이름',
      ownerId: 'owner-me',
      memo: '',
      amount: 12_000_000,
    })
    expect(saved(draft('invest', { amount: '1234.5678', principal: '1000' }))).toMatchObject({ amount: 12_345_678, principal: 10_000_000 })
    expect(saved(draft('savings', { amount: '0', rate: '3.4', maturity: '2027-01-15' }))).toMatchObject({ amount: 0, rate: 3.4, maturity: '2027-01-15' })
  })

  it('rejects amounts that are not non-negative numbers', () => {
    for (const amount of ['', 'abc', '-1', '1e3', '9'.repeat(400)]) expect(errors(draft('cash', { amount })), amount).toEqual(['amount'])
    expect(errors(draft('invest', { amount: '1', principal: '-1' }))).toEqual(['principal'])
    expect(errors(draft('savings', { amount: '1', rate: 'x' }))).toEqual(['rate'])
  })

  it('rejects invalid dates and requires the lease end date', () => {
    expect(errors(draft('savings', { amount: '1', maturity: '2027-02-30' }))).toEqual(['maturity'])
    expect(errors(draft('jeonse', { amount: '1' }))).toEqual(['maturity'])
    expect(saved(draft('jeonse', { amount: '1', maturity: '2027-09-30' }))).toMatchObject({ maturity: '2027-09-30' })
  })

  it('requires a name except for stocks', () => {
    expect(errors(draft('cash', { name: ' ', amount: '1' }))).toEqual(['name'])
    expect(errors(draft('loan', { name: '', amount: '1', rate: '1' }))).toEqual(['name'])
    expect(saved(stock({ name: '' }))).toMatchObject({ name: '' })
  })

  it('requires an owner', () => {
    expect(errors(draft('cash', { ownerId: '', amount: '1' }))).toEqual(['ownerId'])
  })

  it('stores a normalized ticker and the market of the kind', () => {
    expect(saved(stock({ kind: '해외', ticker: ' aapl ', avgPrice: '190.5' }))).toMatchObject({ market: 'OVERSEAS', ticker: 'AAPL', avgPrice: 190.5 })
    expect(saved(stock({ kind: '코스닥' }))).toMatchObject({ market: 'KOSDAQ', quantity: 10, avgPrice: 65_000 })
    expect(saved(stock())).not.toHaveProperty('manualPrice')
    expect(saved(stock({ manualPrice: '80,000' }))).toMatchObject({ manualPrice: 80_000 })
  })

  it('rejects what loading would skip or discard for stocks', () => {
    for (const ticker of ['', '  ', '")', 'AAPL']) expect(errors(stock({ ticker })), ticker).toEqual(['ticker'])
    for (const quantity of ['', '0', '-1', 'abc']) expect(errors(stock({ quantity })), quantity).toEqual(['quantity'])
    expect(errors(stock({ avgPrice: '0' }))).toEqual(['avgPrice'])
    expect(errors(stock({ manualPrice: '0' }))).toEqual(['manualPrice'])
  })

  it('builds a loan', () => {
    expect(saved(draft('loan', { amount: '1,000', rate: '0', assetId: 'asset-jeonse' }))).toStrictEqual({
      id: 'id-new',
      kind: '전세대출',
      name: '이름',
      ownerId: 'owner-me',
      memo: '',
      balance: 10_000_000,
      rate: 0,
      assetId: 'asset-jeonse',
    })
    expect(errors(draft('loan', { amount: '1', rate: '' }))).toEqual(['rate'])
    expect(errors(draft('loan', { amount: '-1', rate: '-1' }))).toEqual(['amount', 'rate'])
  })

  it('presets the market of a new stock', () => {
    expect(emptyDraft('x', 'stock', 'o', 'OVERSEAS').kind).toBe('해외')
    expect(emptyDraft('x', 'stock', 'o').kind).toBe('코스피')
    expect(emptyDraft('x', 'loan', 'o').kind).toBe('전세대출')
  })

  it('round-trips every demo item unchanged', () => {
    for (const a of DEMO.assets) expect(saved(draftOf(a))).toStrictEqual(a)
    for (const l of DEMO.loans) expect(saved(draftOf(l))).toStrictEqual(l)
  })

  it('produces records the sheet reads back without issues', () => {
    const asset = saved(stock({ name: '', manualPrice: '1' })) as Asset
    const cash = { ...(saved(draft('cash', { amount: '1' })) as Asset), id: 'id-cash' }
    const loan = { ...(saved(draft('loan', { amount: '1', rate: '1' })) as Loan), id: 'id-loan' }
    const { quotes: _, ...rows } = toRows({ ...DEMO, assets: [asset, cash], loans: [loan] })
    expect(findSheetIssues(rows)).toEqual([])
    expect(fromRows(rows, '')).toMatchObject({ assets: [asset, cash], loans: [loan] })
  })
})

describe('validateSchedule', () => {
  const draft = { ...emptySchedule('s1', 'o1'), title: '세금', date: '2026-12-10' }

  it('splits the todo text and trims the title and memo', () => {
    const result = validateSchedule({ ...draft, title: ' 세금 ', memo: ' m ', todo: 'a, ,b,', refIds: ['x'] })
    expect(result).toEqual({
      ok: true,
      schedule: { id: 's1', date: '2026-12-10', title: '세금', ownerId: 'o1', memo: 'm', todo: ['a', 'b'], refIds: ['x'] },
    })
  })

  it('rejects values the sheet would drop', () => {
    expect(validateSchedule({ ...draft, title: ' ', date: '2027-02-30', ownerId: '' })).toMatchObject({
      ok: false,
      errors: { title: expect.any(String), date: '날짜를 확인해 주세요', ownerId: expect.any(String) },
    })
    expect(validateSchedule({ ...draft, date: '' })).toMatchObject({ ok: false, errors: { date: '날짜를 입력해 주세요' } })
  })
})

describe('validateGoal', () => {
  const goalDraft = (fields: Partial<GoalDraft> = {}): GoalDraft => ({
    ...emptyGoal('goal-new', 'all'),
    name: '목표',
    target: '1,000',
    ...fields,
  })
  const goalOf = (d: GoalDraft) => {
    const result = validateGoal(d)
    if (!result.ok) throw new Error(JSON.stringify(result.errors))
    return result.goal
  }
  const goalErrors = (d: GoalDraft) => {
    const result = validateGoal(d)
    return result.ok ? [] : Object.keys(result.errors).sort()
  }

  it('keeps only the values the method uses', () => {
    const filled = { category: 'cash' as const, refId: 'loan-credit', current: '5', targetMonth: ' ', memo: ' 메모 ' }
    expect(goalOf(goalDraft(filled))).toStrictEqual({
      id: 'goal-new', type: 'net', name: '목표', target: 10_000_000, scope: 'all', memo: '메모',
    })
    expect(goalOf(goalDraft({ ...filled, type: 'category' }))).toMatchObject({ category: 'cash' })
    expect(goalOf(goalDraft({ ...filled, type: 'loan', targetMonth: '2028-12' }))).toMatchObject({
      refId: 'loan-credit', targetMonth: '2028-12',
    })
    expect(goalOf(goalDraft({ ...filled, type: 'manual' }))).toMatchObject({ current: 50_000 })
    expect(goalOf(goalDraft({ type: 'manual', current: '' }))).toMatchObject({ current: 0 })
  })

  it('reports what is missing or wrong', () => {
    expect(goalErrors(goalDraft({ name: ' ', target: '0', scope: '' }))).toEqual(['name', 'scope', 'target'])
    for (const target of ['', '-1', 'abc', '0.00001']) expect(goalErrors(goalDraft({ target }))).toEqual(['target'])
    expect(goalErrors(goalDraft({ type: 'asset' }))).toEqual(['refId'])
    expect(goalErrors(goalDraft({ type: 'manual', current: '-3' }))).toEqual(['current'])
    for (const targetMonth of ['2028.12', '2028-13', '2028-1']) {
      expect(goalErrors(goalDraft({ targetMonth }))).toEqual(['targetMonth'])
    }
  })

  it('produces goals the sheet reads back unchanged', () => {
    const goals = (['net', 'category', 'asset', 'loan', 'manual'] as const).map((type, i) =>
      goalOf(goalDraft({ id: `goal-${i}`, type, refId: 'loan-credit', category: 'cash', current: '0.5', targetMonth: '2028-12' })),
    )
    const rows = toRows({ ...DEMO, goals })
    expect(findSheetIssues(rows)).toEqual([])
    expect(fromRows(rows, '').goals).toStrictEqual(goals)
  })

  it('round-trips a stored goal through the form', () => {
    for (const goal of DEMO.goals) expect(goalOf(goalDraftOf(goal))).toStrictEqual(goal)
  })
})

describe('price currency', () => {
  const start = () => priced({ ...emptyDraft('a', 'stock', 'o'), ticker: '005930', avgPrice: '65,000', manualPrice: '70,000' })

  it('empties the prices when the currency changes and restores them on the way back', () => {
    const overseas = repriced(start(), { ...start().draft, kind: '해외' })
    expect(overseas.draft).toMatchObject({ kind: '해외', avgPrice: '', manualPrice: '', ticker: '005930' })
    const typed = repriced(overseas, { ...overseas.draft, avgPrice: '190' })
    const back = repriced(typed, { ...typed.draft, kind: '코스닥' })
    expect(back.draft).toMatchObject({ avgPrice: '65,000', manualPrice: '70,000' })
    expect(repriced(back, { ...back.draft, kind: '해외' }).draft).toMatchObject({ avgPrice: '190', manualPrice: '' })
  })

  it('keeps the prices between domestic markets', () => {
    expect(repriced(start(), { ...start().draft, kind: '코스닥' }).draft.avgPrice).toBe('65,000')
  })

  it('remembers the currency while another category is chosen', () => {
    const overseas = repriced(start(), { ...start().draft, kind: '해외' })
    const typed = repriced(overseas, { ...overseas.draft, avgPrice: '190' })
    const cash = repriced(typed, { ...typed.draft, category: 'cash', kind: '입출금' })
    const stock = repriced(cash, { ...cash.draft, category: 'stock', kind: '코스피' })
    expect(stock.draft.avgPrice).toBe('65,000')
  })
})

describe('pasted ticker', () => {
  it('is saved without its prefix', () => {
    const result = validateAsset({ ...emptyDraft('a', 'stock', 'o'), ticker: 'krx:005930', quantity: '1', avgPrice: '1' })
    expect(result).toMatchObject({ ok: true, asset: { ticker: '005930' } })
  })
})

describe('home contracts', () => {
  const lease = (fields: Partial<AssetDraft> = {}) => draft('jeonse', { amount: '10,000', maturity: '2027-05-05', ...fields })

  it('keeps rent only for a monthly contract and links a trade only for an apartment', () => {
    const trade = { sgg: '11110', dong: '', apt: '예시', area: 84 }
    expect(saved(lease({ monthly: '50', trade }))).toMatchObject({ home: { housing: '아파트' }, trade })
    expect(saved(lease({ monthly: '50' }))).not.toHaveProperty('home.monthly')
    expect(saved(lease({ housing: '빌라', trade }))).not.toHaveProperty('trade')
  })

  it('rejects broken values', () => {
    expect(errors(lease({ deal: 'monthly', kind: '월세보증금', monthly: '-1' }))).toEqual(['monthly'])
    expect(errors(lease({ signed: '2026-02-30' }))).toEqual(['signed'])
    expect(errors(draft('realestate', { deal: 'presale', price: '0', amount: '', expected: 'x' }))).toEqual(['amount', 'expected', 'price'])
  })

  it('reads a stored contract back into the same item', () => {
    const items: Asset[] = [
      { id: 'a', ownerId: 'o', name: '이름', memo: '', category: 'jeonse', kind: '월세보증금', amount: 10_000_000, maturity: '2027-05-05', home: { housing: '빌라', monthly: 650_000, signed: '2026-01-02' } },
      { id: 'b', ownerId: 'o', name: '이름', memo: '', category: 'realestate', kind: '아파트', amount: 70_000_000, maturity: '2028-06-01', home: { presale: { price: 700_000_000, expected: 800_000_000 } } },
      { id: 'c', ownerId: 'o', name: '이름', memo: '', category: 'realestate', kind: '아파트', amount: 700_000_000, principal: 600_000_000, home: { signed: '2026-01-02' } },
    ]
    for (const item of items) expect(saved(draftOf(item))).toStrictEqual(item)
  })

  it('fills a purchase from a presale on moving in', () => {
    const before = draftOf({ id: 'b', ownerId: 'o', name: '이름', memo: '', category: 'realestate', kind: '아파트', amount: 70_000_000, maturity: '2028-06-01', home: { presale: { price: 700_000_000 } } })
    const result = saved(moveIn(before, '2028-06-02'))
    expect(result).toMatchObject({ id: 'b', amount: 700_000_000, principal: 700_000_000, home: { signed: '2028-06-02' } })
    expect(result).not.toHaveProperty('maturity')
    expect(result).not.toHaveProperty('home.presale')
    expect(moveIn({ ...before, expected: '80,000' }, '2028-06-02').amount).toBe('80,000')
  })
})

describe('switching the deal of a lease without a housing type', () => {
  const stored = draftOf({ id: 'a', ownerId: 'o', name: '이름', memo: '', category: 'jeonse', kind: '전세보증금', amount: 10_000_000, maturity: '2027-05-05' })

  it('leaves it unpicked after a look at a purchase', () => {
    const away = switchDeal(stored, stored, 'sale', {})
    expect(away.draft.kind).toBe('아파트')
    const back = switchDeal(away.draft, stored, 'jeonse', away.shelf)
    expect(back.draft).toEqual(stored)
  })

  it('keeps a type picked while away', () => {
    const away = switchDeal(stored, stored, 'sale', {})
    expect(switchDeal({ ...away.draft, kind: '빌라' }, stored, 'jeonse', away.shelf).draft.housing).toBe('빌라')
  })
})
