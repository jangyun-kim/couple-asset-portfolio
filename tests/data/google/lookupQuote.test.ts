import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO } from '../../../src/data/demoData'
import { findSheetIssues, TABS } from '../../../src/data/google/schema'
import { createSheetsRepository } from '../../../src/data/google/sheetsRepository'
import type { Asset } from '../../../src/domain/types'
import { fakeGoogle, fakeTokens, SCRATCH, SHEET_ID } from './fakeGoogle'

const NOTHING = { price: null, name: null }

function setup() {
  const google = fakeGoogle(DEMO)
  const tokens = fakeTokens()
  const wait = vi.fn(async (_ms: number) => {})
  return { google, tokens, wait, repo: createSheetsRepository(SHEET_ID, tokens, google.fetchFn, wait) }
}

const tabsOf = (google: ReturnType<typeof fakeGoogle>) => JSON.stringify(TABS.map((tab) => google.sheet[tab]))

const formulaWrites = (google: ReturnType<typeof fakeGoogle>) =>
  google.writes().filter((c) => c.body?.valueInputOption === 'USER_ENTERED')

beforeEach(() => localStorage.clear())

describe('lookupQuote', () => {
  it('creates a hidden scratch tab, reads the quote and clears it', async () => {
    const { google, repo } = setup()
    const before = tabsOf(google)
    expect(await repo.lookupQuote!('KOSPI', '005930')).toEqual({ price: 75_000, name: '이름 KRX:005930' })
    expect(google.added()).toEqual([{ title: SCRATCH, hidden: true }])
    expect(google.scratch()).toEqual([])
    expect(tabsOf(google)).toBe(before)
    expect(google.written().every((tab) => tab === SCRATCH)).toBe(true)
    expect(formulaWrites(google)[0]!.body!.data[0]!.values).toEqual([
      ['=IFERROR(GOOGLEFINANCE("KRX:005930","price"),"")', '=IFERROR(GOOGLEFINANCE("KRX:005930","name"),"")', 'q:KRX:005930'],
    ])
    const data = await repo.load()
    expect(data.assets).toEqual(DEMO.assets)
    expect(findSheetIssues(google.sheet)).toEqual([])
  })

  it('reuses the scratch tab', async () => {
    const { google, repo } = setup()
    await repo.lookupQuote!('KOSPI', '005930')
    expect(await repo.lookupQuote!('OVERSEAS', 'aapl')).toEqual({ price: 250, name: '이름 AAPL' })
    expect(google.added()).toHaveLength(1)
  })

  it('retries briefly and gives up on an unknown ticker', async () => {
    const { google, repo, wait } = setup()
    expect(await repo.lookupQuote!('KOSPI', '999999')).toEqual(NOTHING)
    expect(wait.mock.calls.length).toBeGreaterThan(0)
    expect(wait.mock.calls.reduce((total, [ms]) => total + ms, 0)).toBeLessThanOrEqual(5000)
    expect(google.scratch()).toEqual([])
  })

  it('waits for a formula that is still loading', async () => {
    const { google, repo, wait } = setup()
    google.state.loading = 1
    expect(await repo.lookupQuote!('KOSPI', '005930')).toMatchObject({ price: 75_000 })
    expect(wait).toHaveBeenCalledTimes(1)
  })

  it('stops retrying when another operation is waiting', async () => {
    const { repo, wait } = setup()
    const lookup = repo.lookupQuote!('KOSPI', '999999')
    const load = repo.load()
    await Promise.all([lookup, load])
    expect(wait).not.toHaveBeenCalled()
  })

  it('never sends an unsafe ticker', async () => {
    const { google, repo } = setup()
    expect(await repo.lookupQuote!('KOSPI', '")&A1')).toEqual(NOTHING)
    expect(await repo.lookupQuote!('OVERSEAS', '=1+1')).toEqual(NOTHING)
    expect(google.calls).toEqual([])
  })

  it('writes nothing for a viewer', async () => {
    const { google, repo } = setup()
    google.state.canEdit = false
    expect(await repo.lookupQuote!('KOSPI', '005930')).toEqual(NOTHING)
    expect(google.writes()).toEqual([])
    expect(google.added()).toEqual([])
  })

  it('leaves a scratch tab holding something else alone', async () => {
    const { google, repo } = setup()
    google.sheet[SCRATCH] = [['내 메모']]
    expect(await repo.lookupQuote!('KOSPI', '005930')).toEqual(NOTHING)
    expect(google.writes()).toEqual([])
    expect(google.sheet[SCRATCH]).toEqual([['내 메모']])
  })

  it.each(['offline', 'garbage', 401, 500] as const)('resolves to nothing when reading fails (%s)', async (reply) => {
    const { google, repo } = setup()
    google.state.fail = { read: reply }
    expect(await repo.lookupQuote!('KOSPI', '005930')).toEqual(NOTHING)
  })

  it('resolves to nothing without a token', async () => {
    const { tokens, repo } = setup()
    tokens.token = null
    await expect(repo.lookupQuote!('KOSPI', '005930')).resolves.toEqual(NOTHING)
  })

  it('clears the cell when the formula write may have landed but failed', async () => {
    const { google, repo } = setup()
    google.state.fail = { formula: 500 }
    expect(await repo.lookupQuote!('KOSPI', '005930')).toEqual(NOTHING)
    expect(google.writes().at(-1)!.body).toMatchObject({ valueInputOption: 'RAW', data: [{ values: [['', '', '']] }] })
  })

  it('resolves to nothing when the scratch tab cannot be created', async () => {
    const { google, repo } = setup()
    google.state.fail = { add: 403 }
    expect(await repo.lookupQuote!('KOSPI', '005930')).toEqual(NOTHING)
    expect(google.writes().filter((c) => c.body!.data)).toEqual([])
  })

  it('runs in turn with saves', async () => {
    const { google, repo } = setup()
    const cash: Asset = { id: 'asset-new', ownerId: 'owner-me', category: 'cash', kind: '입출금', name: '새 통장', memo: '', amount: 1000 }
    const saved = repo.apply({ type: 'saveAsset', asset: cash })
    const lookup = repo.lookupQuote!('KOSPI', '005930')
    await Promise.all([saved, lookup])
    const written = google.written()
    expect(written.indexOf('assets')).toBeLessThan(written.indexOf(SCRATCH))
  })
})
