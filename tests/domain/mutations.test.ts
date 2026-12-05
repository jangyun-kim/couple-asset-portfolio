import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { applyMutation, RuleError, type Mutation } from '../../src/domain/mutations'
import type { Asset, Goal, Loan, Portfolio, Schedule } from '../../src/domain/types'

const newAsset: Asset = { id: 'asset-new', category: 'cash', kind: '입출금', name: '새 통장', ownerId: 'owner-me', memo: '', amount: 1_000 }
const schedule: Schedule = { id: 'sch-1', date: '2026-12-20', title: '자동차세', ownerId: 'owner-me', memo: '', todo: ['고지서 확인', '납부'], refIds: [] }
const spare = { id: 'owner-new', name: '자녀' }
const withSpare = applyMutation(DEMO, { type: 'saveOwner', owner: spare })
const withChecks: Portfolio = {
  ...DEMO,
  schedules: [schedule],
  checks: { 'sch-1:0': true, 'sch-1:1': false, 'sch-10:0': true, '2027-01-15:asset-deposit:0': true },
}
const others = { 'sch-10:0': true, '2027-01-15:asset-deposit:0': true }

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') Object.values(value).forEach(freeze)
  return Object.freeze(value)
}

const fails = (p: Portfolio, m: Mutation, message: RegExp) => {
  expect(() => applyMutation(p, m)).toThrow(RuleError)
  expect(() => applyMutation(p, m)).toThrow(message)
}

describe('applyMutation save and delete', () => {
  it('drops the stale quote when a stock changes its ticker or market', () => {
    const samsung = DEMO.assets.find((a) => a.id === 'asset-samsung')!
    const renamed = applyMutation(DEMO, { type: 'saveAsset', asset: { ...samsung, name: '새 이름' } })
    expect(renamed.quotes['asset-samsung']).toBe(75_000)
    for (const change of [{ ticker: '000660' }, { market: 'KOSDAQ' as const }]) {
      const next = applyMutation(DEMO, { type: 'saveAsset', asset: { ...samsung, ...change } as Asset })
      expect(next.quotes).not.toHaveProperty('asset-samsung')
      expect(next.quoteNames).not.toHaveProperty('asset-samsung')
      expect(next.quotes['asset-aapl']).toBe(250)
    }
  })

  it('upserts by id', () => {
    const once = applyMutation(DEMO, { type: 'saveAsset', asset: newAsset })
    expect(applyMutation(once, { type: 'saveAsset', asset: newAsset }).assets).toHaveLength(DEMO.assets.length + 1)
    const renamed = applyMutation(once, { type: 'saveAsset', asset: { ...newAsset, name: '바뀐 통장' } })
    expect(renamed.assets.at(-1)?.name).toBe('바뀐 통장')
  })

  it('saves loans and goals and keeps their position', () => {
    const loan: Loan = { ...DEMO.loans[0], balance: 1 }
    expect(applyMutation(DEMO, { type: 'saveLoan', loan }).loans.map((l) => l.balance)).toEqual([1, 10_000_000])
    const goal: Goal = { ...DEMO.goals[0], target: 1 }
    expect(applyMutation(DEMO, { type: 'saveGoal', goal }).goals[0].target).toBe(1)
  })

  it('does not change the input', () => {
    const p = freeze(structuredClone(withChecks))
    const mutations: Mutation[] = [
      { type: 'saveAsset', asset: { ...newAsset } },
      { type: 'saveSchedule', schedule: { ...schedule, todo: [] } },
      { type: 'delete', target: 'schedule', id: 'sch-1' },
      { type: 'check', key: 'sch-1:1', value: true },
      { type: 'settings', monthlyExpense: 1 },
    ]
    for (const m of mutations) expect(applyMutation(p, m)).not.toBe(p)
    expect(p).toEqual(withChecks)
  })

  it('deletes by id and leaves references alone', () => {
    const p = applyMutation(DEMO, { type: 'delete', target: 'asset', id: 'asset-jeonse' })
    expect(p.assets).toHaveLength(DEMO.assets.length - 1)
    expect(p.loans[0].assetId).toBe('asset-jeonse')
    expect(applyMutation(DEMO, { type: 'delete', target: 'goal', id: 'goal-net' }).goals).toHaveLength(2)
  })

  it('puts a restored goal back at its place', () => {
    const goal = DEMO.goals[1]!
    const removed = applyMutation(DEMO, { type: 'delete', target: 'goal', id: goal.id })
    const ids = (p: Portfolio) => p.goals.map((g) => g.id)
    expect(ids(applyMutation(removed, { type: 'saveGoal', goal, at: 1 }))).toEqual(ids(DEMO))
    expect(ids(applyMutation(DEMO, { type: 'saveGoal', goal, at: 0 }))).toEqual(ids(DEMO))
  })

  it('stores a linked goal under the owner of its item and keeps it in step', () => {
    const goal: Goal = { id: 'g', type: 'asset', refId: 'asset-installment', name: '적금', target: 1, scope: 'all', memo: '' }
    const saved = applyMutation(DEMO, { type: 'saveGoal', goal })
    expect(saved.goals.at(-1)?.scope).toBe('owner-spouse')
    const asset = DEMO.assets.find((a) => a.id === 'asset-installment')!
    const moved = applyMutation(saved, { type: 'saveAsset', asset: { ...asset, ownerId: 'owner-joint' } })
    expect(moved.goals.at(-1)?.scope).toBe('owner-joint')
    const loanMoved = applyMutation(DEMO, { type: 'saveLoan', loan: { ...DEMO.loans[1], ownerId: 'owner-joint' } })
    expect(loanMoved.goals[2].scope).toBe('owner-joint')
  })
})

describe('applyMutation schedules and settings', () => {
  it('removes the checks of a deleted schedule only', () => {
    const p = applyMutation(withChecks, { type: 'delete', target: 'schedule', id: 'sch-1' })
    expect(p.schedules).toEqual([])
    expect(p.checks).toEqual(others)
  })

  it('resets checks when the todo list changes', () => {
    const p = applyMutation(withChecks, { type: 'saveSchedule', schedule: { ...schedule, todo: ['납부'] } })
    expect(p.checks).toEqual(others)
  })

  it('keeps checks when the todo list is unchanged', () => {
    const edited = { ...schedule, title: '자동차세 납부', todo: [...schedule.todo] }
    expect(applyMutation(withChecks, { type: 'saveSchedule', schedule: edited }).checks).toEqual(withChecks.checks)
  })

  it('adds a new schedule', () => {
    expect(applyMutation(DEMO, { type: 'saveSchedule', schedule }).schedules).toEqual([schedule])
  })

  it('stores checks and the monthly expense', () => {
    expect(applyMutation(DEMO, { type: 'check', key: 'sch-1:0', value: true }).checks).toEqual({ 'sch-1:0': true })
    expect(applyMutation(DEMO, { type: 'settings', monthlyExpense: 0 }).settings.monthlyExpense).toBe(0)
  })

  it('rejects an unusable monthly expense', () => {
    for (const monthlyExpense of [NaN, Infinity, -1]) fails(DEMO, { type: 'settings', monthlyExpense }, /월 생활비/)
  })
})

describe('applyMutation owner rules', () => {
  it('trims names and renames in place', () => {
    const p = applyMutation(DEMO, { type: 'saveOwner', owner: { id: 'owner-me', name: '  나  ' } })
    expect(p.owners.map((o) => o.name)).toEqual(['나', '배우자', '공동'])
    expect(applyMutation(p, { type: 'saveOwner', owner: p.owners[0] }).owners).toEqual(p.owners)
  })

  it('rejects empty, reserved and duplicate names', () => {
    fails(DEMO, { type: 'saveOwner', owner: { ...spare, name: '' } }, /이름을 입력/)
    fails(DEMO, { type: 'saveOwner', owner: { ...spare, name: '   ' } }, /이름을 입력/)
    fails(DEMO, { type: 'saveOwner', owner: { ...spare, name: ' 전체 ' } }, /전체/)
    fails(DEMO, { type: 'saveOwner', owner: { ...spare, name: ' 본인 ' } }, /이미/)
  })

  it('deletes an unused owner', () => {
    expect(applyMutation(withSpare, { type: 'delete', target: 'owner', id: spare.id }).owners).toEqual(DEMO.owners)
  })

  it('keeps owners in use by assets, loans, goals or schedules', () => {
    const remove: Mutation = { type: 'delete', target: 'owner', id: spare.id }
    const users: Partial<Portfolio>[] = [
      { assets: [{ ...newAsset, ownerId: spare.id }] },
      { loans: [{ ...DEMO.loans[0], ownerId: spare.id }] },
      { goals: [{ ...DEMO.goals[0], scope: spare.id }] },
      { schedules: [{ ...schedule, ownerId: spare.id }] },
    ]
    for (const user of users) fails({ ...withSpare, ...user }, remove, /사용 중/)
  })

  it('keeps the last owner', () => {
    const p: Portfolio = { ...DEMO, owners: [spare], assets: [], loans: [], goals: [] }
    fails(p, { type: 'delete', target: 'owner', id: spare.id }, /마지막/)
  })

  it('ignores deleting an unknown owner', () => {
    expect(applyMutation(DEMO, { type: 'delete', target: 'owner', id: 'gone' }).owners).toEqual(DEMO.owners)
  })
})

describe('saving an existing item', () => {
  const gone = '다른 곳에서 삭제한 항목이에요. 창을 닫고 확인해 주세요.'
  const owned = { ...withChecks }
  const cases: [string, Mutation, (p: Portfolio) => Portfolio][] = [
    ['asset', { type: 'saveAsset', asset: DEMO.assets[0]!, existing: true }, (p) => ({ ...p, assets: p.assets.slice(1) })],
    ['loan', { type: 'saveLoan', loan: DEMO.loans[0]!, existing: true }, (p) => ({ ...p, loans: p.loans.slice(1) })],
    ['goal', { type: 'saveGoal', goal: DEMO.goals[0]!, existing: true }, (p) => ({ ...p, goals: p.goals.slice(1) })],
    ['owner', { type: 'saveOwner', owner: spare, existing: true }, (p) => p],
    ['schedule', { type: 'saveSchedule', schedule, existing: true }, (p) => ({ ...p, schedules: [] })],
  ]

  it.each(cases)('refuses a deleted %s', (_name, m, removed) => {
    const p = removed(owned)
    expect(() => applyMutation(p, m)).toThrow(RuleError)
    expect(() => applyMutation(p, m)).toThrow(gone)
  })

  it.each(cases)('saves a %s that is still there, also when repeated', (name, m) => {
    const p = name === 'owner' ? { ...withSpare, schedules: [schedule] } : owned
    const once = applyMutation(p, m)
    expect(applyMutation(once, m)).toEqual(once)
  })

  it.each(cases)('brings a deleted %s back without the mark', (_name, m, removed) => {
    const { existing: _, ...plain } = m as Mutation & { existing?: true }
    expect(() => applyMutation(removed(owned), plain as Mutation)).not.toThrow()
  })
})

describe('deleting an existing item', () => {
  const targets = ['asset', 'loan', 'goal', 'owner', 'schedule'] as const

  it.each(targets)('refuses a %s that is already gone', (target) => {
    const m: Mutation = { type: 'delete', target, id: 'ghost', existing: true }
    expect(() => applyMutation(DEMO, m)).toThrow('다른 곳에서 삭제한 항목이에요.')
    expect(() => applyMutation(DEMO, { type: 'delete', target, id: 'ghost' })).not.toThrow()
  })

  it('deletes one that is still there', () => {
    const next = applyMutation(DEMO, { type: 'delete', target: 'asset', id: 'asset-gold', existing: true })
    expect(next.assets.map((a) => a.id)).not.toContain('asset-gold')
  })
})

describe('claiming an owner', () => {
  const claim = (ownerId: string, name: string, email = 'a@example.com'): Mutation => ({ type: 'claimOwner', ownerId, name, email })
  const owner = (p: Portfolio, id: string) => p.owners.find((o) => o.id === id)
  const mine = applyMutation(DEMO, claim('owner-me', '  하나 '))

  it('names the owner and links the account, the same when applied twice', () => {
    expect(owner(mine, 'owner-me')).toEqual({ id: 'owner-me', name: '하나', email: 'a@example.com' })
    expect(applyMutation(mine, claim('owner-me', '하나'))).toEqual(mine)
    expect(mine.assets).toEqual(DEMO.assets)
    expect(DEMO.owners[0]).not.toHaveProperty('email')
  })

  it('follows the owner name rules', () => {
    fails(DEMO, claim('owner-me', '  '), /이름을 입력/)
    fails(DEMO, claim('owner-me', '전체'), /전체/)
    fails(DEMO, claim('owner-me', ' 배우자 '), /이미 있는 명의 이름/)
  })

  it('adds a new owner for an unknown id', () => {
    const added = applyMutation(DEMO, claim('owner-new', '하나'))
    expect(added.owners.at(-1)).toEqual({ id: 'owner-new', name: '하나', email: 'a@example.com' })
    expect(applyMutation(added, claim('owner-new', '하나'))).toEqual(added)
  })

  it('refuses an owner of another account', () => {
    fails(mine, claim('owner-me', '두리', 'b@example.com'), /^이미 다른 사람이 고른 명의예요\.$/)
    expect(owner(applyMutation(mine, claim('owner-me', '하나', ' A@Example.com ')), 'owner-me')?.name).toBe('하나')
  })

  it('refuses the joint owner', () => {
    fails(DEMO, claim('owner-joint', '하나'), /공동/)
  })

  it('unlinks the other owners of the same account', () => {
    const both = applyMutation(mine, claim('owner-spouse', '두리', 'b@example.com'))
    const moved = applyMutation(both, claim('owner-new', '새이름', 'A@EXAMPLE.COM '))
    expect(owner(moved, 'owner-me')).toEqual({ id: 'owner-me', name: '하나' })
    expect(owner(moved, 'owner-me')).not.toHaveProperty('email')
    expect(owner(moved, 'owner-spouse')?.email).toBe('b@example.com')
    expect(owner(moved, 'owner-new')?.email).toBe('A@EXAMPLE.COM')
  })

  it('releases the link and keeps the name and the assets', () => {
    const release: Mutation = { type: 'releaseOwner', ownerId: 'owner-me' }
    const released = applyMutation(mine, release)
    expect(owner(released, 'owner-me')).toEqual({ id: 'owner-me', name: '하나' })
    expect(owner(released, 'owner-me')).not.toHaveProperty('email')
    expect(released.assets).toEqual(DEMO.assets)
    expect(applyMutation(released, release)).toEqual(released)
    expect(applyMutation(mine, { type: 'releaseOwner', ownerId: 'gone' })).toEqual(mine)
  })

  it('keeps the link through a rename', () => {
    const renamed = applyMutation(mine, { type: 'saveOwner', owner: { id: 'owner-me', name: '새이름' }, existing: true })
    expect(owner(renamed, 'owner-me')).toEqual({ id: 'owner-me', name: '새이름', email: 'a@example.com' })
  })

  it('brings the link back with a restored owner unless the account has moved on', () => {
    const added = applyMutation(DEMO, claim('owner-new', '하나'))
    const restore: Mutation = { type: 'saveOwner', owner: added.owners.at(-1)! }
    const deleted = applyMutation(added, { type: 'delete', target: 'owner', id: 'owner-new' })
    expect(applyMutation(deleted, restore).owners).toEqual(added.owners)
    const elsewhere = applyMutation(deleted, claim('owner-me', '두리'))
    const restored = applyMutation(elsewhere, restore)
    expect(owner(restored, 'owner-new')).toEqual({ id: 'owner-new', name: '하나' })
    expect(owner(restored, 'owner-new')).not.toHaveProperty('email')
  })
})

describe('taking a price average as the value', () => {
  const trade = { sgg: '11710', dong: '예시동', apt: '예시단지', area: 84 }
  const house = { id: 'asset-house', ownerId: 'owner-me', name: '예시 집', memo: '', category: 'realestate' as const, kind: '아파트', amount: 1, principal: 5, trade }
  const portfolio = (asset: object) => ({ ...DEMO, assets: [asset as typeof house] })
  const take = { type: 'revalue' as const, id: house.id, trade, amount: 900 }

  it('changes only the value of the item as it is now', () => {
    const changed = { ...house, name: '다른 사람이 고친 이름', principal: 7 }
    expect(applyMutation(portfolio(changed), take).assets).toEqual([{ ...changed, amount: 900 }])
  })

  it.each([
    ['became a lease', { ...house, category: 'jeonse', kind: '전세보증금' }],
    ['became a presale', { ...house, home: { presale: { price: 1 } } }],
    ['is linked to another area', { ...house, trade: { ...trade, area: 59 } }],
    ['lost its link', { ...house, trade: undefined }],
    ['is no longer an apartment', { ...house, kind: '토지' }],
  ])('refuses when the item %s', (_, asset) => {
    expect(() => applyMutation(portfolio(asset), take)).toThrow(RuleError)
  })

  it('refuses when the item is gone', () => {
    expect(() => applyMutation({ ...DEMO, assets: [] }, take)).toThrow(RuleError)
  })
})
