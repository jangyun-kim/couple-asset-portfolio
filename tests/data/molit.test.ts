import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTrades, createTradeSource, TradeError } from '../../src/data/molit'
import { fakeMolit, item, rentItem } from './fakeMolit'

const KEY = 'test-key+/='
let now = 1_000_000
beforeEach(() => {
  localStorage.clear()
  now = 1_000_000
})
const source = (molit: ReturnType<typeof fakeMolit>) => createTradeSource({ key: KEY, fetchFn: molit.fetch, now: () => now })!
const HOUR = 3_600_000

describe('trade source', () => {
  it('is absent without a key', () => {
    expect(createTradeSource({ key: '' })).toBeNull()
    expect(createTradeSource({ key: undefined })).toBeNull()
  })

  it('reads the deals of a district and month', async () => {
    const molit = fakeMolit({ '202611': [item({ dealAmount: '318,000', excluUseAr: '84.97', floor: '20', dealDay: '3' }), item({ dealingGbn: '직거래', cdealType: 'O', floor: ' ' })] })
    const { deals } = await source(molit).months('11110', ['202611'], '202612')
    expect(deals[0]).toEqual({ dong: '예시동', apt: '예시단지', area: 84.97, floor: 20, price: 3_180_000_000, date: '2026-11-03', direct: false, cancelled: false })
    expect(deals[1]).toMatchObject({ floor: null, direct: true, cancelled: true })
    const url = new URL(molit.calls[0]!)
    expect(url.origin + url.pathname).toBe('https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ serviceKey: KEY, LAWD_CD: '11110', DEAL_YMD: '202611' })
  })

  it('reads every page of a busy month', async () => {
    const molit = fakeMolit({ '202611': Array.from({ length: 2300 }, () => item({})) })
    expect((await source(molit).months('11110', ['202611'], '202612')).deals).toHaveLength(2300)
    expect(molit.calls).toHaveLength(3)
  })

  it('reuses a recent month for twelve hours and an old one for a week', async () => {
    const molit = fakeMolit({ '202610': [item({})], '202601': [item({})] })
    const trades = source(molit)
    await trades.months('11110', ['202610', '202601'], '202612')
    now += 11 * HOUR
    await trades.months('11110', ['202610', '202601'], '202612')
    expect(molit.calls).toHaveLength(2)
    now += 2 * HOUR
    await trades.months('11110', ['202610', '202601'], '202612')
    expect(molit.calls).toHaveLength(3)
    now += 7 * 24 * HOUR
    await trades.months('11110', ['202601'], '202612')
    expect(molit.calls).toHaveLength(4)
  })

  it('asks once when the same month is wanted twice at the same time', async () => {
    const molit = fakeMolit({ '202611': [item({})] })
    const trades = source(molit)
    await Promise.all([trades.months('11110', ['202611'], '202612'), trades.months('11110', ['202611'], '202612')])
    expect(molit.calls).toHaveLength(1)
  })

  it('shows what it kept, with its age, when the service fails', async () => {
    const molit = fakeMolit({ '202611': [item({})] })
    const trades = source(molit)
    await trades.months('11110', ['202611'], '202612')
    const kept = now
    now += 20 * HOUR
    molit.fail = 500
    const result = await trades.months('11110', ['202611'], '202612')
    expect(result.deals).toHaveLength(1)
    expect(result.fetchedAt).toBe(kept)
  })

  it.each([
    ['the network is down', 'offline', '실거래가를 불러오지 못했어요.'],
    ['the answer is not the expected XML', 200, '실거래가를 불러오지 못했어요.'],
    ['the day limit is used up', 'quota', '오늘 조회 한도를 다 썼어요.'],
    ['the key is refused', 'key', '실거래가를 불러오지 못했어요.'],
  ] as const)('explains when %s without showing the key', async (_, fail, words) => {
    const molit = fakeMolit({})
    molit.fail = fail
    const error = await source(molit)
      .months('11110', ['202611'], '202612')
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TradeError)
    expect((error as Error).message).toBe(words)
    expect((error as Error).cause).toBeUndefined()
  })

  it('keeps neither the key nor more than forty months', async () => {
    const molit = fakeMolit({})
    const trades = source(molit)
    for (let i = 0; i < 45; i++) {
      now += 1
      await trades.months(String(11000 + i), ['202611'], '202612')
    }
    const keys = Object.keys(localStorage).filter((k) => k.startsWith('fund.trade.'))
    expect(keys).toHaveLength(40)
    expect(keys).not.toContain('fund.trade.11000.202611')
    expect(Object.values({ ...localStorage }).join()).not.toContain(KEY)
  })

  it('still answers when the device cannot keep anything', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    const molit = fakeMolit({ '202611': [item({})] })
    expect((await source(molit).months('11110', ['202611'], '202612')).deals).toHaveLength(1)
    vi.restoreAllMocks()
  })
})

describe('forgetting trades', () => {
  it('removes what was kept, and a late answer is not kept again', async () => {
    const molit = fakeMolit({ '202611': [item({})], '202610': [item({})] })
    const trades = source(molit)
    await trades.months('11110', ['202611'], '202612')
    const late = trades.months('11110', ['202610'], '202612')
    clearTrades()
    await late
    expect(Object.keys(localStorage).filter((k) => k.startsWith('fund.trade.'))).toEqual([])
  })
})

describe('room taken on the device', () => {
  const kept = () => Object.entries({ ...localStorage }).filter(([k]) => k.startsWith('fund.trade.'))
  const size = () => kept().reduce((sum, [k, v]) => sum + k.length + String(v).length, 0)
  const busy = () => fakeMolit({ '202611': Array.from({ length: 2000 }, () => item({})) })

  it('stays within about a million characters however many big districts are read', { timeout: 30_000 }, async () => {
    const trades = source(busy())
    for (let i = 0; i < 14; i++) {
      now += 1
      await trades.months(String(11000 + i), ['202611'], '202612')
    }
    expect(size()).toBeLessThanOrEqual(1_000_000)
    expect(kept().map(([k]) => k)).toContain('fund.trade.11013.202611')
    expect(kept().length).toBeLessThan(14)
  })

  it('takes under sixty characters a deal and reads them back whole', async () => {
    const molit = busy()
    const trades = source(molit)
    const first = await trades.months('11110', ['202611'], '202612')
    expect(size()).toBeLessThan(2000 * 60)
    const again = await trades.months('11110', ['202611'], '202612')
    expect(again.deals).toEqual(first.deals)
    expect(molit.calls).toHaveLength(2)
  })

  it('gives up what it kept when the storage is full, so other saves get room', async () => {
    const molit = fakeMolit({ '202611': [item({})], '202610': [item({})] })
    const trades = source(molit)
    await trades.months('11110', ['202611'], '202612')
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    await trades.months('11110', ['202610'], '202612')
    spy.mockRestore()
    expect(kept()).toEqual([])
  })
})

describe('rent deals', () => {
  const one = fakeMolit({}, { '202611': [rentItem({ deposit: '90,000', monthlyRent: '1,200', contractType: '갱신', floor: '7', dealDay: '7' })] })

  it('reads deposit, monthly rent and the contract mark', async () => {
    const { deals } = await source(one).rents('11110', ['202611'], '202612')
    expect(deals).toEqual([
      { dong: '예시동', apt: '예시단지', area: 84.8, floor: 7, deposit: 900_000_000, monthly: 12_000_000, date: '2026-11-07', contract: 'renewal' },
    ])
    const url = new URL(one.calls[0]!)
    expect(url.pathname).toBe('/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent')
  })

  it('skips a row without a deposit and keeps an unknown mark as unmarked', async () => {
    const molit = fakeMolit({}, { '202611': [rentItem({ deposit: ' ' }), rentItem({ contractType: ' ', deposit: '0', monthlyRent: '100' })] })
    const { deals } = await source(molit).rents('11110', ['202611'], '202612')
    expect(deals).toMatchObject([{ deposit: 0, monthly: 1_000_000, contract: '' }])
  })

  it('keeps rents apart from sales, compactly, and reads them back whole', async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => rentItem({ aptNm: `긴이름의예시단지${i % 40}`, contractType: i % 2 ? '갱신' : '' }))
    const molit = fakeMolit({ '202611': [item({})] }, { '202611': rows })
    const trades = source(molit)
    await trades.months('11110', ['202611'], '202612')
    const first = await trades.rents('11110', ['202611'], '202612')
    const size = localStorage.getItem('fund.trade.rent.11110.202611')!.length
    expect(size).toBeLessThan(2000 * 40)
    const calls = molit.calls.length
    expect((await trades.rents('11110', ['202611'], '202612')).deals).toEqual(first.deals)
    expect((await trades.months('11110', ['202611'], '202612')).deals).toHaveLength(1)
    expect(molit.calls).toHaveLength(calls)
    clearTrades()
    expect(Object.keys(localStorage).filter((k) => k.startsWith('fund.trade.'))).toEqual([])
  })

  it('fails on its own while sales still work', async () => {
    const molit = fakeMolit({ '202611': [item({})] })
    molit.rentFail = true
    await expect(source(molit).rents('11110', ['202611'], '202612')).rejects.toThrow('실거래가를 불러오지 못했어요.')
    expect((await source(molit).months('11110', ['202611'], '202612')).deals).toHaveLength(1)
  })
})
