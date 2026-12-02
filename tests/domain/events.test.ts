import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { checkKey, dLabel, events } from '../../src/domain/events'
import type { Portfolio, Schedule } from '../../src/domain/types'

const TODAY = '2026-12-02'
const custom: Schedule = {
  id: 'sch-1',
  date: '2026-12-20',
  title: '자동차세',
  ownerId: 'owner-me',
  memo: '',
  todo: ['고지서 확인'],
  refIds: ['asset-checking', 'deleted', 'loan-credit'],
}

describe('events', () => {
  it('builds the schedule from maturity dates in date order', () => {
    const e = events(DEMO, 'all', TODAY)
    expect(e.map((x) => dLabel(x.daysLeft))).toEqual(['D-44', 'D-98', 'D-200', 'D-302'])
    expect(e.map((x) => x.kind)).toEqual(['deposit', 'loan', 'installment', 'lease'])
    expect(e.map((x) => x.title)).toEqual(['정기예금 만기', '신용대출 만기', '자유적금 만기', '전세 계약·대출 만기'])
    expect(e[0].id).toBe('2027-01-15:asset-deposit')
    expect(e[3].id).toBe('2027-09-30:asset-jeonse')
    expect(e[3].refIds).toHaveLength(2)
    expect(e[3].ownerId).toBe('owner-joint')
  })

  it('fills default todos per kind', () => {
    expect(events(DEMO, 'all', TODAY).map((x) => x.todo)).toEqual([
      ['재예치할지, 다른 곳에 쓸지 정하기', '새 예금 금리 비교하기'],
      ['상환할지 연장할지 정하기', '연장 시 금리 확인하기'],
      ['적립금 사용처 정하기'],
      ['계약 갱신 의사 확인하기', '대출 연장 조건 확인하기', '이사 여부 정하기'],
    ])
  })

  it('drops the loan todo from a lease without a merged loan, keeping the check keys', () => {
    const lease = (loans: Portfolio['loans']) => events({ ...DEMO, loans }, 'all', TODAY).find((x) => x.kind === 'lease')!
    const alone = lease([])
    expect(alone.todo).toEqual(['계약 갱신 의사 확인하기', '이사 여부 정하기'])
    expect(alone.todo.map((_, i) => checkKey(alone, i))).toEqual(['2027-09-30:asset-jeonse:0', '2027-09-30:asset-jeonse:2'])
    expect(lease([{ ...DEMO.loans[0]!, maturity: '2027-10-31' }]).todo).toEqual(alone.todo)
    const merged = lease(DEMO.loans)
    expect(merged.todo.map((_, i) => checkKey(merged, i).slice(-1))).toEqual(['0', '1', '2'])
  })

  it('keeps past events first', () => {
    const late = events(DEMO, 'all', '2027-01-18')[0]
    expect(dLabel(late.daysLeft)).toBe('3일 지남')
  })

  it('merges custom schedules and drops missing references', () => {
    const first = events({ ...DEMO, schedules: [custom] }, 'all', TODAY)[0]
    expect(first).toEqual({
      id: 'sch-1',
      date: '2026-12-20',
      daysLeft: 18,
      kind: 'custom',
      title: '자동차세',
      ownerId: 'owner-me',
      refIds: ['asset-checking', 'loan-credit'],
      todo: ['고지서 확인'],
    })
    expect(dLabel(first.daysLeft)).toBe('D-18')
  })

  it('filters by owner', () => {
    const p = { ...DEMO, schedules: [custom] }
    expect(events(p, 'owner-me', TODAY).map((x) => x.title)).toEqual(['자동차세', '정기예금 만기', '신용대출 만기'])
    expect(events(p, 'owner-spouse', TODAY).map((x) => x.title)).toEqual(['자유적금 만기'])
  })

  it('shows a merged lease event to either owner', () => {
    const p: Portfolio = { ...DEMO, loans: [{ ...DEMO.loans[0], ownerId: 'owner-spouse' }] }
    for (const scope of ['owner-joint', 'owner-spouse']) {
      const lease = events(p, scope, TODAY).find((x) => x.kind === 'lease')
      expect(lease?.refIds).toEqual(['asset-jeonse', 'loan-jeonse'])
    }
    expect(events(p, 'owner-me', TODAY).some((x) => x.kind === 'lease')).toBe(false)
  })

  it('keeps a linked loan separate when its date differs', () => {
    const p = { ...DEMO, loans: [{ ...DEMO.loans[0], maturity: '2027-10-31' }] }
    const e = events(p, 'all', TODAY).filter((x) => x.date >= '2027-09-01')
    expect(e.map((x) => [x.kind, x.title, x.refIds])).toEqual([
      ['lease', '우리집 전세보증금 계약 만료', ['asset-jeonse']],
      ['loan', '전세자금대출 만기', ['loan-jeonse']],
    ])
  })

  it('treats a maturity on any other asset as a deposit event', () => {
    const p = { ...DEMO, loans: [], assets: [{ ...DEMO.assets[12], maturity: '2027-02-01' }] }
    expect(events(p, 'all', TODAY).map((x) => [x.kind, x.title])).toEqual([['deposit', '인덱스 펀드 만기']])
  })

  it('skips dates that are not real calendar days', () => {
    const p = {
      ...DEMO,
      loans: [],
      assets: [{ ...DEMO.assets[4], maturity: '2027-02-30' }, { ...DEMO.assets[5], maturity: '' }],
      schedules: [{ ...custom, date: 'soon' }],
    }
    expect(events(p, 'all', TODAY)).toEqual([])
  })
})

describe('dLabel', () => {
  it('formats the remaining days', () => {
    expect([44, 0, -3].map(dLabel)).toEqual(['D-44', 'D-DAY', '3일 지남'])
  })
})
