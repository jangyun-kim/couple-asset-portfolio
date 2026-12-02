import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { fromRows, normalizeTicker, quoteRows, TABS, toRows, type SheetRows } from '../../src/data/google/schema'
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

/** 머리글 아래에 data 행만 있는 시트 */
const sheet = (tabs: SheetRows): SheetRows =>
  Object.fromEntries(TABS.map((tab) => [tab, [['머리글'], ...(tabs[tab] ?? [])]]))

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
