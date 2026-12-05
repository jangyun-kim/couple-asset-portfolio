import { beforeEach, describe, expect, it } from 'vitest'
import { cache } from '../../../src/data/cache'
import { DEMO } from '../../../src/data/demoData'
import { findSheetIssues, TABS, toRows } from '../../../src/data/google/schema'
import { createGoogleApi } from '../../../src/data/google/api'
import { createSheetsRepository } from '../../../src/data/google/sheetsRepository'
import { AuthRequiredError, BusyError, PermissionError, RequestError, SheetAccessError, SheetDataError } from '../../../src/data/repository'
import { RuleError } from '../../../src/domain/mutations'
import type { AmountAsset, Asset, Portfolio, StockAsset } from '../../../src/domain/types'
import { fakeGoogle, fakeTokens, LOCK, PRICES, SHEET_ID, TOKEN, typedFormula, type SheetRequest } from './fakeGoogle'

const SEED: Portfolio = {
  ...DEMO,
  schedules: [{ id: 'schedule-1', date: '2026-12-20', title: '세금', ownerId: 'owner-me', memo: '', todo: ['서류'], refIds: [] }],
  checks: { 'schedule-1:0': true },
}

const NEW: Asset = { id: 'asset-new', ownerId: 'owner-me', category: 'cash', kind: '입출금', name: '새 통장', memo: '', amount: 1000 }
const samsung = SEED.assets[0] as StockAsset

const noWait = async (_ms: number) => {}

function setup(seed: Portfolio = SEED, now: () => number = () => 1_000_000) {
  const google = fakeGoogle(seed)
  const tokens = fakeTokens()
  return { google, tokens, repo: createSheetsRepository(SHEET_ID, tokens, google.fetchFn, noWait, now) }
}

type Google = ReturnType<typeof fakeGoogle>

/** 데이터를 쓴 batchUpdate 요청들 */
const commits = (google: Google) => google.batches().filter((requests) => requests.some((r) => r.updateCells) && requests.at(-1)?.deleteSheet)
const lastCommit = (google: Google) => commits(google).at(-1)!

/** 한 탭에 보낸 updateCells */
function cellsOf(google: Google, tab: string, requests: SheetRequest[] = lastCommit(google)) {
  const sheetId = google.grid(tab)!.sheetId
  return requests.find((r) => r.updateCells?.start.sheetId === sheetId)?.updateCells
}

/** 데이터 탭에 아무것도 쓰지 않았고 잠금도 남지 않았다. */
function untouched(google: Google) {
  expect(google.written()).toEqual([])
  expect(google.lock()).toBeUndefined()
  expect(google.calls.some((c) => c.url.pathname.endsWith('values:batchUpdate'))).toBe(false)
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

  it('writes only the changed tab as text, and releases the lock, in one request', async () => {
    const { google, repo } = setup()
    const asset: Asset = { ...NEW, name: '=IMPORTXML("x")', memo: '+82' }
    const next = await repo.apply({ type: 'saveAsset', asset })
    expect(next.assets.at(-1)).toEqual(asset)
    expect(commits(google)).toHaveLength(1)
    const write = google.writes().find((c) => c.body?.requests === lastCommit(google))!
    expect(write.method).toBe('POST')
    expect(write.url.pathname).toBe(`/v4/spreadsheets/${SHEET_ID}:batchUpdate`)
    expect(google.calls.some((c) => c.url.pathname.endsWith('values:batchUpdate'))).toBe(false)
    expect(google.written()).toEqual(['assets'])
    const lockId = google.batches()[0]![0].addSheet.properties.sheetId
    expect(lastCommit(google).at(-1)).toEqual({ deleteSheet: { sheetId: lockId } })
    const sent = cellsOf(google, 'assets')
    expect(sent.start).toEqual({ sheetId: google.grid('assets')!.sheetId, rowIndex: 0, columnIndex: 0 })
    expect(sent.fields).toBe('userEnteredValue')
    expect(sent.rows.at(-1).values).toContainEqual({ userEnteredValue: { stringValue: '=IMPORTXML("x")' } })
    expect(sent.rows.at(-1).values).toContainEqual({ userEnteredValue: { stringValue: '+82' } })
    expect(sent.rows.at(-1).values).toContainEqual({ userEnteredValue: { numberValue: 1000 } })
    expect(sent.rows.at(-1).values).toContainEqual({})
    expect(google.rows('assets').at(-1)).toContain('=IMPORTXML("x")')
    expect(google.lock()).toBeUndefined()
    expect(cache.read(SHEET_ID)).toEqual(next)
  })

  it('checks the permission before taking the lock', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: NEW })
    const role = google.calls.findIndex((c) => c.url.hostname === 'www.googleapis.com')
    const lock = google.calls.findIndex((c) => c.body?.requests)
    const read = google.calls.findIndex((c) => c.url.pathname.endsWith('values:batchGet'))
    expect(role).toBeLessThan(lock)
    expect(lock).toBeLessThan(read)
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
    expect(google.written()).toEqual(['assets'])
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
    const sent: { values: unknown[] }[] = cellsOf(google, 'assets').rows
    expect(sent).toHaveLength(before)
    expect(sent.at(-1)!.values.every((c) => JSON.stringify(c) === '{}')).toBe(true)
    expect(sent.at(-1)!.values).toHaveLength(sent[0]!.values.length)
    expect(google.rows('assets')).toHaveLength(before - 1)
    expect(findSheetIssues(google.sheet)).toEqual([])
  })

  it('writes several changed tabs in one request', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'delete', target: 'schedule', id: 'schedule-1' })
    expect(commits(google)).toHaveLength(1)
    expect(cellsOf(google, 'schedules')).toBeDefined()
    expect(cellsOf(google, 'checks')).toBeDefined()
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

  it('writes nothing when nothing changes, and still releases the lock', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'delete', target: 'asset', id: 'ghost' })
    untouched(google)
    expect(commits(google)).toEqual([])
  })

  it('does not write when a rule is broken', async () => {
    const { google, repo } = setup()
    await expect(repo.apply({ type: 'delete', target: 'owner', id: 'owner-me' })).rejects.toThrow('사용 중인 명의')
    untouched(google)
  })

  it('refuses to rewrite a tab with content it could not read, naming tab and row', async () => {
    const { google, repo } = setup()
    google.sheet.assets[5]![12] = '2,500만원'
    const error = await caught(repo.apply({ type: 'saveAsset', asset: NEW }))
    expect(error).toBeInstanceOf(SheetDataError)
    expect(error).toMatchObject({ tab: 'assets', row: 6 })
    expect(error.message).toContain('assets')
    expect(error.message).toContain('6행')
    untouched(google)
    expect(cache.read(SHEET_ID)).toBeNull()
  })

  it('refuses everything when any of the tabs to write has an issue', async () => {
    const { google, repo } = setup()
    google.sheet.checks[1]!.push('메모')
    await expect(repo.apply({ type: 'delete', target: 'schedule', id: 'schedule-1' })).rejects.toBeInstanceOf(SheetDataError)
    untouched(google)
  })

  it('refuses to add to a tab with a changed header', async () => {
    const { google, repo } = setup()
    google.sheet.loans[0]![0] = '번호'
    await expect(repo.apply({ type: 'saveLoan', loan: { ...SEED.loans[0]!, id: 'loan-new' } })).rejects.toBeInstanceOf(SheetDataError)
    untouched(google)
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
    untouched(google)
    expect(google.sheet.assets[5]![12]).toBe(cell)
  })

  it('refuses before writing any tab when one of them holds a formula', async () => {
    const { google, repo } = setup()
    google.sheet.checks[1]![1] = typedFormula('=0+1', 1)
    await expect(repo.apply({ type: 'delete', target: 'schedule', id: 'schedule-1' })).rejects.toMatchObject({ tab: 'checks', row: 2 })
    untouched(google)
  })

  it('notices a formula that shows nothing', async () => {
    const { google, repo } = setup()
    google.sheet.loans.push([typedFormula('=IF(FALSE,1,"")', '')])
    const row = google.sheet.loans.length
    await expect(repo.apply({ type: 'delete', target: 'loan', id: 'loan-credit' })).rejects.toMatchObject({ tab: 'loans', row })
    untouched(google)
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
    untouched(google)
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
    untouched(google)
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
  ] as const)('rejects a failed write (%s), leaves the cache alone and tries to release the lock', async (reply, type) => {
    const { google, repo } = setup()
    const before = await repo.load()
    google.state.fail = { commit: reply }
    const error = await caught(repo.apply({ type: 'saveAsset', asset: NEW }))
    expect(error).toBeInstanceOf(type)
    if (reply === 403) expect(error).not.toBeInstanceOf(AuthRequiredError)
    expect(error.message).toMatch(reply === 401 ? /.*/ : /[가-힣]/)
    expect(error.message).not.toContain(TOKEN)
    expect(cache.read(SHEET_ID)).toEqual(before)
    expect(google.written()).toEqual([])
    // 401은 토큰을 버리므로 해제를 보낼 수 없다. 다음 저장이 먼저 지운다.
    if (reply !== 401) expect(google.lock()).toBeUndefined()
  })

  it('removes a lock it could not release before the next save', async () => {
    const { google, tokens, repo } = setup()
    google.state.fail = { commit: 401 }
    await expect(repo.apply({ type: 'saveAsset', asset: NEW })).rejects.toBeInstanceOf(AuthRequiredError)
    expect(google.lock()).toBeDefined()
    google.state.fail = {}
    tokens.token = TOKEN
    await repo.apply({ type: 'saveAsset', asset: NEW })
    expect(google.written()).toEqual(['assets'])
    expect(google.lock()).toBeUndefined()
  })

  it('keeps working after a failed save', async () => {
    const { google, repo } = setup()
    google.state.fail = { commit: 500 }
    await expect(repo.apply({ type: 'saveAsset', asset: NEW })).rejects.toThrow()
    google.state.fail = {}
    expect((await repo.apply({ type: 'saveAsset', asset: NEW })).assets).toHaveLength(SEED.assets.length + 1)
  })
})

describe('apply and quotes', () => {
  const hynix: StockAsset = { ...samsung, ticker: '000660' }

  it('writes data and formulas in the same request', async () => {
    const { google, repo } = setup()
    const next = await repo.apply({ type: 'saveAsset', asset: hynix })
    expect(commits(google)).toHaveLength(1)
    expect(google.written()).toEqual(['assets', 'quotes'])
    expect(google.calls.some((c) => c.url.pathname.endsWith('values:batchUpdate'))).toBe(false)
    const quotes: { values: Record<string, Record<string, unknown>>[] }[] = cellsOf(google, 'quotes').rows
    expect(quotes.flatMap((r) => r.values).some((c) => c.userEnteredValue?.formulaValue === '=IFERROR(GOOGLEFINANCE("KRX:000660","price"),"")')).toBe(true)
    expect(google.rows('quotes').flat().join()).toContain('KRX:000660')
    // 저장은 새 식의 계산을 기다리지 않는다. 새 시세는 settle이 다시 읽어 채운다.
    expect(next.quotes).not.toHaveProperty('asset-samsung')
    expect(next.quotes['asset-aapl']).toBe(250)
    expect(repo.quotesPending!()).toBe(true)
    const settled = await repo.settle!()
    expect(settled!.quotes['asset-samsung']).toBe(190_000)
    expect(settled!.assets[0]).toEqual(hynix)
  })

  it('sends text beginning with = as text and only the quote formulas as formulas', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: { ...hynix, name: '=1+1', memo: '=SUM(A1)' } })
    const formulas = lastCommit(google)
      .flatMap((r) => (r.updateCells ? r.updateCells.rows.flatMap((row: { values: Record<string, Record<string, unknown>>[] }) => row.values) : []))
      .filter((c: Record<string, Record<string, unknown>>) => c.userEnteredValue?.formulaValue !== undefined)
    expect(formulas.length).toBeGreaterThan(0)
    expect(formulas.every((c: Record<string, Record<string, unknown>>) => String(c.userEnteredValue!.formulaValue).startsWith('=IFERROR(GOOGLEFINANCE('))).toBe(true)
    const assets: { values: Record<string, Record<string, unknown>>[] }[] = cellsOf(google, 'assets').rows
    const row = assets.find((r) => r.values[0]?.userEnteredValue?.stringValue === hynix.id)!
    expect(row.values[3]).toEqual({ userEnteredValue: { stringValue: '=1+1' } })
    expect(row.values[5]).toEqual({ userEnteredValue: { stringValue: '=SUM(A1)' } })
    expect((await repo.load()).assets[0]).toMatchObject({ name: '=1+1', memo: '=SUM(A1)' })
  })

  it('blanks the quote row of a deleted stock', async () => {
    const { google, repo } = setup()
    const before = google.rows('quotes').length
    await repo.apply({ type: 'delete', target: 'asset', id: 'asset-voo' })
    expect(cellsOf(google, 'quotes').rows).toHaveLength(before)
    expect(google.rows('quotes')).toHaveLength(before - 1)
  })

  it('leaves current formulas alone', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: { ...samsung, quantity: 1 } })
    expect(google.written()).toEqual(['assets'])
  })

  it('regenerates a stale quotes tab even with issues', async () => {
    const { google, repo } = setup()
    google.sheet.quotes = [['broken'], ['x', 0], [], [], [], [], [], [], ['y', 1]]
    await repo.apply({ type: 'settings', monthlyExpense: 1 })
    expect(google.written()).toEqual(['settings', 'quotes'])
    expect(cellsOf(google, 'quotes').rows).toHaveLength(9)
    expect(google.rows('quotes')).toEqual(toRows(SEED).quotes.map((r) => r.filter((c) => c !== '')))
  })

  it('does not regenerate quotes from an assets tab it could not read fully', async () => {
    const { google, repo } = setup()
    google.sheet.assets[0]![0] = '번호'
    await repo.apply({ type: 'settings', monthlyExpense: 1 })
    expect(google.written()).toEqual(['settings'])
  })

  it('writes neither data nor formulas when the request fails', async () => {
    const { google, repo } = setup()
    google.state.fail = { commit: 500 }
    await expect(repo.apply({ type: 'saveAsset', asset: hynix })).rejects.toThrow()
    expect(google.written()).toEqual([])
    expect(repo.quotesPending!()).toBe(false)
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
    expect(google.rows('assets')[0]![15]).toBe('region')
    expect((await repo.load()).assets.at(-1)).toMatchObject({ id: 'asset-new', region: '서울' })
    expect(findSheetIssues(google.sheet)).toEqual([])
  })

  it('widens a grid that ends at the old last column and keeps the values', async () => {
    const { google, repo } = oldSheet()
    google.grid('assets')!.columnCount = 15
    const before = google.rows('assets').map((r) => r.slice(0, 15))
    await repo.apply({ type: 'saveAsset', asset: { ...NEW, region: '서울' } })
    const assetsId = google.grid('assets')!.sheetId
    expect(lastCommit(google)[0]).toEqual({ appendDimension: { sheetId: assetsId, dimension: 'COLUMNS', length: 2 } })
    expect(google.grid('assets')!.columnCount).toBe(17)
    const after = google.rows('assets')
    expect(after[0]!.slice(0, 16)).toEqual([...(before[0] as string[]), 'region'])
    expect(after[0]![16] ?? '').toBe('')
    before.slice(1).forEach((row, i) => expect(after[i + 1]!.slice(0, row.length)).toEqual(row))
    expect(after.at(-1)![15]).toBe('서울')
  })

  it('does not overwrite values under the blank header', async () => {
    const { google, repo } = oldSheet()
    google.sheet.assets[2]![15] = '메모'
    const error = await caught(repo.apply({ type: 'saveAsset', asset: NEW }))
    expect(error).toBeInstanceOf(SheetDataError)
    expect(error).toMatchObject({ tab: 'assets', row: 3 })
    untouched(google)
  })
})

describe('saving under a sheet lock', () => {
  const other: Asset = { ...NEW, id: 'asset-other', name: '다른 통장' }

  it('lets two people save different assets at once without losing either', async () => {
    const google = fakeGoogle(SEED)
    const yieldWait = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
    const a = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, yieldWait, () => 1_000_000)
    const b = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, yieldWait, () => 1_000_000)
    const results = await Promise.allSettled([a.apply({ type: 'saveAsset', asset: NEW }), b.apply({ type: 'saveAsset', asset: other })])
    const saved = ids(google.rows('assets'))
    results.forEach((result, i) => {
      const id = [NEW.id, other.id][i]
      if (result.status === 'fulfilled') expect(saved).toContain(id)
      else expect(result.reason).toBeInstanceOf(BusyError)
    })
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true)
    expect(google.lock()).toBeUndefined()
  })

  it('both land when the second waits for the first', async () => {
    const google = fakeGoogle(SEED)
    let first!: Promise<unknown>
    let second!: Promise<Portfolio>
    const a = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, noWait, () => 1_000_000)
    const b = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, () => first.then(() => {}), () => 1_000_000)
    // A가 잠근 뒤 읽기 전에 B가 저장을 시작한다.
    google.state.before.read = async () => {
      second = b.apply({ type: 'saveAsset', asset: other })
    }
    first = a.apply({ type: 'saveAsset', asset: NEW })
    await first
    const done = await second
    expect(done.assets.map((x) => x.id)).toEqual(expect.arrayContaining([NEW.id, other.id]))
    expect(ids(google.rows('assets'))).toEqual(expect.arrayContaining([NEW.id, other.id]))
    expect(google.lock()).toBeUndefined()
  })

  it('fails as busy when someone took over the lock after it read, leaving their change', async () => {
    const google = fakeGoogle(SEED)
    const a = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, noWait, () => 0)
    const b = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, noWait, () => 61_000)
    google.state.before.commit = () => b.apply({ type: 'saveAsset', asset: other })
    const error = await caught(a.apply({ type: 'saveAsset', asset: NEW }))
    expect(error).toBeInstanceOf(BusyError)
    expect(error.message).toBe('다른 사람이 저장하는 중이에요. 잠시 후 다시 눌러 주세요.')
    const saved = ids(google.rows('assets'))
    expect(saved).toContain(other.id)
    expect(saved).not.toContain(NEW.id)
    expect(google.lock()).toBeUndefined()
  })

  it.each([
    [59_000, false],
    [61_000, true],
  ])('treats a lock left %sms ago as %s stale', async (age, stale) => {
    const { google, repo } = setup(SEED, () => 1_000_000)
    google.sheet[LOCK] = [[1_000_000 - age]]
    const result = repo.apply({ type: 'saveAsset', asset: NEW })
    if (stale) {
      await result
      expect(ids(google.rows('assets'))).toContain(NEW.id)
      expect(google.lock()).toBeUndefined()
    } else {
      await expect(result).rejects.toBeInstanceOf(BusyError)
      expect(google.written()).toEqual([])
      expect(google.lock()).toEqual([[1_000_000 - age]])
    }
  })

  it('reads only after it holds the lock', async () => {
    const { google, repo } = setup()
    google.state.before.read = async () => expect(google.lock()).toEqual([[1_000_000]])
    await repo.apply({ type: 'saveAsset', asset: NEW })
  })

  it.each([
    ['refused data', (google: Google): void => {
      google.sheet.assets[5]![12] = '2,500만원'
    }, SheetDataError],
    ['a lost connection while reading', (google: Google): void => {
      google.state.fail.read = 'offline'
    }, RequestError],
    ['a lost connection while writing', (google: Google): void => {
      google.state.fail.commit = 'offline'
    }, RequestError],
  ] as const)('leaves no lock behind after %s', async (_, prepare, type) => {
    const { google, repo } = setup()
    prepare(google)
    await expect(repo.apply({ type: 'saveAsset', asset: NEW })).rejects.toBeInstanceOf(type)
    expect(google.written()).toEqual([])
    expect(google.lock()).toBeUndefined()
    expect(google.batches().at(-1)).toEqual([{ deleteSheet: { sheetId: google.batches()[0]![0].addSheet.properties.sheetId } }])
  })

  it('saves past the 1000 rows of a new tab by growing the grid in the same request', async () => {
    const many: Asset[] = Array.from({ length: 999 }, (_, i) => ({ ...NEW, id: `asset-${i}`, name: `통장 ${i}` }))
    const { google, repo } = setup({ ...SEED, assets: many })
    expect(google.rows('assets')).toHaveLength(1000)
    expect(google.grid('assets')!.rowCount).toBe(1000)
    await repo.apply({ type: 'saveAsset', asset: NEW })
    const assetsId = google.grid('assets')!.sheetId
    expect(lastCommit(google)[0]).toEqual({ appendDimension: { sheetId: assetsId, dimension: 'ROWS', length: 1 } })
    expect(google.rows('assets')).toHaveLength(1001)
    expect(ids(google.rows('assets')).at(-1)).toBe(NEW.id)
  })

  it('refuses a grid it cannot write and fails without writing anything', async () => {
    const { google, repo } = setup()
    // 다른 사람이 그사이 시트에서 행을 지워 격자가 줄었다.
    google.state.before.commit = async () => {
      google.grid('assets')!.rowCount = 2
    }
    await expect(repo.apply({ type: 'saveAsset', asset: NEW })).rejects.toBeInstanceOf(RequestError)
    expect(google.written()).toEqual([])
    expect(google.lock()).toBeUndefined()
  })
})

describe('a sheet with a chart moved to its own tab', () => {
  it('saves normally', async () => {
    const { google, repo } = setup()
    google.addObjectSheet('차트')
    await repo.apply({ type: 'saveAsset', asset: NEW })
    expect(google.written()).toEqual(['assets'])
    expect(google.lock()).toBeUndefined()
    expect(google.sheet['차트' as 'assets']).toEqual([])
  })

  it.each([
    [61_000, true],
    [59_000, false],
  ])('handles a lock left %sms ago', async (age, stale) => {
    const { google, repo } = setup()
    google.addObjectSheet('차트')
    google.sheet[LOCK] = [[1_000_000 - age]]
    const result = repo.apply({ type: 'saveAsset', asset: NEW })
    if (stale) {
      await result
      expect(ids(google.rows('assets'))).toContain(NEW.id)
      expect(google.lock()).toBeUndefined()
    } else {
      await expect(result).rejects.toBeInstanceOf(BusyError)
      expect(google.written()).toEqual([])
    }
  })

  it('still refuses to write a tab whose grid size is unknown', async () => {
    const { google, repo } = setup()
    google.grid('assets')!.object = true
    await expect(repo.apply({ type: 'saveAsset', asset: NEW })).rejects.toBeInstanceOf(SheetDataError)
    untouched(google)
  })

  it('still refuses a response with a broken grid size', async () => {
    const body = { sheets: [{ properties: { sheetId: 1, title: 'assets', gridProperties: { rowCount: 'x', columnCount: 26 } } }] }
    const api = createGoogleApi(SHEET_ID, fakeTokens(), (async () => new Response(JSON.stringify(body))) as typeof fetch)
    await expect(api.sheets()).rejects.toBeInstanceOf(RequestError)
  })
})

describe('owner of the sheet', () => {
  it('asks Drive whether the file is owned by the account', async () => {
    const { google, repo } = setup()
    await expect(repo.isOwner!()).resolves.toBe(true)
    expect(google.calls).toHaveLength(1)
    expect(google.calls[0]!.url.pathname).toBe(`/drive/v3/files/${SHEET_ID}`)
    expect(google.calls[0]!.url.searchParams.get('fields')).toBe('ownedByMe')
    google.state.ownedByMe = false
    await expect(repo.isOwner!()).resolves.toBe(false)
  })

  it.each([401, 403, 404, 500, 'offline', 'garbage', undefined] as const)('is not assumed when the answer is %s', async (reply) => {
    const { google, repo } = setup()
    if (reply === undefined) google.state.ownedByMe = undefined
    else google.state.fail.owned = reply
    await expect(repo.isOwner!()).resolves.toBe(false)
  })
})

describe('email of the account', () => {
  it('asks Drive who is signed in', async () => {
    const { google, repo } = setup()
    google.state.email = 'a@example.com'
    await expect(repo.me!()).resolves.toBe('a@example.com')
    expect(google.calls).toHaveLength(1)
    expect(google.calls[0]!.url.pathname).toBe('/drive/v3/about')
    expect(google.calls[0]!.url.searchParams.get('fields')).toBe('user(emailAddress)')
  })

  it.each([401, 403, 500, 'offline', 'garbage', undefined] as const)('is unknown when the answer is %s', async (reply) => {
    const { google, repo } = setup()
    google.state.email = reply === undefined ? undefined : 'a@example.com'
    google.state.fail.about = reply
    await expect(repo.me!()).resolves.toBeNull()
  })

  it('claims and releases an owner in the sheet, twice without harm', async () => {
    const { google, repo } = setup()
    const claim = { type: 'claimOwner', ownerId: 'owner-me', name: '하나', email: 'a@example.com' } as const
    await repo.apply(claim)
    await repo.apply(claim)
    expect(google.rows('owners')[1]).toEqual(['owner-me', '하나', 'a@example.com'])
    expect(google.written()).toEqual(['owners'])
    await repo.apply({ type: 'releaseOwner', ownerId: 'owner-me' })
    const released = await repo.apply({ type: 'releaseOwner', ownerId: 'owner-me' })
    expect(google.rows('owners')[1]).toEqual(['owner-me', '하나'])
    expect(released.assets).toEqual(SEED.assets)
    expect(google.written()).toEqual(['owners', 'owners'])
  })
})

describe('saving an item the other person deleted', () => {
  it('writes nothing and releases the lock', async () => {
    const { google, repo } = setup()
    const error = await caught(repo.apply({ type: 'saveAsset', asset: NEW, existing: true }))
    expect(error).toBeInstanceOf(RuleError)
    expect(error.message).toBe('다른 곳에서 삭제한 항목이에요. 창을 닫고 확인해 주세요.')
    untouched(google)
  })
})

describe('recording the monthly net worth', () => {
  /** 2026-12-05 12:00 (서울) */
  const AT = Date.parse('2026-12-05T03:00:00Z')
  const row = ['2026-12', 252_000_000]

  async function loaded(seed: Portfolio = SEED) {
    const context = setup(seed, () => AT)
    await context.repo.load()
    return context
  }

  it('does nothing before anything was read', async () => {
    const { google, repo } = setup(SEED, () => AT)
    expect(await repo.record!()).toBeNull()
    expect(google.calls).toEqual([])
  })

  it('adds this month as text, writing only snapshots and releasing the lock in the same request', async () => {
    const { google, repo } = await loaded()
    const next = await repo.record!()
    expect(next?.snapshots.at(-1)).toEqual({ month: '2026-12', net: 252_000_000 })
    expect(google.written()).toEqual(['snapshots'])
    expect(google.rows('snapshots').at(-1)).toEqual(row)
    expect(google.rows('snapshots')).toHaveLength(SEED.snapshots.length + 2)
    const lockId = google.batches()[0]![0].addSheet.properties.sheetId
    expect(commits(google)).toHaveLength(1)
    expect(lastCommit(google).at(-1)).toEqual({ deleteSheet: { sheetId: lockId } })
    expect(cellsOf(google, 'snapshots').rows.at(-1).values).toEqual([
      { userEnteredValue: { stringValue: '2026-12' } },
      { userEnteredValue: { numberValue: 252_000_000 } },
    ])
    expect(google.lock()).toBeUndefined()
    expect(cache.read(SHEET_ID)).toEqual(next)
  })

  it('sends nothing the second time in the same month', async () => {
    const { google, repo } = await loaded()
    await repo.record!()
    const sent = google.calls.length
    expect(await repo.record!()).toBeNull()
    expect(google.calls).toHaveLength(sent)
    await repo.load()
    const afterLoad = google.calls.length
    expect(await repo.record!()).toBeNull()
    expect(google.calls).toHaveLength(afterLoad)
    expect(ids(google.rows('snapshots')).filter((month) => month === '2026-12')).toHaveLength(1)
  })

  it('overwrites the row of this month with the value after a save', async () => {
    const { google, repo } = await loaded()
    await repo.record!()
    await repo.apply({ type: 'saveAsset', asset: NEW })
    const next = await repo.record!()
    expect(next?.assets.at(-1)).toEqual(NEW)
    expect(google.rows('snapshots').filter((r) => r[0] === '2026-12')).toEqual([['2026-12', 252_001_000]])
  })

  it('does not write what someone else already recorded', async () => {
    const { google, repo } = await loaded()
    google.sheet.snapshots.push([...row])
    expect(await repo.record!()).toBeNull()
    expect(google.written()).toEqual([])
    expect(google.lock()).toBeUndefined()
    const sent = google.calls.length
    expect(await repo.record!()).toBeNull()
    expect(google.calls).toHaveLength(sent)
  })

  it('records the data it reads under the lock, not the data it read earlier', async () => {
    const { google, repo } = await loaded()
    google.sheet.assets.find((r) => r[0] === 'asset-gold')![12] = 4_000_000
    await repo.record!()
    expect(google.rows('snapshots').at(-1)).toEqual(['2026-12', 253_000_000])
  })

  it('sends nothing while a stock cannot be valued', async () => {
    const { google, repo } = await loaded({ ...SEED, assets: [{ ...samsung, ticker: '999999' }] })
    const sent = google.calls.length
    expect(await repo.record!()).toBeNull()
    expect(google.calls).toHaveLength(sent)
  })

  it('does not write when a stock stopped being valued since it read', async () => {
    const { google, repo } = await loaded()
    google.sheet.assets.find((r) => r[0] === 'asset-samsung')![8] = '000660'
    expect(await repo.record!()).toBeNull()
    expect(google.written()).toEqual([])
    expect(google.lock()).toBeUndefined()
  })

  it.each([
    ['an unreadable asset', (google: Google): void => void (google.sheet.assets[5]![12] = '2,500만원')],
    ['an unreadable loan', (google: Google): void => void (google.sheet.loans[1]![5] = '많음')],
    ['an unreadable snapshot', (google: Google): void => void google.sheet.snapshots.push(['bad', 'row'])],
    ['a changed snapshots header', (google: Google): void => void (google.sheet.snapshots[0]![0] = '월')],
    ['a repeated month', (google: Google): void => void google.sheet.snapshots.push(['2026-11', 1])],
    ['a hand typed formula in snapshots', (google: Google): void => void (google.sheet.snapshots[1]![1] = typedFormula('=1+1', 2))],
  ])('does not write a sheet with %s', async (_, spoil) => {
    const { google, repo } = await loaded()
    spoil(google)
    const before = structuredClone(google.sheet.snapshots)
    expect(await repo.record!()).toBeNull()
    expect(google.written()).toEqual([])
    expect(google.lock()).toBeUndefined()
    expect(google.sheet.snapshots).toEqual(before)
  })

  it('skips without waiting while someone else holds the lock', async () => {
    const google = fakeGoogle(SEED)
    const waits: number[] = []
    const repo = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, async (ms) => void waits.push(ms), () => AT)
    await repo.load()
    google.sheet[LOCK] = [[AT - 1000]]
    expect(await repo.record!()).toBeNull()
    expect(waits).toEqual([])
    expect(google.written()).toEqual([])
    expect(google.lock()).toEqual([[AT - 1000]])
  })

  it('does not write for a viewer', async () => {
    const { google, repo } = await loaded()
    google.state.canEdit = false
    expect(await repo.record!()).toBeNull()
    expect(google.writes()).toEqual([])
  })

  it.each([
    ['reading', (google: Google): void => void (google.state.fail.read = 'offline')],
    ['writing', (google: Google): void => void (google.state.fail.commit = 'offline')],
    ['locking', (google: Google): void => void (google.state.fail.lock = 500)],
  ])('stays silent and leaves no lock when %s fails', async (_, spoil) => {
    const { google, repo } = await loaded()
    spoil(google)
    await expect(repo.record!()).resolves.toBeNull()
    expect(google.written()).toEqual([])
    expect(google.lock()).toBeUndefined()
  })

  it('stays silent without a login and sends nothing', async () => {
    const { google, tokens, repo } = await loaded()
    tokens.token = null
    const sent = google.calls.length
    await expect(repo.record!()).resolves.toBeNull()
    expect(google.calls).toHaveLength(sent)
  })

  it('leaves a lock it could not release for the next save to remove', async () => {
    const { google, repo } = await loaded()
    google.state.fail = { commit: 'offline', release: 'offline' }
    await repo.record!()
    expect(google.lock()).toBeDefined()
    google.state.fail = {}
    await repo.apply({ type: 'saveAsset', asset: NEW })
    expect(ids(google.rows('assets'))).toContain(NEW.id)
    expect(google.lock()).toBeUndefined()
  })

  it('does not overwrite someone who took over the lock', async () => {
    const google = fakeGoogle(SEED)
    const a = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, noWait, () => AT)
    const b = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, noWait, () => AT + 61_000)
    await a.load()
    google.state.before.commit = () => b.apply({ type: 'saveAsset', asset: NEW })
    expect(await a.record!()).toBeNull()
    expect(google.written()).toEqual(['assets'])
    expect(google.lock()).toBeUndefined()
  })

  it('does not touch the sheet after the cache was cleared (logout, another sheet)', async () => {
    const { google, repo } = await loaded()
    cache.clear()
    const sent = google.calls.length
    expect(await repo.record!()).toBeNull()
    expect(google.calls).toHaveLength(sent)
  })

  it('does not write when logout happens while it is recording', async () => {
    const { google, repo } = await loaded()
    google.state.before.read = async () => cache.clear()
    expect(await repo.record!()).toBeNull()
    expect(google.written()).toEqual([])
    expect(google.lock()).toBeUndefined()
    expect(cache.read(SHEET_ID)).toBeNull()
  })
})

describe('recording next to a quote lookup', () => {
  const AT = Date.parse('2026-12-05T03:00:00Z')
  const recorded: Portfolio = { ...SEED, snapshots: [{ month: '2026-12', net: 252_000_000 }] }
  const found = { price: 75_000, name: '이름 KRX:005930' }

  it.each([
    ['nothing to record', recorded],
    ['a month to record', SEED],
  ])('lets a lookup behind a load wait for the quote with %s', async (_, seed) => {
    const { google, repo } = setup(seed, () => AT)
    google.state.loading = 1
    const loading = repo.load()
    // 앱은 불러오기가 끝나자마자 record를 부른다.
    const recording = loading.then(() => repo.record!())
    const looking = repo.lookupQuote!('KOSPI', '005930')
    expect(await looking).toEqual(found)
    await recording
    expect(google.rows('snapshots').at(-1)).toEqual(['2026-12', 252_000_000])
    expect(google.lock()).toBeUndefined()
  })

  it('lets a lookup behind a settle wait for the quote', async () => {
    const { google, repo } = setup(SEED, () => AT)
    await repo.apply({ type: 'saveAsset', asset: { ...samsung, id: 'asset-hynix', ticker: '999999', manualPrice: 1000 } })
    expect(repo.quotesPending!()).toBe(true)
    google.state.loading = 1
    const settling = repo.settle!()
    const recording = settling.then(() => repo.record!())
    const looking = repo.lookupQuote!('KOSPI', '005930')
    expect(await looking).toEqual(found)
    expect(await recording).not.toBeNull()
  })

  it('does not wait for a lookup that is still waiting for its quote', async () => {
    const google = fakeGoogle(SEED)
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let paused!: () => void
    const waitingForQuote = new Promise<void>((resolve) => (paused = resolve))
    const repo = createSheetsRepository(SHEET_ID, fakeTokens(), google.fetchFn, () => (paused(), gate), () => AT)
    await repo.load()
    google.state.loading = 1
    const looking = repo.lookupQuote!('KOSPI', '005930')
    await waitingForQuote
    expect(await repo.record!()).not.toBeNull()
    release()
    expect(await looking).toEqual(found)
  })

  it('does not break a save made while it records', async () => {
    const { google, repo } = setup(SEED, () => AT)
    await repo.load()
    const recording = repo.record!()
    const saving = repo.apply({ type: 'saveAsset', asset: NEW })
    expect(await recording).not.toBeNull()
    const saved = await saving
    expect(saved.snapshots.at(-1)).toEqual({ month: '2026-12', net: 252_000_000 })
    expect(ids(google.rows('assets'))).toContain(NEW.id)
    expect(google.written()).toEqual(['snapshots', 'assets'])
    expect(google.lock()).toBeUndefined()
  })

  it('records after a save that was already running, not alongside it', async () => {
    const { google, repo } = setup(SEED, () => AT)
    await repo.load()
    const saving = repo.apply({ type: 'saveAsset', asset: NEW })
    const recording = repo.record!()
    await saving
    expect((await recording)?.snapshots.at(-1)).toEqual({ month: '2026-12', net: 252_001_000 })
    expect(google.written()).toEqual(['assets', 'snapshots'])
    expect(google.lock()).toBeUndefined()
  })
})

describe('the apartment link column', () => {
  const trade = { sgg: '11110', dong: '예시동', apt: '예시단지', area: 84 }
  const flat: Asset = { id: 'asset-flat', ownerId: NEW.ownerId, category: 'realestate', name: '예시 집', kind: '아파트', memo: '', amount: 1, trade }

  it('gains its header with the first link and loses it with the last', async () => {
    const { google, repo } = setup()
    await repo.apply({ type: 'saveAsset', asset: flat })
    expect(google.rows('assets')[0]![16]).toBe('trade')
    const { trade: _, ...plain } = flat as AmountAsset
    await repo.apply({ type: 'saveAsset', asset: plain as Asset })
    expect(google.rows('assets').every((r) => (r[16] ?? '') === '')).toBe(true)
    expect(findSheetIssues(google.sheet)).toEqual([])
  })
})
