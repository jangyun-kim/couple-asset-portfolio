import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import source from '../../apps-script/snapshot.js?raw'
import { cache } from '../../src/data/cache'
import { DEMO } from '../../src/data/demoData'
import { createGoogleApi } from '../../src/data/google/api'
import { fromRows, TABS, toRows, type Tab } from '../../src/data/google/schema'
import { createSheetsRepository } from '../../src/data/google/sheetsRepository'
import type { Portfolio, StockAsset } from '../../src/domain/types'
import { summarize } from '../../src/domain/valuation'
import { fakeGoogle, fakeTokens, PRICES, SHEET_ID, typedFormula } from '../data/google/fakeGoogle'

type Rows = unknown[][]

interface Input {
  assets?: Rows
  loans?: Rows
  quotes?: Rows
  quoteFormulas?: Rows
}

interface Script {
  computeNet(rows: Input): number | null
  recordSnapshot(): void
  install(): void
}

/** Apps Script처럼 전역 서비스만 주고 파일을 그대로 실행한다. */
function load(globals: Record<string, unknown> = {}): Script {
  const module = { exports: {} as Script }
  new Function('module', ...Object.keys(globals), source)(module, ...Object.values(globals))
  return module.exports
}

const { computeNet } = load()

const samsung = DEMO.assets[0] as StockAsset
const FX = 1400

/** toRows의 quotes 탭(식)과 그 식이 계산된 값 */
function sheetOf(p: Portfolio = DEMO, prices: Record<string, number> = { ...p.quotes, $fx: FX }) {
  const rows = toRows(p)
  const quotes = rows.quotes.map((row, i) => (i === 0 ? row : [row[0], prices[String(row[0])] ?? '', '']))
  return { ...rows, quotes: quotes as Rows, quoteFormulas: rows.quotes as Rows }
}

const withAsset = (id: string, change: Partial<StockAsset>): Portfolio => ({
  ...DEMO,
  assets: DEMO.assets.map((a) => (a.id === id ? ({ ...a, ...change } as StockAsset) : a)),
})

const without = (key: string) => {
  const prices: Record<string, number> = { ...DEMO.quotes, $fx: FX }
  delete prices[key]
  return prices
}

describe('computeNet', () => {
  it('values the demo sheet', () => {
    expect(computeNet(sheetOf())).toBe(252_000_000)
  })

  it('gives nothing when a stock has neither a quote nor a manual price', () => {
    expect(computeNet(sheetOf(DEMO, without(samsung.id)))).toBeNull()
  })

  it('falls back to the manual price', () => {
    const p = withAsset(samsung.id, { manualPrice: 70_000 })
    expect(computeNet(sheetOf(p, without(samsung.id)))).toBe(251_000_000)
    expect(computeNet(sheetOf(p))).toBe(252_000_000)
  })

  it('needs the exchange rate for an overseas stock even with a manual price', () => {
    const p = withAsset('asset-aapl', { manualPrice: 250 })
    expect(computeNet(sheetOf(p, without('$fx')))).toBeNull()
  })

  it('ignores a quote whose formula does not look up the current ticker', () => {
    const sheet = sheetOf()
    const stale = sheetOf(withAsset(samsung.id, { ticker: '000660' }))
    expect(computeNet({ ...sheet, assets: stale.assets })).toBeNull()
  })

  it('ignores prices when the formulas are unknown or typed over', () => {
    const sheet = sheetOf()
    expect(computeNet({ ...sheet, quoteFormulas: undefined })).toBeNull()
    expect(computeNet({ ...sheet, quoteFormulas: sheet.quotes })).toBeNull()
  })

  it('reads ids from the values, since getFormulas leaves plain cells empty', () => {
    const sheet = sheetOf()
    const onlyFormulas = sheet.quoteFormulas.map((row) => row.map((cell) => (String(cell).startsWith('=') ? cell : '')))
    expect(computeNet({ ...sheet, quoteFormulas: onlyFormulas })).toBe(252_000_000)
  })

  it('accepts a formula that differs only in case and spacing', () => {
    const sheet = sheetOf()
    const loose = sheet.quoteFormulas.map((row, i) => (i < 2 ? row : [row[0], String(row[1]).toLowerCase().replaceAll(',', ', '), row[2]]))
    expect(computeNet({ ...sheet, quoteFormulas: loose })).toBe(252_000_000)
  })

  it('does not record when the assets or loans header is not the expected one', () => {
    for (const tab of ['assets', 'loans'] as const) {
      const sheet = sheetOf()
      const rows = sheet[tab].map((row, i) => (i === 0 ? ['other', ...row.slice(1)] : row))
      expect(computeNet({ ...sheet, [tab]: rows })).toBeNull()
    }
  })

  it('counts an empty sheet as zero', () => {
    expect(computeNet(sheetOf({ ...DEMO, assets: [], loans: [] }))).toBe(0)
  })
})

/** 앱이 시트를 불러와 보여주는 순자산. 합계에서 빠지는 종목이 있으면 null. */
async function appAndScript(edit: (sheet: ReturnType<typeof fakeGoogle>['sheet']) => void, seed: Portfolio = DEMO) {
  const google = fakeGoogle(seed)
  edit(google.sheet)
  const tokens = fakeTokens()
  const data = await createSheetsRepository(SHEET_ID, tokens, google.fetchFn).load()
  const { net, unpriced } = summarize(data, 'all')
  const api = createGoogleApi(SHEET_ID, tokens, google.fetchFn)
  const values = await api.readValues()
  const formulas = await api.readFormulas(['quotes'])
  return {
    app: unpriced.length > 0 ? null : net,
    script: computeNet({ assets: values.assets, loans: values.loans, quotes: values.quotes, quoteFormulas: formulas.quotes }),
  }
}

type Sheet = ReturnType<typeof fakeGoogle>['sheet']

const column = (sheet: Sheet, tab: Tab, name: string) => sheet[tab][0]!.indexOf(name)
const rowOf = (sheet: Sheet, tab: Tab, id: string) => sheet[tab].find((row) => row[0] === id)!
const set = (sheet: Sheet, tab: Tab, id: string, name: string, value: unknown) => (rowOf(sheet, tab, id)[column(sheet, tab, name)] = value)
const copy = (sheet: Sheet, tab: Tab, id: string, changes: Record<string, unknown>) => {
  const row = [...rowOf(sheet, tab, id)]
  for (const [name, value] of Object.entries(changes)) row[column(sheet, tab, name)] = value
  sheet[tab].push(row)
}

const CASES: [string, (sheet: Sheet) => void][] = [
  ['the untouched sheet', () => {}],
  ['numbers typed as text with commas', (s) => set(s, 'assets', 'asset-deposit', 'amount', '1,000,000')],
  ['an unreadable amount', (s) => set(s, 'assets', 'asset-deposit', 'amount', '약 100')],
  ['a negative amount', (s) => set(s, 'assets', 'asset-deposit', 'amount', -5)],
  ['a stock without an average price', (s) => set(s, 'assets', 'asset-samsung', 'avgPrice', '')],
  ['an unknown category', (s) => set(s, 'assets', 'asset-gold', 'category', 'gold')],
  ['a missing owner', (s) => set(s, 'assets', 'asset-gold', 'ownerId', ' ')],
  ['a repeated asset id', (s) => copy(s, 'assets', 'asset-deposit', { amount: 9 })],
  ['a repeated id after an unreadable row', (s) => (copy(s, 'assets', 'asset-deposit', { amount: 9 }), set(s, 'assets', 'asset-deposit', 'amount', ''))],
  ['blank rows', (s) => s.assets.splice(2, 0, [], ['', '', ''])],
  ['a domestic code turned into a number', (s) => set(s, 'assets', 'asset-samsung', 'ticker', 5930)],
  ['a lowercase ticker', (s) => set(s, 'assets', 'asset-aapl', 'ticker', ' aapl ')],
  ['an unsafe ticker', (s) => set(s, 'assets', 'asset-samsung', 'ticker', '00"593')],
  ['an unsafe ticker with a manual price', (s) => (set(s, 'assets', 'asset-samsung', 'ticker', 'x'), set(s, 'assets', 'asset-samsung', 'manualPrice', 1000))],
  ['a changed ticker with the old formula', (s) => set(s, 'assets', 'asset-samsung', 'ticker', '000660')],
  ['a changed market with the old formula', (s) => set(s, 'assets', 'asset-samsung', 'market', 'KOSDAQ')],
  ['a ticker that cannot be looked up', (s) => (set(s, 'assets', 'asset-samsung', 'ticker', '999999'), (rowOf(s, 'quotes', 'asset-samsung')[1] = '=IFERROR(GOOGLEFINANCE("KRX:999999","price"),"")'))],
  ['a price typed into the quotes tab', (s) => (rowOf(s, 'quotes', 'asset-samsung')[1] = 1)],
  ['a formula typed by hand', (s) => (rowOf(s, 'quotes', 'asset-samsung')[1] = typedFormula('=1+1', 2))],
  ['an exchange rate typed by hand', (s) => (rowOf(s, 'quotes', '$fx')[1] = 1000)],
  ['no exchange rate', (s) => (rowOf(s, 'quotes', '$fx')[1] = '#N/A')],
  ['a repeated quote row', (s) => s.quotes.push(['asset-samsung', 1, ''])],
  ['a changed quotes header', (s) => (s.quotes[0] = ['id', 'price', 'name'])],
  ['an unreadable loan', (s) => set(s, 'loans', 'loan-credit', 'rate', '')],
  ['a repeated loan id', (s) => copy(s, 'loans', 'loan-credit', { balance: 1 })],
  ['a value beyond the columns', (s) => rowOf(s, 'loans', 'loan-credit').push('메모')],
]

describe('parity with the app', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => cache.clear())

  it.each(CASES)('agrees on %s', async (_, edit) => {
    const { app, script } = await appAndScript(edit)
    expect(script).toBe(app)
  })

  it('agrees on every market and on ids that get no formula', async () => {
    const kosdaq: StockAsset = { ...samsung, id: 'asset-kosdaq', market: 'KOSDAQ', ticker: '035720' }
    const digits: StockAsset = { ...samsung, id: '12345', manualPrice: 1 }
    PRICES['KOSDAQ:035720'] = 10
    try {
      const seed = { ...DEMO, assets: [...DEMO.assets, kosdaq, digits] }
      const { app, script } = await appAndScript(() => {}, seed)
      expect(app).toBe(252_000_000 + 200 * 10 + 200)
      expect(script).toBe(app)
    } finally {
      delete PRICES['KOSDAQ:035720']
    }
  })
})

const TIME_ZONE = 'Asia/Seoul'

/** 시트의 칸. 일반 텍스트가 아닌 칸에 쓴 YYYY-MM은 Sheets처럼 날짜가 된다. */
function fakeSheet(rows: Rows, formulas: Rows = [], maxRows = 1000) {
  const cells = structuredClone(rows)
  const textCells = new Set<string>()
  const writes: string[] = []
  const width = () => Math.max(1, ...cells.map((r) => r.length))
  const rectangle = (from: Rows, cell: (r: number, c: number) => unknown) =>
    (from.length > 0 ? from : [[]]).map((_, r) => Array.from({ length: width() }, (__, c) => cell(r, c)))
  return {
    cells,
    writes,
    textCells,
    getDataRange: () => ({
      getValues: () => rectangle(cells, (r, c) => cells[r]?.[c] ?? ''),
      getFormulas: () =>
        rectangle(cells, (r, c) => {
          const formula = formulas[r]?.[c]
          return typeof formula === 'string' && formula.startsWith('=') ? formula : ''
        }),
    }),
    getMaxRows: () => maxRows,
    insertRowsAfter(_: number, count: number) {
      maxRows += count
    },
    getRange(row: number, col: number) {
      if (row > maxRows) throw new Error('out of bounds')
      const key = `${row}:${col}`
      const range = {
        setNumberFormat(format: string) {
          writes.push(`format ${key} ${format}`)
          if (format === '@') textCells.add(key)
          return range
        },
        setValue(value: unknown) {
          writes.push(`value ${key}`)
          while (cells.length < row) cells.push([])
          const converted =
            typeof value === 'string' && /^\d{4}-\d{2}$/.test(value) && !textCells.has(key)
              ? new Date(`${value}-01T00:00:00+09:00`)
              : value
          cells[row - 1]![col - 1] = converted
          return range
        },
      }
      return range
    },
  }
}

type FakeSheet = ReturnType<typeof fakeSheet>

function fakeBook(p: Portfolio = DEMO, edit: Partial<Record<Tab, FakeSheet | null>> = {}, prices?: Record<string, number>) {
  const data = sheetOf(p, prices)
  const sheets = Object.fromEntries(
    TABS.map((tab) => [tab, tab in edit ? edit[tab] : fakeSheet(data[tab] as Rows, tab === 'quotes' ? data.quoteFormulas : [])]),
  ) as Record<Tab, FakeSheet>
  const triggers: { handler: string; days?: number; hour?: number; zone?: string }[] = []
  const logs: string[] = []
  const script = load({
    console: { log: (message: string) => logs.push(message) },
    SpreadsheetApp: {
      getActive: () => ({ getSheetByName: (name: Tab) => sheets[name] ?? null, getSpreadsheetTimeZone: () => TIME_ZONE }),
    },
    Utilities: {
      formatDate(date: Date, zone: string, format: string) {
        expect(format).toBe('yyyy-MM')
        return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit' }).format(date).slice(0, 7)
      },
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((t) => ({ getHandlerFunction: () => t.handler })),
      newTrigger(handler: string) {
        const trigger: (typeof triggers)[number] = { handler }
        const builder = {
          timeBased: () => builder,
          everyDays: (days: number) => ((trigger.days = days), builder),
          atHour: (hour: number) => ((trigger.hour = hour), builder),
          inTimezone: (zone: string) => ((trigger.zone = zone), builder),
          create: () => void triggers.push(trigger),
        }
        return builder
      },
    },
  })
  const written = () => TABS.filter((tab) => (sheets[tab]?.writes.length ?? 0) > 0)
  return { ...script, sheets, triggers, logs, written }
}

describe('recordSnapshot', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T13:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  const months = (sheet: FakeSheet) => sheet.cells.slice(1).map((row) => row[0])

  it('appends this month as plain text and writes only the snapshots tab', () => {
    const book = fakeBook()
    book.recordSnapshot()
    const { cells } = book.sheets.snapshots
    expect(cells.at(-1)).toEqual(['2026-12', 252_000_000])
    expect(cells).toHaveLength(DEMO.snapshots.length + 2)
    expect(book.written()).toEqual(['snapshots'])
  })

  it('keeps one row when the same month is recorded again', () => {
    const book = fakeBook()
    book.recordSnapshot()
    book.sheets.assets.cells.find((row) => row[0] === 'asset-emergency')![12] = 3_000_000
    book.recordSnapshot()
    const { cells } = book.sheets.snapshots
    expect(months(book.sheets.snapshots).filter((m) => m === '2026-12')).toHaveLength(1)
    expect(cells.at(-1)).toEqual(['2026-12', 253_000_000])
    expect(fromRows({ snapshots: cells }, '').snapshots.at(-1)).toEqual({ month: '2026-12', net: 253_000_000 })
  })

  it('takes the month from the time zone of the sheet', () => {
    vi.setSystemTime(new Date('2026-12-31T16:00:00Z'))
    const book = fakeBook()
    book.recordSnapshot()
    expect(book.sheets.snapshots.cells.at(-1)![0]).toBe('2027-01')
  })

  it('rewrites a month that Sheets turned into a date', () => {
    const rows = [['month', 'net'], [new Date('2026-12-01T00:00:00+09:00'), 1]]
    const book = fakeBook(DEMO, { snapshots: fakeSheet(rows) })
    book.recordSnapshot()
    expect(book.sheets.snapshots.cells).toEqual([['month', 'net'], ['2026-12', 252_000_000]])
  })

  it('writes the header into an empty tab', () => {
    const book = fakeBook(DEMO, { snapshots: fakeSheet([]) })
    book.recordSnapshot()
    expect(book.sheets.snapshots.cells).toEqual([['month', 'net'], ['2026-12', 252_000_000]])
  })

  it('adds a row when the tab is full', () => {
    const book = fakeBook(DEMO, { snapshots: fakeSheet([['month', 'net'], ['2026-11', 1]], [], 2) })
    book.recordSnapshot()
    expect(book.sheets.snapshots.cells.at(-1)).toEqual(['2026-12', 252_000_000])
  })

  it('records nothing that day when a price is missing', () => {
    const book = fakeBook(DEMO, {}, without(samsung.id))
    book.recordSnapshot()
    expect(book.written()).toEqual([])
    expect(book.logs.join()).toContain('기록하지 않았')
  })

  it('writes nothing into a tab with another header or into a sheet without the app tabs', () => {
    const other = fakeBook(DEMO, { snapshots: fakeSheet([['날짜', '금액']]) })
    other.recordSnapshot()
    expect(other.written()).toEqual([])
    for (const tab of ['assets', 'loans', 'quotes', 'snapshots'] as const) {
      const missing = fakeBook(DEMO, { [tab]: null })
      missing.recordSnapshot()
      expect(missing.written()).toEqual([])
    }
  })
})

describe('install', () => {
  it('creates one daily trigger no matter how often it runs', () => {
    const book = fakeBook()
    book.triggers.push({ handler: 'somethingElse' })
    book.install()
    book.install()
    expect(book.triggers.filter((t) => t.handler === 'recordSnapshot')).toEqual([
      { handler: 'recordSnapshot', days: 1, hour: 22, zone: TIME_ZONE },
    ])
  })
})

describe('the script file', () => {
  it('is a plain script limited to the sheet it is attached to', () => {
    expect(source).toContain('@OnlyCurrentDoc')
    expect(source).not.toMatch(/^\s*(import|export)\b/m)
    expect(source).toContain("typeof module !== 'undefined'")
  })
})
