import { describe, expect, it } from 'vitest'
import { createDemoRepository } from '../../src/data/demoRepository'
import { DEMO } from '../../src/data/demoData'
import { AuthRequiredError } from '../../src/data/repository'
import { events } from '../../src/domain/events'
import { monthChange, trend } from '../../src/domain/trend'

const TODAY = '2026-12-02'

describe('demo dates', () => {
  const load = (today: string, seed = DEMO) => createDemoRepository(seed, today).load()

  it('stay as written while today is in 2026-12', async () => {
    for (const today of ['2026-12-01', '2026-12-31']) {
      const { fetchedAt: _, ...data } = await load(today)
      const { fetchedAt: __, ...seed } = DEMO
      expect(data).toEqual(seed)
    }
  })

  it('move by whole months so the demo stays current', async () => {
    const data = await load('2027-03-20')
    expect(data.snapshots[0]!.month).toBe('2026-04')
    expect(data.snapshots.at(-1)).toEqual({ month: '2027-02', net: 246_000_000 })
    expect(data.assets.find((a) => a.id === 'asset-deposit')!.maturity).toBe('2027-04-15')
    expect(data.loans.find((l) => l.id === 'loan-credit')!.maturity).toBe('2027-06-10')
    expect(data.goals.map((g) => g.targetMonth)).toEqual(['2029-03', '2028-03', '2027-06'])
    expect(DEMO.snapshots.at(-1)!.month).toBe('2026-11')
    expect(DEMO.assets.find((a) => a.id === 'asset-deposit')!.maturity).toBe('2027-01-15')
  })

  it('keep the monthly change, the trend and upcoming events years later', async () => {
    const today = '2029-08-31'
    const data = await load(today)
    expect(monthChange(data, today)).not.toBeNull()
    expect(trend(data, today, 12)).toHaveLength(12)
    expect(events(data, 'all', today)[0]!.daysLeft).toBeGreaterThan(0)
    // 같은 날이던 전세 계약과 대출 만기는 계속 하나로 합쳐진다.
    expect(events(data, 'all', today)).toHaveLength(events(DEMO, 'all', TODAY).length)
  })

  it('clamp to the end of a shorter month and shift schedules', async () => {
    const schedule = { id: 's', date: '2026-12-31', title: 't', ownerId: 'owner-me', memo: '', todo: [], refIds: [] }
    const seed = { ...DEMO, schedules: [schedule] }
    expect((await load('2027-02-01', seed)).schedules[0]!.date).toBe('2027-02-28')
    expect((await load('2028-02-01', seed)).schedules[0]!.date).toBe('2028-02-29')
    // 9월 30일 만기가 2월로 옮겨지는 경우
    expect((await load('2027-05-01', seed)).assets.find((a) => a.id === 'asset-jeonse')!.maturity).toBe('2028-02-29')
  })
})

describe('demo repository', () => {
  it('is always an editor', async () => {
    expect(await createDemoRepository(DEMO, TODAY).role()).toBe('editor')
  })

  it('keeps changes in memory without touching the seed', async () => {
    const repo = createDemoRepository(DEMO, TODAY)
    const next = await repo.apply({ type: 'delete', target: 'asset', id: 'asset-gold' })
    expect(next.assets.some((a) => a.id === 'asset-gold')).toBe(false)
    expect((await repo.load()).assets.some((a) => a.id === 'asset-gold')).toBe(false)
    expect(DEMO.assets.some((a) => a.id === 'asset-gold')).toBe(true)
    expect((await createDemoRepository(DEMO, TODAY).load()).assets).toHaveLength(DEMO.assets.length)
  })

  it('does not let callers mutate its state', async () => {
    const repo = createDemoRepository(DEMO, TODAY)
    ;(await repo.load()).assets.length = 0
    expect((await repo.load()).assets).toHaveLength(DEMO.assets.length)
  })

  it('rejects rule violations', async () => {
    await expect(createDemoRepository(DEMO, TODAY).apply({ type: 'delete', target: 'owner', id: 'owner-me' })).rejects.toThrow(
      '사용 중인 명의',
    )
  })

  it('AuthRequiredError is identifiable', () => {
    expect(new AuthRequiredError()).toBeInstanceOf(Error)
    expect(new AuthRequiredError().name).toBe('AuthRequiredError')
  })
})

describe('demo quote lookup', () => {
  const repo = createDemoRepository(DEMO, TODAY)

  it('answers from the demo quotes', async () => {
    expect(await repo.lookupQuote!('KOSPI', '005930')).toEqual({ price: 75_000, name: '삼성전자' })
    expect(await repo.lookupQuote!('OVERSEAS', 'aapl')).toEqual({ price: 250, name: 'Apple Inc' })
  })

  it('knows the names in the built in list and nothing else', async () => {
    expect(await repo.lookupQuote!('KOSPI', '000660')).toEqual({ price: null, name: 'SK하이닉스' })
    expect(await repo.lookupQuote!('KOSPI', '999999')).toEqual({ price: null, name: null })
    expect(await repo.lookupQuote!('KOSDAQ', '005930')).toEqual({ price: null, name: null })
  })
})
