import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { findSheetIssues, fromRows, normalizeTicker, quoteRows, TABS, toRows, type SheetRows, type Tab } from '../../src/data/google/schema'
import type { Asset, Portfolio, StockAsset } from '../../src/domain/types'

const AT = '2026-12-02T09:00:00.000Z'

const FULL: Portfolio = {
  ...DEMO,
  assets: [...DEMO.assets, { ...(DEMO.assets[0] as StockAsset), id: 'asset-manual', manualPrice: 71_000, maturity: '2027-02-01' }],
  goals: [
    ...DEMO.goals,
    { id: 'goal-manual', type: 'manual', name: '여행', target: 3_000_000, current: 0, scope: 'all', memo: '' },
    { id: 'goal-asset', type: 'asset', refId: 'asset-gold', name: '금', target: 5_000_000, scope: 'owner-joint', memo: '' },
  ],
  schedules: [
    { id: 'schedule-1', date: '2026-12-20', title: '세금', ownerId: 'owner-me', memo: '메모', todo: ['서류, 챙기기', '"따옴표"', '=1+1'], refIds: ['asset-gold', 'loan-credit'] },
    { id: 'schedule-2', date: '2027-01-01', title: '빈 목록', ownerId: 'owner-joint', memo: '', todo: [], refIds: [] },
  ],
  checks: { 'schedule-1:0': true, 'schedule-1:1': false },
  snapshots: [...DEMO.snapshots, { month: '2026-12', net: -5_000_000 }],
}

/** Sheets API 응답처럼 끝의 빈 칸을 지운다 */
const trimRows = (rows: SheetRows): SheetRows =>
  Object.fromEntries(
    TABS.map((tab) => [
      tab,
      (rows[tab] ?? []).map((row) => {
        const cells = [...row]
        while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop()
        return cells
      }),
    ]),
  )

const HEADERS = toRows(DEMO)

/** 올바른 머리글 아래에 data 행만 있는 시트 */
const sheet = (tabs: SheetRows): SheetRows =>
  Object.fromEntries(TABS.map((tab) => [tab, [HEADERS[tab][0]!, ...(tabs[tab] ?? [])]]))

const load = (tabs: SheetRows) => fromRows(sheet(tabs), AT)

/** DEMO를 행으로 바꾼 뒤 id가 같은 행의 칸 하나를 바꾼다 */
function withCell(tab: 'assets' | 'loans' | 'goals' | 'schedules', id: string, column: string, value: unknown, p = FULL) {
  const rows = toRows(p)
  const index = rows[tab][0]!.indexOf(column)
  expect(index).toBeGreaterThanOrEqual(0)
  return fromRows(
    { ...rows, [tab]: rows[tab].map((row) => (row[0] === id ? row.map((c, i) => (i === index ? value : c)) : row)) },
    AT,
  )
}

const find = <T extends { id: string }>(items: T[], id: string) => items.find((x) => x.id === id)

describe('toRows / fromRows', () => {
  it('restores the portfolio', () => {
    const restored = fromRows(toRows(FULL), AT)
    for (const key of ['owners', 'assets', 'loans', 'goals', 'schedules', 'checks', 'settings', 'snapshots'] as const) {
      expect(restored[key]).toEqual(FULL[key])
    }
    expect(restored.fetchedAt).toBe(AT)
    expect(restored.quotes).toEqual({})
    expect(restored.quoteNames).toEqual({})
    expect(restored.fx).toBeNull()
  })

  it('survives omitted trailing cells and blank rows', () => {
    const rows = trimRows(toRows(FULL))
    const padded = Object.fromEntries(TABS.map((tab) => [tab, [...rows[tab]!, [], ['', '', '']]]))
    expect(fromRows(padded, AT)).toEqual(fromRows(toRows(FULL), AT))
  })

  it('has a header row on every tab and only strings or finite numbers', () => {
    const rows = toRows(FULL)
    for (const tab of TABS) {
      expect(rows[tab][0]!.length).toBeGreaterThan(0)
      for (const cell of rows[tab].flat()) {
        expect(typeof cell === 'string' || Number.isFinite(cell)).toBe(true)
      }
    }
  })

  it('never writes NaN', () => {
    const broken = toRows({ ...DEMO, settings: { monthlyExpense: NaN }, snapshots: [{ month: '2026-01', net: Infinity }] })
    for (const cell of [...broken.settings.flat(), ...broken.snapshots.flat()]) {
      expect(typeof cell === 'string' || Number.isFinite(cell)).toBe(true)
    }
  })

  it('keeps formula-looking user text as text', () => {
    const asset: Asset = { ...DEMO.assets[4]!, name: '=1+1', memo: '+82' }
    const rows = toRows({ ...DEMO, assets: [asset] })
    expect(rows.assets[1]).toContain('=1+1')
    expect(fromRows(rows, AT).assets[0]).toMatchObject({ name: '=1+1', memo: '+82' })
  })

  it('keeps leading zeros of tickers', () => {
    const rows = toRows(DEMO)
    expect(rows.assets[1]).toContain('005930')
    expect((fromRows(rows, AT).assets[0] as StockAsset).ticker).toBe('005930')
  })

  it('pads a domestic ticker that a hand edit turned into a number', () => {
    expect((find(withCell('assets', 'asset-samsung', 'ticker', 5930).assets, 'asset-samsung') as StockAsset).ticker).toBe('005930')
  })

  it('accepts numbers read back as strings', () => {
    const asText = Object.fromEntries(TABS.map((tab) => [tab, toRows(FULL)[tab].map((row) => row.map(String))]))
    expect(fromRows(asText, AT)).toEqual(fromRows(toRows(FULL), AT))
    expect(find(withCell('loans', 'loan-credit', 'balance', '10,000,000').loans, 'loan-credit')?.balance).toBe(10_000_000)
  })

  it.each([
    ['assets', 'asset-deposit', 'amount', 'abc'],
    ['assets', 'asset-deposit', 'amount', ''],
    ['assets', 'asset-deposit', 'amount', -1],
    ['assets', 'asset-deposit', 'amount', 'Infinity'],
    ['assets', 'asset-deposit', 'amount', '1,2'],
    ['assets', 'asset-deposit', 'category', 'house'],
    ['assets', 'asset-deposit', 'ownerId', ''],
    ['assets', 'asset-samsung', 'quantity', -1],
    ['assets', 'asset-samsung', 'avgPrice', NaN],
    ['assets', 'asset-samsung', 'market', 'NYSE'],
    ['assets', 'asset-samsung', 'ticker', ''],
    ['loans', 'loan-credit', 'balance', 'abc'],
    ['loans', 'loan-credit', 'rate', ''],
    ['goals', 'goal-net', 'target', -5],
    ['goals', 'goal-net', 'type', 'other'],
    ['goals', 'goal-net', 'scope', ''],
    ['goals', 'goal-cash', 'category', ''],
    ['schedules', 'schedule-1', 'date', '2027-02-30'],
    ['schedules', 'schedule-1', 'title', ' '],
  ] as const)('skips a %s row (%s) with a bad %s: %s', (tab, id, column, value) => {
    const restored = withCell(tab, id, column, value)
    expect(find<{ id: string }>(restored[tab], id)).toBeUndefined()
    expect(restored[tab]).toHaveLength(FULL[tab].length - 1)
  })

  it('treats invalid optional values as absent', () => {
    expect(find(withCell('assets', 'asset-deposit', 'maturity', '2027-13-01').assets, 'asset-deposit')).not.toHaveProperty('maturity')
    expect(find(withCell('assets', 'asset-deposit', 'maturity', 46_000).assets, 'asset-deposit')).not.toHaveProperty('maturity')
    expect(find(withCell('assets', 'asset-deposit', 'rate', 'abc').assets, 'asset-deposit')).not.toHaveProperty('rate')
    expect(find(withCell('assets', 'asset-manual', 'manualPrice', 0).assets, 'asset-manual')).not.toHaveProperty('manualPrice')
    expect(find(withCell('loans', 'loan-credit', 'maturity', '곧').loans, 'loan-credit')).not.toHaveProperty('maturity')
    expect(find(withCell('goals', 'goal-net', 'targetMonth', '2028-13').goals, 'goal-net')).not.toHaveProperty('targetMonth')
    expect(find(withCell('goals', 'goal-manual', 'current', '-1').goals, 'goal-manual')).not.toHaveProperty('current')
  })

  it('keeps unknown owner ids and empty names of assets', () => {
    expect(find(withCell('assets', 'asset-gold', 'ownerId', 'ghost').assets, 'asset-gold')?.ownerId).toBe('ghost')
    expect(find(withCell('assets', 'asset-samsung', 'name', '').assets, 'asset-samsung')?.name).toBe('')
  })

  it('drops duplicate ids and months, keeping the first valid row', () => {
    const p = load({
      owners: [['a', '본인'], ['a', '배우자'], ['b', ''], ['b', '공동']],
      snapshots: [['2026-01', 1], ['2026-01', 2], ['2026-00', 3], ['2026-02', 'abc'], ['2026-03', '-4']],
      checks: [['s:0', 1], ['s:0', 0], ['s:1', 'FALSE'], ['s:2', true], ['s:3', 'maybe'], ['', 1]],
    })
    expect(p.owners).toEqual([{ id: 'a', name: '본인' }, { id: 'b', name: '공동' }])
    expect(p.snapshots).toEqual([{ month: '2026-01', net: 1 }, { month: '2026-03', net: -4 }])
    expect(p.checks).toEqual({ 's:0': true, 's:1': false, 's:2': true })
  })

  it('tolerates hand edited list cells', () => {
    const p = load({
      schedules: [
        ['a', '2026-12-20', '제목', 'me', '', '서류 챙기기', '{"x":1}'],
        ['b', '2026-12-20', '제목', 'me', '', '["하나",2,null,{"x":1}]', '[broken'],
        ['c', '2026-12-20', '제목', 'me'],
      ],
    })
    expect(p.schedules.map((s) => [s.todo, s.refIds])).toEqual([
      [['서류 챙기기'], ['{"x":1}']],
      [['하나', '2'], ['[broken']],
      [[], []],
    ])
  })

  it('loads an empty or missing sheet', () => {
    const empty = fromRows({}, AT)
    expect(empty).toEqual({
      owners: [], assets: [], loans: [], goals: [], schedules: [], checks: {},
      settings: { monthlyExpense: 0 }, snapshots: [], quotes: {}, quoteNames: {}, fx: null, fetchedAt: AT,
    })
  })

  it('ignores an invalid monthly expense', () => {
    expect(load({ settings: [['monthlyExpense', -1]] }).settings.monthlyExpense).toBe(0)
    expect(load({ settings: [['monthlyExpense', 'abc'], ['monthlyExpense', 100]] }).settings.monthlyExpense).toBe(100)
  })
})

describe('quotes', () => {
  it('reads prices, names and the exchange rate', () => {
    const p = load({
      quotes: [
        ['$fx', 1400.5],
        ['asset-a', 75000, '삼성전자'],
        ['asset-b', '#N/A', '#N/A'],
        ['asset-c', '', 'Loading...'],
        ['asset-d', 0],
        ['asset-e', '1,250.5', 'E'],
        [],
        ['', '', ''],
      ],
    })
    expect(p.fx).toBe(1400.5)
    expect(p.quotes).toEqual({ 'asset-a': 75000, 'asset-e': 1250.5 })
    expect(p.quoteNames).toEqual({ 'asset-a': '삼성전자', 'asset-e': 'E' })
  })

  it.each(['#N/A', '', -1, 'abc'])('has no exchange rate for %s', (cell) => {
    expect(load({ quotes: [['$fx', cell]] }).fx).toBeNull()
  })

  it('puts the exchange rate formula in the second row of the quotes tab', () => {
    const rows = toRows(DEMO).quotes
    expect(rows[0]).toEqual(['assetId', 'price', 'name'])
    expect(rows[1]).toEqual(['$fx', '=IFERROR(GOOGLEFINANCE("CURRENCY:USDKRW"),"")', ''])
    expect(rows.slice(2)).toEqual(quoteRows(DEMO.assets))
  })

  it('builds formulas for stocks only', () => {
    const base = DEMO.assets[0] as StockAsset
    const rows = quoteRows([
      base,
      { ...base, id: 'q', market: 'KOSDAQ', ticker: '035720' },
      { ...base, id: 'o', market: 'OVERSEAS', ticker: 'brk.b' },
      DEMO.assets[4]!,
    ])
    expect(rows).toEqual([
      ['asset-samsung', '=IFERROR(GOOGLEFINANCE("KRX:005930","price"),"")', '=IFERROR(GOOGLEFINANCE("KRX:005930","name"),"")'],
      ['q', '=IFERROR(GOOGLEFINANCE("KOSDAQ:035720","price"),"")', '=IFERROR(GOOGLEFINANCE("KOSDAQ:035720","name"),"")'],
      ['o', '=IFERROR(GOOGLEFINANCE("BRK.B","price"),"")', '=IFERROR(GOOGLEFINANCE("BRK.B","name"),"")'],
    ])
  })

  it('leaves out invalid tickers and ids that USER_ENTERED would reinterpret', () => {
    const base = DEMO.assets[0] as StockAsset
    expect(quoteRows([{ ...base, ticker: '005930")&x' }])).toEqual([])
    for (const id of ['=1+1', '+a', '-a', "'a", '$fx', '123', '1e5', '2027-01-01', '']) {
      expect(quoteRows([{ ...base, id }])).toEqual([])
    }
    expect(quoteRows([{ ...base, id: '3f2b8c1e-9a4d-4f6b-8e2a-1c5d7b9f0a3e' }])).toHaveLength(1)
  })
})

describe('normalizeTicker', () => {
  it('upper-cases valid tickers', () => {
    expect(normalizeTicker('KOSPI', '005930')).toBe('005930')
    expect(normalizeTicker('KOSDAQ', ' 0001a0 ')).toBe('0001A0')
    expect(normalizeTicker('OVERSEAS', 'aapl')).toBe('AAPL')
    expect(normalizeTicker('OVERSEAS', 'NYSE:BRK-B')).toBe('NYSE:BRK-B')
  })

  it.each([
    ['KOSPI', '005930")&x'],
    ['KOSPI', '5930'],
    ['KOSPI', '0059300'],
    ['KOSDAQ', ''],
    ['OVERSEAS', ''],
    ['OVERSEAS', 'A"B'],
    ['OVERSEAS', '=AAPL'],
    ['OVERSEAS', 'AA PL'],
    ['OVERSEAS', 'ABCDEFGHIJKLMNOP'],
  ] as const)('rejects %s %s', (market, ticker) => {
    expect(normalizeTicker(market, ticker)).toBeNull()
  })
})

/** FULL 시트에서 id가 같은 행의 칸 하나를 바꾸고, 바꾼 행 번호와 함께 돌려준다 */
function edited(tab: Tab, id: string, column: string, value: unknown) {
  const rows = toRows(FULL)
  const row = rows[tab].findIndex((r) => r[0] === id)
  const index = rows[tab][0]!.indexOf(column)
  expect(row).toBeGreaterThan(0)
  expect(index).toBeGreaterThanOrEqual(0)
  const next: SheetRows = { ...rows, [tab]: rows[tab].map((r, i) => (i === row ? r.map((c, j) => (j === index ? value : c)) : r)) }
  return { rows: next, row: row + 1 }
}

const places = (rows: SheetRows) => findSheetIssues(rows).map(({ tab, row }) => ({ tab, row }))

describe('findSheetIssues', () => {
  it('finds nothing in a clean sheet', () => {
    expect(findSheetIssues(toRows(FULL))).toEqual([])
    expect(findSheetIssues(trimRows(toRows(FULL)))).toEqual([])
    expect(findSheetIssues(toRows(fromRows(trimRows(toRows(FULL)), AT)))).toEqual([])
    expect(findSheetIssues(toRows(fromRows({}, AT)))).toEqual([])
    expect(findSheetIssues({})).toEqual([])
    expect(findSheetIssues({ owners: [], assets: [[], ['', '']] })).toEqual([])
  })

  it('ignores blank padding rows', () => {
    const rows = toRows(FULL)
    expect(findSheetIssues(Object.fromEntries(TABS.map((tab) => [tab, [...rows[tab], [], ['', ' ', '']]])))).toEqual([])
  })

  it.each([
    ['inserted column', (h: unknown[]) => ['new', ...h]],
    ['deleted column', (h: unknown[]) => h.slice(1)],
    ['reordered columns', (h: unknown[]) => [h[1], h[0], ...h.slice(2)]],
    ['renamed column', (h: unknown[]) => ['번호', ...h.slice(1)]],
  ])('reports a header with an %s and does not read the tab', (_, change) => {
    const rows = toRows(FULL)
    const broken = { ...rows, loans: [change(rows.loans[0]!), ...rows.loans.slice(1)] }
    expect(places(broken)).toContainEqual({ tab: 'loans', row: 1 })
    expect(fromRows(broken, AT).loans).toEqual([])
    expect(fromRows(broken, AT).assets).toEqual(FULL.assets)
  })

  it('reports a deleted header', () => {
    const rows = toRows(FULL)
    const broken = { ...rows, owners: rows.owners.slice(1) }
    expect(places(broken)).toEqual([{ tab: 'owners', row: 1 }])
    expect(fromRows(broken, AT).owners).toEqual([])
  })

  it.each(TABS)('does not read the %s tab under a wrong header', (tab) => {
    const rows = toRows(FULL)
    const quotes = [rows.quotes[0]!, ['$fx', 1400], ['asset-samsung', 75_000, '삼성전자']]
    const all: SheetRows = { ...rows, quotes }
    const broken = { ...all, [tab]: [['x'], ...all[tab]!.slice(1)] }
    expect(places(broken)).toEqual([{ tab, row: 1 }])
    expect(fromRows(broken, AT)).toEqual(fromRows({ ...all, [tab]: [] }, AT))
  })

  it.each([
    ['assets', 'asset-deposit', 'amount', '2,500만원'],
    ['assets', 'asset-samsung', 'quantity', -1],
    ['loans', 'loan-credit', 'rate', ''],
    ['schedules', 'schedule-1', 'date', 46_000],
    ['goals', 'goal-cash', 'category', ''],
    ['checks', 'schedule-1:0', 'value', 'maybe'],
    ['settings', 'monthlyExpense', 'value', '350만'],
    ['snapshots', '2026-01', 'net', 'abc'],
    ['owners', 'owner-me', 'name', ''],
  ] as const)('reports a skipped %s row (%s, %s = %s)', (tab, id, column, value) => {
    const { rows, row } = edited(tab, id, column, value)
    const issues = findSheetIssues(rows)
    expect(issues.map((i) => ({ tab: i.tab, row: i.row }))).toEqual([{ tab, row }])
    expect(issues[0]!.reason).toMatch(/[가-힣]/)
  })

  it.each([
    ['assets', 'asset-deposit', 'maturity', 46_000],
    ['assets', 'asset-deposit', 'rate', '3.4%'],
    ['assets', 'asset-pension-fund', 'principal', '천이백'],
    ['assets', 'asset-manual', 'manualPrice', 0],
    ['assets', 'asset-samsung', 'amount', 100],
    ['assets', 'asset-deposit', 'ticker', '005930'],
    ['loans', 'loan-credit', 'maturity', '2027/03/10'],
    ['goals', 'goal-net', 'targetMonth', '2028-13'],
    ['goals', 'goal-manual', 'current', -1],
    ['goals', 'goal-net', 'category', 'house'],
    ['schedules', 'schedule-1', 'todo', '서류 챙기기'],
    ['schedules', 'schedule-1', 'refIds', '["a",{"x":1}]'],
    ['schedules', 'schedule-1', 'refIds', '{"x":1}'],
    ['schedules', 'schedule-1', 'todo', '["a"'],
  ] as const)('reports a discarded %s cell (%s, %s = %s)', (tab, id, column, value) => {
    const { rows, row } = edited(tab, id, column, value)
    const issues = findSheetIssues(rows)
    expect(issues.map((i) => ({ tab: i.tab, row: i.row }))).toEqual([{ tab, row }])
    expect(issues[0]!.reason).toContain(column)
    expect(find<{ id: string }>(fromRows(rows, AT)[tab], id)).toBeDefined()
  })

  it('reports duplicates with their sheet row numbers', () => {
    const rows = sheet({
      owners: [['a', '본인'], [], ['a', '배우자']],
      settings: [['monthlyExpense', 1], ['monthlyExpense', 2], ['other', 3]],
      snapshots: [['2026-01', 1], ['2026-01', 1]],
      quotes: [['asset-a', 1], ['asset-a', 2]],
    })
    expect(places(rows)).toEqual([
      { tab: 'owners', row: 4 },
      { tab: 'settings', row: 3 },
      { tab: 'settings', row: 4 },
      { tab: 'snapshots', row: 3 },
      { tab: 'quotes', row: 3 },
    ])
  })

  it('reports values outside the known columns', () => {
    const rows = toRows(FULL)
    const broken = { ...rows, owners: rows.owners.map((r, i) => (i === 2 ? [...r, '메모'] : r)) }
    expect(places(broken)).toEqual([{ tab: 'owners', row: 3 }])
    expect(fromRows(broken, AT).owners).toEqual(FULL.owners)
  })

  it('does not report absent or error quote values', () => {
    const rows = sheet({
      quotes: [
        ['$fx', '#N/A', ''],
        ['asset-a', '#N/A', '#N/A'],
        ['asset-b', '', 'Loading...'],
        ['asset-c', 'Loading...'],
        ['asset-d'],
        ['asset-e', 75_000, '삼성전자'],
        ['asset-f', '#REF!', '#ERROR!'],
      ],
    })
    expect(findSheetIssues(rows)).toEqual([])
  })

  it('reports unreadable quote values and rows without an id', () => {
    const rows = sheet({ quotes: [['$fx', '천사백'], ['asset-a', -1, 'A'], ['', 100, 'B']] })
    expect(places(rows)).toEqual([
      { tab: 'quotes', row: 2 },
      { tab: 'quotes', row: 3 },
      { tab: 'quotes', row: 4 },
    ])
  })
})

/** email·region 열이 생기기 전에 만든 시트. 머리글에도 그 열이 없다. */
function oldLayout(p: Portfolio): SheetRows {
  const rows = toRows(p)
  return { ...rows, owners: rows.owners.map((r) => r.slice(0, 2)), assets: rows.assets.map((r) => r.slice(0, 15)) }
}

describe('optional email and region columns', () => {
  const filled: Portfolio = {
    ...FULL,
    owners: FULL.owners.map((o, i) => (i === 0 ? { ...o, email: 'a@example.com' } : o)),
    assets: FULL.assets.map((a) => (a.id === 'asset-samsung' || a.id === 'asset-deposit' ? { ...a, region: '서울 마포구' } : a)),
  }

  it('writes them as the last column of their tabs', () => {
    const rows = toRows(filled)
    expect(rows.owners[0]).toEqual(['id', 'name', 'email'])
    expect(rows.assets[0]).toHaveLength(17)
    expect(rows.assets[0]!.slice(-2)).toEqual(['region', 'trade'])
  })

  it('restores email and region, and adds neither when empty', () => {
    const restored = fromRows(toRows(filled), AT)
    expect(restored.owners).toStrictEqual(filled.owners)
    expect(restored.assets).toStrictEqual(fromRows(trimRows(toRows(filled)), AT).assets)
    expect(restored.assets).toEqual(filled.assets)
    expect(find(restored.owners, 'owner-me')?.email).toBe('a@example.com')
    expect(find(restored.assets, 'asset-samsung')?.region).toBe('서울 마포구')
    expect(find(restored.assets, 'asset-deposit')?.region).toBe('서울 마포구')
    expect(restored.owners[1]).not.toHaveProperty('email')
    expect(find(restored.assets, 'asset-gold')).not.toHaveProperty('region')
    expect(findSheetIssues(toRows(filled))).toEqual([])
  })

  it.each([
    ['as written', (rows: SheetRows) => rows],
    ['with trailing cells omitted', trimRows],
    ['with blank cells in the new column', (rows: SheetRows) => ({ ...rows, owners: rows.owners!.map((r) => [...r, ' ']), assets: rows.assets!.map((r) => [...r, '']) })],
  ])('reads the old layout without issues, %s', (_, change) => {
    const rows = change(oldLayout(FULL))
    expect(findSheetIssues(rows)).toEqual([])
    expect(fromRows(rows, AT)).toEqual(fromRows(toRows(FULL), AT))
  })

  it.each([
    ['owners', 2, 'email'],
    ['assets', 15, 'region'],
  ] as const)('reports values under a blank header of %s and does not take them as %s', (tab, at, column) => {
    const rows = oldLayout(FULL)
    const broken = { ...rows, [tab]: rows[tab]!.map((r, i) => (i === 2 ? [...r, '메모'] : r)) }
    const issues = findSheetIssues(broken)
    expect(issues.map((i) => ({ tab: i.tab, row: i.row }))).toEqual([{ tab, row: 3 }])
    expect(broken[tab]![2]![at]).toBe('메모')
    expect(issues[0]!.reason).toMatch(/[가-힣]/)
    expect(fromRows(broken, AT)[tab]).toHaveLength(FULL[tab].length)
    for (const item of fromRows(broken, AT)[tab]) expect(item).not.toHaveProperty(column)
  })

  it.each([
    ['owners', 2],
    ['assets', 15],
  ] as const)('does not read the %s tab when the new column has another name', (tab, at) => {
    const rows = toRows(filled)
    const broken = { ...rows, [tab]: rows[tab].map((r, i) => (i === 0 ? r.map((c, j) => (j === at ? '메모' : c)) : r)) }
    expect(places(broken)).toEqual([{ tab, row: 1 }])
    expect(fromRows(broken, AT)[tab]).toEqual([])
  })

  it('does not treat other columns as optional', () => {
    const rows = toRows(FULL)
    const broken = { ...rows, owners: [['id'], ...FULL.owners.map((o) => [o.id])] }
    expect(places(broken)).toContainEqual({ tab: 'owners', row: 1 })
    expect(fromRows(broken, AT).owners).toEqual([])
  })
})
