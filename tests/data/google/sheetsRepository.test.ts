import { beforeEach, describe, expect, it } from 'vitest'
import { cache } from '../../../src/data/cache'
import { DEMO } from '../../../src/data/demoData'
import { findSheetIssues, TABS, toRows } from '../../../src/data/google/schema'
import { createSheetsRepository } from '../../../src/data/google/sheetsRepository'
import { AuthRequiredError, PermissionError, RequestError, SheetAccessError, SheetDataError } from '../../../src/data/repository'
import { RuleError } from '../../../src/domain/mutations'
import type { Asset, Portfolio, StockAsset } from '../../../src/domain/types'
import { fakeGoogle, fakeTokens, PRICES, SHEET_ID, TOKEN, typedFormula } from './fakeGoogle'

const SEED: Portfolio = {
  ...DEMO,
  schedules: [{ id: 'schedule-1', date: '2026-12-20', title: '세금', ownerId: 'owner-me', memo: '', todo: ['서류'], refIds: [] }],
  checks: { 'schedule-1:0': true },
}

const NEW: Asset = { id: 'asset-new', ownerId: 'owner-me', category: 'cash', kind: '입출금', name: '새 통장', memo: '', amount: 1000 }
const samsung = SEED.assets[0] as StockAsset

function setup(seed: Portfolio = SEED) {
  const google = fakeGoogle(seed)
  const tokens = fakeTokens()
  return { google, tokens, repo: createSheetsRepository(SHEET_ID, tokens, google.fetchFn) }
}

const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => expect.unreachable('should reject'),
    (error: Error) => error,
  )

const ids = (rows: unknown[][]) => rows.slice(1).map((r) => r[0])

beforeEach(() => localStorage.clear())

describe('cache after logout', () => {
  it('is not rewritten by a load that was in flight when the cache was cleared', async () => {
    const { repo } = setup()
    const loading = repo.load()
    cache.clear()
    await loading
    expect(cache.read(SHEET_ID)).toBeNull()
  })

  it('is not rewritten by a save or a later call of the same repository', async () => {
    const { repo } = setup()
    const saving = repo.apply({ type: 'saveAsset', asset: NEW })
    cache.clear()
    await saving
    await repo.load()
    expect(cache.read(SHEET_ID)).toBeNull()
  })

  it('belongs to one sheet', async () => {
    const { repo } = setup()
    await repo.load()
    expect(cache.read(SHEET_ID)).not.toBeNull()
    expect(cache.read('another-sheet')).toBeNull()
  })
})

describe('load', () => {
  it('reads every tab unformatted with the token', async () => {
    const { google, repo } = setup()
    const data = await repo.load()
    expect(data.assets).toEqual(SEED.assets)
    expect(data.loans).toEqual(SEED.loans)
    expect(data.checks).toEqual(SEED.checks)
    expect(data.quotes['asset-samsung']).toBe(75_000)
    expect(data.fx).toBe(1400)
    expect(Date.parse(data.fetchedAt)).not.toBeNaN()
    const read = google.calls.find((c) => c.url.searchParams.get('valueRenderOption') === 'UNFORMATTED_VALUE')!
    expect(read.url.origin).toBe('https://sheets.googleapis.com')
    expect(read.url.pathname).toBe(`/v4/spreadsheets/${SHEET_ID}/values:batchGet`)
    expect(read.url.searchParams.getAll('ranges')).toEqual([...TABS])
    expect(read.url.searchParams.get('dateTimeRenderOption')).toBe('FORMATTED_STRING')
    const formulas = google.calls.find((c) => c.url.searchParams.get('valueRenderOption') === 'FORMULA')!
    expect(formulas.url.searchParams.getAll('ranges')).toEqual(TABS.filter((tab) => tab !== 'snapshots'))
    expect(formulas.url.searchParams.get('dateTimeRenderOption')).toBe('FORMATTED_STRING')
    expect(google.calls.every((c) => c.authorization === `Bearer ${TOKEN}`)).toBe(true)
    expect(google.writes()).toEqual([])
  })

  it('caches what it loaded', async () => {
    const { repo } = setup()
    const data = await repo.load()
    expect(cache.read(SHEET_ID)).toEqual(data)
  })

  it('ignores a quote whose formula belongs to another ticker', async () => {
    const { google, repo } = setup()
    google.sheet.assets.find((r) => r[0] === 'asset-samsung')![8] = '000660'
    const data = await repo.load()
    expect(data.quotes).not.toHaveProperty('asset-samsung')
    expect(data.quoteNames).not.toHaveProperty('asset-samsung')
    expect(data.quotes['asset-aapl']).toBe(250)
  })

  it('requires login without sending anything', async () => {
    const { google, tokens, repo } = setup()
    tokens.token = null
    await expect(repo.load()).rejects.toBeInstanceOf(AuthRequiredError)
    await expect(repo.role()).rejects.toBeInstanceOf(AuthRequiredError)
    await expect(repo.apply({ type: 'saveAsset', asset: NEW })).rejects.toBeInstanceOf(AuthRequiredError)
    expect(google.calls).toEqual([])
  })

  it('turns 401 into AuthRequiredError and drops the rejected token', async () => {
    const { google, tokens, repo } = setup()
    google.state.fail = { read: 401 }
    await expect(repo.load()).rejects.toBeInstanceOf(AuthRequiredError)
    expect(tokens.token).toBeNull()
  })

  it.each([403, 404])('turns %s on read into SheetAccessError', async (status) => {
    const { google, tokens, repo } = setup()
    google.state.fail = { read: status }
    const error = await caught(repo.load())
    expect(error).toBeInstanceOf(SheetAccessError)
    expect(error).not.toBeInstanceOf(AuthRequiredError)
    expect(error.message).toMatch(/[가-힣]/)
    expect(tokens.token).toBe(TOKEN)
    expect(cache.read(SHEET_ID)).toBeNull()
  })

  it.each(['offline', 'garbage', 500, 429, 400] as const)('rejects in Korean and keeps the cache when reading fails (%s)', async (reply) => {
    const { google, repo } = setup()
    const before = await repo.load()
    google.state.fail = { read: reply }
    const error = await caught(repo.load())
    expect(error).toBeInstanceOf(RuleError)
    expect(error.message).toMatch(/[가-힣]/)
    expect(error.message).not.toContain(TOKEN)
    expect(cache.read(SHEET_ID)).toEqual(before)
  })

  it.each(['{}', '{"valueRanges":[]}', 'null'])('refuses a response that does not cover every tab: %s', async (body) => {
    const repo = createSheetsRepository(SHEET_ID, fakeTokens(), (async () => new Response(body)) as typeof fetch)
    await expect(repo.load()).rejects.toBeInstanceOf(RequestError)
  })
})

describe('role', () => {
  it('asks Drive whether the file can be edited', async () => {
    const { google, repo } = setup()
    expect(await repo.role()).toBe('editor')
    const url = google.calls[0]!.url
    expect(url.pathname).toBe(`/drive/v3/files/${SHEET_ID}`)
    expect(url.searchParams.get('fields')).toBe('capabilities(canEdit)')
    google.state.canEdit = false
    expect(await repo.role()).toBe('viewer')
    google.state.canEdit = undefined
    expect(await repo.role()).toBe('viewer')
  })

  it.each([403, 404])('is viewer when Drive answers %s', async (status) => {
    const { google, repo } = setup()
    google.state.fail = { role: status }
    expect(await repo.role()).toBe('viewer')
  })

  it('does not guess on other failures', async () => {
    const { google, repo } = setup()
    google.state.fail = { role: 401 }
    await expect(repo.role()).rejects.toBeInstanceOf(AuthRequiredError)
    const other = setup()
    other.google.state.fail = { role: 'offline' }
    await expect(other.repo.role()).rejects.toBeInstanceOf(RequestError)
  })
})

describe('apply', () => {
  it('rejects a viewer without writing', async () => {
    const { google, repo } = setup()
    google.state.canEdit = false
    await expect(repo.apply({ type: 'saveAsset', asset: NEW })).rejects.toBeInstanceOf(PermissionError)
    expect(google.writes()).toEqual([])
    expect(cache.read(SHEET_ID)).toBeNull()
  })

  it('writes only the changed tab, as RAW, in one request', async () => {
    const { google, repo } = setup()
    const asset: Asset = { ...NEW, name: '=IMPORTXML("x")', memo: '+82' }
    const next = await repo.apply({ type: 'saveAsset', asset })
    expect(next.assets.at(-1)).toEqual(asset)
    expect(google.writes()).toHaveLength(1)
    const [write] = google.writes()
    expect(write!.method).toBe('POST')
    expect(write!.url.pathname).toBe(`/v4/spreadsheets/${SHEET_ID}/values:batchUpdate`)
    expect(write!.body!.valueInputOption).toBe('RAW')
    expect(google.written()).toEqual(['assets'])
    expect(google.rows('assets').at(-1)).toContain('=IMPORTXML("x")')
    expect(cache.read(SHEET_ID)).toEqual(next)
  })

  it('reads the latest data before changing it', async () => {
    const { google, repo } = setup()
    await repo.load()
    google.sheet.assets.find((r) => r[0] === 'asset-gold')![3] = '다른 기기에서 바꾼 이름'
    const next = await repo.apply({ type: 'saveAsset', asset: NEW })
    expect(next.assets.find((a) => a.id === 'asset-gold')?.name).toBe('다른 기기에서 바꾼 이름')
    expect(google.rows('assets').flat()).toContain('다른 기기에서 바꾼 이름')
  })

  it('keeps one row when the same asset is saved twice', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: NEW })
    await repo.apply({ type: 'saveAsset', asset: NEW })
    expect(ids(google.rows('assets')).filter((id) => id === NEW.id)).toHaveLength(1)
    expect(google.writes().filter((c) => c.body!.valueInputOption === 'RAW')).toHaveLength(1)
  })

  it('runs overlapping saves one after another', async () => {
    const { google, repo } = setup()
    await Promise.all([
      repo.apply({ type: 'saveAsset', asset: NEW }),
      repo.apply({ type: 'saveAsset', asset: { ...NEW, id: 'asset-new-2' } }),
    ])
    expect(ids(google.rows('assets'))).toEqual([...SEED.assets.map((a) => a.id), 'asset-new', 'asset-new-2'])
  })

  it('does not let an earlier load put old data back into the cache', async () => {
    const { repo } = setup()
    const [, saved] = await Promise.all([repo.load(), repo.apply({ type: 'saveAsset', asset: NEW })])
    expect(cache.read(SHEET_ID)).toEqual(saved)
  })

  it('blanks the former last row after a delete', async () => {
    const { google, repo } = setup()
    const before = google.rows('assets').length
    await repo.apply({ type: 'delete', target: 'asset', id: 'asset-deposit' })
    const sent = google.writes()[0]!.body!.data[0]!.values
    expect(sent).toHaveLength(before)
    expect(sent.at(-1)!.every((c) => c === '')).toBe(true)
    expect(sent.at(-1)).toHaveLength(sent[0]!.length)
    expect(google.rows('assets')).toHaveLength(before - 1)
    expect(findSheetIssues(google.sheet)).toEqual([])
  })

  it('writes several changed tabs in one request', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'delete', target: 'schedule', id: 'schedule-1' })
    expect(google.writes()).toHaveLength(1)
    expect(google.written()).toEqual(['schedules', 'checks'])
    expect(google.rows('schedules')).toHaveLength(1)
    expect(google.rows('checks')).toHaveLength(1)
  })

  it('never rewrites snapshots', async () => {
    const { google, repo } = setup()
    google.sheet.snapshots.push(['bad', 'row'])
    await repo.apply({ type: 'saveAsset', asset: NEW })
    expect(google.written()).toEqual(['assets'])
  })

  it('writes nothing when nothing changes', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'delete', target: 'asset', id: 'ghost' })
    expect(google.writes()).toEqual([])
  })

  it('does not write when a rule is broken', async () => {
    const { google, repo } = setup()
    await expect(repo.apply({ type: 'delete', target: 'owner', id: 'owner-me' })).rejects.toThrow('사용 중인 명의')
    expect(google.writes()).toEqual([])
  })

  it('refuses to rewrite a tab with content it could not read, naming tab and row', async () => {
    const { google, repo } = setup()
    google.sheet.assets[5]![12] = '2,500만원'
    const error = await caught(repo.apply({ type: 'saveAsset', asset: NEW }))
    expect(error).toBeInstanceOf(SheetDataError)
    expect(error).toMatchObject({ tab: 'assets', row: 6 })
    expect(error.message).toContain('assets')
    expect(error.message).toContain('6행')
    expect(google.writes()).toEqual([])
    expect(cache.read(SHEET_ID)).toBeNull()
  })

  it('refuses everything when any of the tabs to write has an issue', async () => {
    const { google, repo } = setup()
    google.sheet.checks[1]!.push('메모')
    await expect(repo.apply({ type: 'delete', target: 'schedule', id: 'schedule-1' })).rejects.toBeInstanceOf(SheetDataError)
    expect(google.writes()).toEqual([])
  })

  it('refuses to add to a tab with a changed header', async () => {
    const { google, repo } = setup()
    google.sheet.loans[0]![0] = '번호'
    await expect(repo.apply({ type: 'saveLoan', loan: { ...SEED.loans[0]!, id: 'loan-new' } })).rejects.toBeInstanceOf(SheetDataError)
    expect(google.writes()).toEqual([])
  })

  it.each([
    ['a sum', '=1500000+300000', 1_800_000],
    ['a reference', '=quotes!B3*10', 750_000],
  ])('refuses to replace a hand typed formula with its value: %s', async (_, formula, value) => {
    const { google, repo } = setup()
    const cell = typedFormula(formula, value)
    google.sheet.assets[5]![12] = cell
    expect((await repo.load()).assets[4]).toMatchObject({ amount: value })
    const error = await caught(repo.apply({ type: 'saveAsset', asset: NEW }))
    expect(error).toBeInstanceOf(SheetDataError)
    expect(error).toMatchObject({ tab: 'assets', row: 6 })
    expect(error.message).toContain('6행')
    expect(google.writes()).toEqual([])
    expect(google.sheet.assets[5]![12]).toBe(cell)
  })

  it('refuses before writing any tab when one of them holds a formula', async () => {
    const { google, repo } = setup()
    google.sheet.checks[1]![1] = typedFormula('=0+1', 1)
    await expect(repo.apply({ type: 'delete', target: 'schedule', id: 'schedule-1' })).rejects.toMatchObject({ tab: 'checks', row: 2 })
    expect(google.writes()).toEqual([])
  })

  it('notices a formula that shows nothing', async () => {
    const { google, repo } = setup()
    google.sheet.loans.push([typedFormula('=IF(FALSE,1,"")', '')])
    const row = google.sheet.loans.length
    await expect(repo.apply({ type: 'delete', target: 'loan', id: 'loan-credit' })).rejects.toMatchObject({ tab: 'loans', row })
    expect(google.writes()).toEqual([])
  })

  it('leaves a formula in a tab it does not write', async () => {
    const { google, repo } = setup()
    const cell = typedFormula('=2+3', 5)
    google.sheet.loans[1]![6] = cell
    await repo.apply({ type: 'saveAsset', asset: NEW })
    expect(google.written()).toEqual(['assets'])
    expect(google.sheet.loans[1]![6]).toBe(cell)
  })

  it('does not take ordinary cells or text beginning with = for formulas', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: { ...NEW, name: '=1+1', memo: '=SUM(A1)' } })
    google.sheet.checks[1]![1] = true
    await repo.apply({ type: 'saveAsset', asset: { ...NEW, name: '=1+1', memo: '=2' } })
    await repo.apply({ type: 'check', key: 'schedule-1:1', value: true })
    expect(google.written()).toEqual(['assets', 'assets', 'checks'])
    expect((await repo.load()).assets.at(-1)).toMatchObject({ name: '=1+1', memo: '=2' })
  })

  it('still saves to other tabs', async () => {
    const { google, repo } = setup()
    google.sheet.loans[1]![5] = '모름'
    await repo.apply({ type: 'saveAsset', asset: NEW })
    expect(google.written()).toEqual(['assets'])
    expect(google.sheet.loans[1]![5]).toBe('모름')
  })

  it('does not delete an owner while a tab that may refer to it is unreadable', async () => {
    const { google, repo } = setup({ ...SEED, owners: [...SEED.owners, { id: 'owner-extra', name: '추가' }] })
    google.sheet.loans[1]![1] = 'owner-extra'
    google.sheet.loans[1]![5] = '모름'
    await expect(repo.apply({ type: 'delete', target: 'owner', id: 'owner-extra' })).rejects.toBeInstanceOf(SheetDataError)
    expect(google.writes()).toEqual([])
  })

  it.each([
    ['NaN amount', { ...NEW, amount: NaN }],
    ['negative amount', { ...NEW, amount: -1 }],
    ['NaN optional value', { ...NEW, principal: NaN }],
    ['zero manual price', { ...samsung, manualPrice: 0 }],
    ['empty owner', { ...NEW, ownerId: '' }],
    ['bad date', { ...NEW, maturity: '2027-13-01' }],
  ] as [string, Asset][])('refuses a value that would not survive a reload: %s', async (_, asset) => {
    const { google, repo } = setup()
    await expect(repo.apply({ type: 'saveAsset', asset })).rejects.toBeInstanceOf(SheetDataError)
    expect(google.writes()).toEqual([])
  })

  it('accepts empty or undefined optional values', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: { ...NEW, maturity: undefined, principal: undefined } })
    await repo.apply({ type: 'saveLoan', loan: { ...SEED.loans[1]!, maturity: '', assetId: undefined } })
    expect(google.written()).toEqual(['assets', 'loans'])
  })

  it.each([
    [403, PermissionError],
    [401, AuthRequiredError],
    [500, RequestError],
    ['offline', RequestError],
  ] as const)('rejects a failed write (%s) and leaves the cache alone', async (reply, type) => {
    const { google, repo } = setup()
    const before = await repo.load()
    google.state.fail = { raw: reply }
    const error = await caught(repo.apply({ type: 'saveAsset', asset: NEW }))
    expect(error).toBeInstanceOf(type)
    if (reply === 403) expect(error).not.toBeInstanceOf(AuthRequiredError)
    expect(error.message).toMatch(reply === 401 ? /.*/ : /[가-힣]/)
    expect(cache.read(SHEET_ID)).toEqual(before)
    expect(google.writes().map((c) => c.body!.valueInputOption)).toEqual(['RAW'])
  })

  it('keeps working after a failed save', async () => {
    const { google, repo } = setup()
    google.state.fail = { raw: 500 }
    await expect(repo.apply({ type: 'saveAsset', asset: NEW })).rejects.toThrow()
    google.state.fail = {}
    expect((await repo.apply({ type: 'saveAsset', asset: NEW })).assets).toHaveLength(SEED.assets.length + 1)
  })
})

describe('apply and quotes', () => {
  const hynix: StockAsset = { ...samsung, ticker: '000660' }
  const options = (google: ReturnType<typeof fakeGoogle>) => google.writes().map((c) => c.body!.valueInputOption)

  it('writes data first, then formulas in a separate USER_ENTERED request', async () => {
    const { google, repo } = setup()
    const next = await repo.apply({ type: 'saveAsset', asset: hynix })
    expect(options(google)).toEqual(['RAW', 'USER_ENTERED'])
    expect(google.writes()[1]!.body!.data.map((d) => d.range)).toEqual(['quotes!A1'])
    expect(google.rows('quotes').flat().join()).toContain('KRX:000660')
    // 저장은 새 식의 계산을 기다리지 않는다. 새 시세는 settle이 다시 읽어 채운다.
    expect(next.quotes).not.toHaveProperty('asset-samsung')
    expect(next.quotes['asset-aapl']).toBe(250)
    expect(repo.quotesPending!()).toBe(true)
    const settled = await repo.settle!()
    expect(settled!.quotes['asset-samsung']).toBe(190_000)
    expect(settled!.assets[0]).toEqual(hynix)
  })

  it('blanks the quote row of a deleted stock', async () => {
    const { google, repo } = setup()
    const before = google.rows('quotes').length
    await repo.apply({ type: 'delete', target: 'asset', id: 'asset-voo' })
    expect(google.writes()[1]!.body!.data[0]!.values).toHaveLength(before)
    expect(google.rows('quotes')).toHaveLength(before - 1)
  })

  it('leaves current formulas alone', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: { ...samsung, quantity: 1 } })
    expect(options(google)).toEqual(['RAW'])
  })

  it('regenerates a stale quotes tab even with issues', async () => {
    const { google, repo } = setup()
    google.sheet.quotes = [['broken'], ['x', 0], [], [], [], [], [], [], ['y', 1]]
    await repo.apply({ type: 'settings', monthlyExpense: 1 })
    expect(options(google)).toEqual(['RAW', 'USER_ENTERED'])
    expect(google.writes()[1]!.body!.data[0]!.values).toHaveLength(9)
    expect(google.rows('quotes')).toEqual(toRows(SEED).quotes.map((r) => r.filter((c) => c !== '')))
  })

  it('does not regenerate quotes from an assets tab it could not read fully', async () => {
    const { google, repo } = setup()
    google.sheet.assets[0]![0] = '번호'
    await repo.apply({ type: 'settings', monthlyExpense: 1 })
    expect(google.written()).toEqual(['settings'])
  })

  it('reports the save as done when only the formulas fail, and repairs them next time', async () => {
    const { google, repo } = setup()
    google.state.fail = { formula: 500 }
    const next = await repo.apply({ type: 'saveAsset', asset: hynix })
    expect(next.assets[0]).toEqual(hynix)
    expect(next.quotes).not.toHaveProperty('asset-samsung')
    expect(cache.read(SHEET_ID)).toEqual(next)
    expect((await repo.load()).quotes).not.toHaveProperty('asset-samsung')

    google.state.fail = {}
    await repo.apply({ type: 'saveAsset', asset: hynix })
    expect((await repo.load()).quotes['asset-samsung']).toBe(190_000)
  })

  it('does not write formulas when the data write failed', async () => {
    const { google, repo } = setup()
    google.state.fail = { raw: 500 }
    await expect(repo.apply({ type: 'saveAsset', asset: hynix })).rejects.toThrow()
    expect(options(google)).toEqual(['RAW'])
  })
})

describe('settle after new quote formulas', () => {
  const hynix: StockAsset = { ...samsung, ticker: '000660' }
  const reads = (google: ReturnType<typeof fakeGoogle>) => google.calls.filter((c) => c.method === 'GET').length

  it('re-reads the sheet without writing and caches the result', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: hynix })
    const writes = google.writes().length
    const settled = await repo.settle!()
    expect(settled!.quotes['asset-samsung']).toBe(190_000)
    expect(settled!.quoteNames['asset-samsung']).toBe('이름 KRX:000660')
    expect(cache.read(SHEET_ID)).toEqual(settled)
    expect(google.writes()).toHaveLength(writes)
    expect(repo.quotesPending!()).toBe(false)
    const before = reads(google)
    expect(await repo.settle!()).toBeNull()
    expect(reads(google)).toBe(before)
  })

  it('has nothing to wait for after a save that kept the formulas', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: { ...samsung, quantity: 1 } })
    expect(repo.quotesPending!()).toBe(false)
    const before = reads(google)
    expect(await repo.settle!()).toBeNull()
    expect(reads(google)).toBe(before)
  })

  it('reads at most twice for a ticker that cannot be looked up', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: { ...samsung, ticker: '999999' } })
    expect((await repo.settle!())!.quotes).not.toHaveProperty('asset-samsung')
    expect(repo.quotesPending!()).toBe(true)
    expect((await repo.settle!())!.quotes).not.toHaveProperty('asset-samsung')
    expect(repo.quotesPending!()).toBe(false)
    const before = reads(google)
    expect(await repo.settle!()).toBeNull()
    expect(reads(google)).toBe(before)
  })

  it('does not wait when the formula write failed', async () => {
    const { google, repo } = setup()
    google.state.fail = { formula: 500 }
    await repo.apply({ type: 'saveAsset', asset: hynix })
    expect(repo.quotesPending!()).toBe(false)
  })

  it('does not rewrite the cache after logout', async () => {
    const { repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: hynix })
    cache.clear()
    await repo.settle!()
    expect(cache.read(SHEET_ID)).toBeNull()
  })

  it('needs a login without sending anything when the token expired', async () => {
    const { google, tokens, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: hynix })
    tokens.token = null
    const before = google.calls.length
    await expect(repo.settle!()).rejects.toBeInstanceOf(AuthRequiredError)
    expect(google.calls).toHaveLength(before)
  })

  it('waits for the exchange rate of a sheet that has just been created', async () => {
    const { google, repo } = setup()
    const rate = PRICES['CURRENCY:USDKRW']!
    delete PRICES['CURRENCY:USDKRW']
    try {
      expect((await repo.load()).fx).toBeNull()
      expect(repo.quotesPending!()).toBe(true)
    } finally {
      PRICES['CURRENCY:USDKRW'] = rate
    }
    expect((await repo.settle!())!.fx).toBe(rate)
    expect(repo.quotesPending!()).toBe(false)
    expect(google.writes()).toEqual([])
  })
})

describe('a sheet made before the email and region columns', () => {
  function oldSheet() {
    const context = setup()
    context.google.sheet.owners = context.google.sheet.owners.map((r) => r.slice(0, 2))
    context.google.sheet.assets = context.google.sheet.assets.map((r) => r.slice(0, 15))
    return context
  }

  it('loads, and gains the header when its tab is saved', async () => {
    const { google, repo } = oldSheet()
    await repo.apply({ type: 'saveAsset', asset: { ...NEW, region: '서울' } })
    expect(google.written()).toEqual(['assets'])
    expect(google.rows('assets')[0]!.at(-1)).toBe('region')
    expect((await repo.load()).assets.at(-1)).toMatchObject({ id: 'asset-new', region: '서울' })
    expect(findSheetIssues(google.sheet)).toEqual([])
  })

  it('does not overwrite values under the blank header', async () => {
    const { google, repo } = oldSheet()
    google.sheet.assets[2]![15] = '메모'
    const error = await caught(repo.apply({ type: 'saveAsset', asset: NEW }))
    expect(error).toBeInstanceOf(SheetDataError)
    expect(error).toMatchObject({ tab: 'assets', row: 3 })
    expect(google.writes()).toEqual([])
  })
})
