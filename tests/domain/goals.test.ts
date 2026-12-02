import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { goalItemIds, goalProgress, goalUnpriced, visibleGoals } from '../../src/domain/goals'
import { applyMutation } from '../../src/domain/mutations'
import type { Goal, Portfolio } from '../../src/domain/types'

const TODAY = '2026-12-02'
const [netGoal, cashGoal, loanGoal] = DEMO.goals
const base: Goal = { id: 'g', type: 'manual', name: '여행', target: 1_000_000, scope: 'all', memo: '' }

describe('goalProgress', () => {
  it('computes a net worth goal', () => {
    expect(goalProgress(DEMO, netGoal, TODAY)).toEqual({
      status: 'active', current: 252e6, rate: 0.84, left: 48e6, monthsLeft: 24, perMonth: 2e6,
    })
  })

  it('limits a net worth goal to its owner', () => {
    expect(goalProgress(DEMO, { ...netGoal, scope: 'owner-me' }, TODAY).current).toBe(60e6)
  })

  it('sums one category in scope', () => {
    expect(goalProgress(DEMO, cashGoal, TODAY).current).toBe(8e6)
    expect(goalProgress(DEMO, { ...cashGoal, scope: 'owner-me' }, TODAY).current).toBe(2e6)
  })

  it('treats a category without assets as empty, not missing', () => {
    const goal: Goal = { ...base, type: 'category', category: 'realestate' }
    expect(goalProgress(DEMO, goal, TODAY)).toMatchObject({ status: 'active', current: 0, rate: 0 })
  })

  it('uses the linked asset value whatever the goal scope says', () => {
    const goal: Goal = { ...base, type: 'asset', refId: 'asset-deposit', target: 50e6, scope: 'owner-spouse' }
    expect(goalProgress(DEMO, goal, TODAY)).toMatchObject({ current: 25e6, rate: 0.5 })
  })

  it('computes repayment as total minus balance', () => {
    expect(goalProgress(DEMO, loanGoal, TODAY)).toMatchObject({
      status: 'active', current: 10e6, rate: 0.5, left: 10e6, monthsLeft: 3,
    })
  })

  it('clamps the rate when the balance exceeds the total', () => {
    expect(goalProgress(DEMO, { ...loanGoal, target: 8e6 }, TODAY)).toMatchObject({ current: -2e6, rate: 0, left: 10e6 })
  })

  it('uses the typed amount for manual goals', () => {
    expect(goalProgress(DEMO, { ...base, current: 250_000 }, TODAY)).toEqual({
      status: 'active', current: 250_000, rate: 0.25, left: 750_000, monthsLeft: null, perMonth: null,
    })
  })

  it('marks reached goals done, even past the target month', () => {
    const goal: Goal = { ...base, current: 2_000_000, targetMonth: '2026-01' }
    expect(goalProgress(DEMO, goal, TODAY)).toMatchObject({ status: 'done', rate: 1, left: 0, perMonth: 0 })
  })

  it('asks for the whole remainder in the target month', () => {
    expect(goalProgress(DEMO, { ...netGoal, targetMonth: '2026-12' }, TODAY)).toMatchObject({
      status: 'active', monthsLeft: 0, perMonth: 48e6,
    })
  })

  it('marks goals overdue after the target month', () => {
    expect(goalProgress(DEMO, netGoal, '2029-01-01')).toMatchObject({ status: 'overdue', monthsLeft: 0, perMonth: 48e6 })
  })

  it('reports a deleted loan as missing', () => {
    const p = applyMutation(DEMO, { type: 'delete', target: 'loan', id: loanGoal.refId! })
    expect(goalProgress(p, loanGoal, TODAY)).toEqual({
      status: 'missingRef', current: 0, rate: 0, left: 20e6, monthsLeft: 3, perMonth: null,
    })
  })

  it('reports a deleted asset or an empty link as missing', () => {
    expect(goalProgress(DEMO, { ...base, type: 'asset', refId: 'gone' }, TODAY).status).toBe('missingRef')
    expect(goalProgress(DEMO, { ...base, type: 'loan' }, TODAY).status).toBe('missingRef')
  })

  it('gives null months for invalid dates', () => {
    for (const [goal, today] of [
      [netGoal, 'bad'],
      [netGoal, '2026-13-01'],
      [{ ...netGoal, targetMonth: '2028-13' }, TODAY],
      [{ ...netGoal, targetMonth: '' }, TODAY],
    ] as const) {
      expect(goalProgress(DEMO, goal, today)).toMatchObject({ status: 'active', monthsLeft: null, perMonth: null })
    }
  })

  it('never produces NaN', () => {
    const p: Portfolio = { ...DEMO, fx: null, quotes: {} }
    const goals: Goal[] = [
      { ...base, target: NaN, current: NaN },
      { ...base, target: 0 },
      { ...base, type: 'asset', refId: 'asset-aapl' },
      { ...netGoal, target: Infinity },
    ]
    for (const goal of goals) {
      const r = goalProgress(p, goal, TODAY)
      for (const v of [r.current, r.rate, r.left, r.monthsLeft ?? 0, r.perMonth ?? 0]) expect(Number.isFinite(v)).toBe(true)
    }
  })
})

describe('visibleGoals', () => {
  it('shows every goal in the full view and only owned goals otherwise', () => {
    expect(visibleGoals(DEMO, 'all')).toHaveLength(3)
    expect(visibleGoals(DEMO, 'owner-me').map((g) => g.id)).toEqual(['goal-credit'])
    expect(visibleGoals(DEMO, 'owner-spouse')).toEqual([])
  })

  it('follows the owner of the linked item', () => {
    const goal: Goal = { ...base, type: 'asset', refId: 'asset-installment', scope: 'owner-me' }
    const p = { ...DEMO, goals: [goal] }
    expect(visibleGoals(p, 'owner-spouse')).toEqual([goal])
    expect(visibleGoals(p, 'owner-me')).toEqual([])
  })

  it('falls back to the stored scope when the link is gone', () => {
    const goal: Goal = { ...base, type: 'loan', refId: 'gone', scope: 'owner-me' }
    expect(visibleGoals({ ...DEMO, goals: [goal] }, 'owner-me')).toEqual([goal])
  })
})

describe('goalItemIds', () => {
  it('lists the items behind the current amount', () => {
    expect(goalItemIds(DEMO, netGoal)).toEqual([])
    expect(goalItemIds(DEMO, { ...cashGoal, scope: 'owner-me' })).toEqual(['asset-emergency'])
    expect(goalItemIds(DEMO, loanGoal)).toEqual(['loan-credit'])
    expect(goalItemIds(DEMO, { ...base, type: 'asset', refId: 'asset-deposit' })).toEqual(['asset-deposit'])
    expect(goalItemIds(DEMO, { ...base, type: 'asset', refId: 'gone' })).toEqual([])
    expect(goalItemIds(DEMO, base)).toEqual([])
  })
})

describe('goalUnpriced', () => {
  const p: Portfolio = { ...DEMO, fx: null }

  it('counts the stocks left out of the current amount', () => {
    expect(goalUnpriced(p, netGoal)).toBe(2)
    expect(goalUnpriced(p, { ...netGoal, scope: 'owner-me' })).toBe(1)
    expect(goalUnpriced(p, { ...base, type: 'category', category: 'stock' })).toBe(2)
    expect(goalUnpriced(p, cashGoal)).toBe(0)
    expect(goalUnpriced(p, { ...base, type: 'asset', refId: 'asset-aapl' })).toBe(1)
    expect(goalUnpriced(p, loanGoal)).toBe(0)
    expect(goalUnpriced(p, base)).toBe(0)
  })
})
