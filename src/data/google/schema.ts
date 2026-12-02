/**
 * Google 시트의 탭·열 구조. 앱(저장소)과 Apps Script(월별 순자산 기록)가 함께 읽으므로 바꾸면 둘 다 고친다.
 * 모든 탭의 1행은 머리글이고 아래 순서대로 A열부터 쓴다.
 *
 *   owners     id, name
 *   assets     id, ownerId, category, name, kind, memo, maturity, market, ticker, quantity, avgPrice, manualPrice, amount, principal, rate
 *              (주식은 market~manualPrice, 그 밖은 amount~rate를 쓰고 나머지는 빈 칸)
 *   loans      id, ownerId, name, kind, memo, balance, rate, maturity, assetId
 *   goals      id, type, name, target, scope, refId, category, current, targetMonth, memo
 *   schedules  id, date, title, ownerId, memo, todo, refIds   (todo·refIds는 JSON 문자열 배열)
 *   checks     key, value                                     (value는 1 또는 0)
 *   settings   key, value                                     (monthlyExpense)
 *   snapshots  month, net                                     (month는 YYYY-MM 문자열, net은 음수 가능)
 *   quotes     assetId, price, name
 *              2행은 환율: A2 = '$fx', B2 = 원/달러 환율 식. 3행부터 주식 한 종목에 한 행.
 *
 * 금액은 원(해외 주식의 avgPrice·manualPrice·시세는 달러), 날짜는 YYYY-MM-DD 문자열이다.
 * quotes 탭의 식만 USER_ENTERED로 쓰고 나머지는 모두 RAW로 쓴다. 시트에 값을 직접 쓰는 쪽(Apps Script)은
 * 날짜·월·종목코드 칸이 날짜나 숫자로 바뀌지 않게 일반 텍스트로 써야 한다.
 * 줄어든 행은 빈 값으로 덮으므로 읽을 때 빈 행은 건너뛴다.
 */
import { monthNumber, monthNumberOfDate } from '../../domain/events'
import {
  CATEGORY_LABEL,
  type Asset,
  type Category,
  type Goal,
  type GoalType,
  type Loan,
  type Market,
  type Owner,
  type Portfolio,
  type Schedule,
} from '../../domain/types'

export const TABS = ['owners', 'assets', 'loans', 'goals', 'schedules', 'checks', 'settings', 'snapshots', 'quotes'] as const

export type Tab = (typeof TABS)[number]

/** 시트에서 읽은 값. 빠진 탭, 빠진 끝 칸, 문자열로 온 숫자를 모두 받아들인다. */
export type SheetRows = Partial<Record<Tab, unknown[][]>>

type Cell = string | number

const COLUMNS = {
  owners: ['id', 'name'],
  assets: ['id', 'ownerId', 'category', 'name', 'kind', 'memo', 'maturity', 'market', 'ticker', 'quantity', 'avgPrice', 'manualPrice', 'amount', 'principal', 'rate'],
  loans: ['id', 'ownerId', 'name', 'kind', 'memo', 'balance', 'rate', 'maturity', 'assetId'],
  goals: ['id', 'type', 'name', 'target', 'scope', 'refId', 'category', 'current', 'targetMonth', 'memo'],
  schedules: ['id', 'date', 'title', 'ownerId', 'memo', 'todo', 'refIds'],
  checks: ['key', 'value'],
  settings: ['key', 'value'],
  snapshots: ['month', 'net'],
  quotes: ['assetId', 'price', 'name'],
} as const satisfies Record<Tab, readonly string[]>

type Column<T extends Tab> = (typeof COLUMNS)[T][number]

const FX_KEY = '$fx'
const FX_FORMULA = '=IFERROR(GOOGLEFINANCE("CURRENCY:USDKRW"),"")'

const MARKETS: readonly Market[] = ['KOSPI', 'KOSDAQ', 'OVERSEAS']
const GOAL_TYPES: readonly GoalType[] = ['net', 'category', 'asset', 'loan', 'manual']

const DOMESTIC_TICKER = /^[0-9A-Z]{6}$/
const OVERSEAS_TICKER = /^[A-Z0-9.:\-]{1,15}$/

/** 수식에 넣어도 안전한 종목코드(대문자). 형식이 틀리면 null. */
export function normalizeTicker(market: Market, ticker: string): string | null {
  const value = ticker.trim().toUpperCase()
  return (market === 'OVERSEAS' ? OVERSEAS_TICKER : DOMESTIC_TICKER).test(value) ? value : null
}

/** USER_ENTERED로 써도 수식·숫자·날짜로 바뀌지 않는 id */
const isPlainId = (id: string) => /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id) && /[A-Za-z]/.test(id) && Number.isNaN(Number(id))

/** quotes 탭의 종목 행 `[assetId, 가격 식, 종목명 식]`. USER_ENTERED로 쓰므로 종목코드나 id가 안전하지 않은 종목은 뺀다. */
export function quoteRows(assets: Asset[]): string[][] {
  return assets.flatMap((a) => {
    if (a.category !== 'stock' || !isPlainId(a.id)) return []
    const ticker = normalizeTicker(a.market, a.ticker)
    if (ticker === null) return []
    const prefix = { KOSPI: 'KRX:', KOSDAQ: 'KOSDAQ:', OVERSEAS: '' }[a.market]
    const formula = (attribute: string) => `=IFERROR(GOOGLEFINANCE("${prefix}${ticker}","${attribute}"),"")`
    return [[a.id, formula('price'), formula('name')]]
  })
}

const num = (v: number | undefined): Cell => (v !== undefined && Number.isFinite(v) ? v : '')

function table<T extends Tab>(tab: T, records: Partial<Record<Column<T>, Cell>>[]): Cell[][] {
  const columns: readonly Column<T>[] = COLUMNS[tab]
  return [[...columns], ...records.map((r) => columns.map((c) => r[c] ?? ''))]
}

function assetRecord(a: Asset): Partial<Record<Column<'assets'>, Cell>> {
  const base = { id: a.id, ownerId: a.ownerId, category: a.category, name: a.name, kind: a.kind, memo: a.memo, maturity: a.maturity }
  return a.category === 'stock'
    ? { ...base, market: a.market, ticker: a.ticker, quantity: num(a.quantity), avgPrice: num(a.avgPrice), manualPrice: num(a.manualPrice) }
    : { ...base, amount: num(a.amount), principal: num(a.principal), rate: num(a.rate) }
}

/** 머리글을 포함한 탭별 행. quotes 탭은 식이고, 그 밖은 RAW로 저장할 값이다. */
export function toRows(p: Portfolio): Record<Tab, Cell[][]> {
  return {
    owners: table('owners', p.owners.map((o) => ({ id: o.id, name: o.name }))),
    assets: table('assets', p.assets.map(assetRecord)),
    loans: table('loans', p.loans.map((l) => ({ ...l, balance: num(l.balance), rate: num(l.rate) }))),
    goals: table('goals', p.goals.map((g) => ({ ...g, target: num(g.target), current: num(g.current) }))),
    schedules: table('schedules', p.schedules.map((s) => ({ ...s, todo: JSON.stringify(s.todo), refIds: JSON.stringify(s.refIds) }))),
    checks: table('checks', Object.entries(p.checks).map(([key, value]) => ({ key, value: value ? 1 : 0 }))),
    settings: table('settings', [{ key: 'monthlyExpense', value: num(p.settings.monthlyExpense) }]),
    snapshots: table('snapshots', p.snapshots.map((s) => ({ month: s.month, net: num(s.net) }))),
    quotes: [[...COLUMNS.quotes], [FX_KEY, FX_FORMULA, ''], ...quoteRows(p.assets)],
  }
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''
}

/** 비어 있지 않은 문자열. 공백뿐이면 undefined. */
function required(v: unknown): string | undefined {
  const value = text(v)
  return value.trim() ? value : undefined
}

const NUMBER = /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?([eE][+-]?\d+)?$/

/** 유한한 수. 문자열은 천 단위 쉼표까지 허용한다. 아니면 undefined. */
function number(v: unknown): number | undefined {
  const raw = typeof v === 'string' ? v.trim() : v
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && NUMBER.test(raw) ? Number(raw.replaceAll(',', '')) : NaN
  return Number.isFinite(value) ? value : undefined
}

function amount(v: unknown): number | undefined {
  const value = number(v)
  return value !== undefined && value >= 0 ? value : undefined
}

function price(v: unknown): number | undefined {
  const value = number(v)
  return value !== undefined && value > 0 ? value : undefined
}

function date(v: unknown): string | undefined {
  const value = text(v)
  return monthNumberOfDate(value) === null ? undefined : value
}

function month(v: unknown): string | undefined {
  const value = text(v)
  return monthNumber(value) === null ? undefined : value
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => list.find((x) => x === v)

const category = (v: unknown) => oneOf(Object.keys(CATEGORY_LABEL) as Category[], v)

function flag(v: unknown): boolean | undefined {
  const value = text(v).trim().toUpperCase()
  if (value === '1' || value === 'TRUE') return true
  return value === '0' || value === 'FALSE' ? false : undefined
}

/** JSON 문자열 배열. 손으로 고쳐 배열이 아니게 된 칸은 통째로 한 항목으로 본다. */
function list(v: unknown): string[] {
  const value = text(v)
  if (!value.trim()) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string' || typeof x === 'number').map(String)
  } catch {
    // 아래에서 원문을 그대로 쓴다
  }
  return [value]
}

/** 값이 없는 선택 항목은 속성 자체를 만들지 않는다. */
function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V }
}

type Read<T extends Tab> = (column: Column<T>) => unknown

/** 머리글 아래의 행을 해석한다. 해석하지 못한 행(빈 행 포함)과 키가 겹치는 뒤쪽 행은 버린다. */
function parse<T extends Tab, R>(rows: SheetRows, tab: T, read: (cell: Read<T>) => R | undefined, keyOf: (item: R) => string): R[] {
  const columns: readonly Column<T>[] = COLUMNS[tab]
  const found = new Map<string, R>()
  for (const row of rows[tab]?.slice(1) ?? []) {
    const item = read((c) => row[columns.indexOf(c)])
    if (item !== undefined && !found.has(keyOf(item))) found.set(keyOf(item), item)
  }
  return [...found.values()]
}

const byId = (x: { id: string }) => x.id

function readOwner(cell: Read<'owners'>): Owner | undefined {
  const id = required(cell('id'))
  const name = required(cell('name'))
  return id && name ? { id, name } : undefined
}

/** 손으로 고쳐 숫자가 된 국내 종목코드는 앞의 0을 되살린다. */
function readTicker(market: Market, v: unknown): string | undefined {
  if (typeof v === 'number' && market !== 'OVERSEAS') return Number.isInteger(v) && v >= 0 ? String(v).padStart(6, '0') : undefined
  return required(v)
}

function readAsset(cell: Read<'assets'>): Asset | undefined {
  const id = required(cell('id'))
  const ownerId = required(cell('ownerId'))
  const kindOf = category(cell('category'))
  if (!id || !ownerId || !kindOf) return undefined
  const base = { id, ownerId, name: text(cell('name')), kind: text(cell('kind')), memo: text(cell('memo')), ...optional('maturity', date(cell('maturity'))) }

  if (kindOf !== 'stock') {
    const value = amount(cell('amount'))
    if (value === undefined) return undefined
    return { ...base, category: kindOf, amount: value, ...optional('principal', amount(cell('principal'))), ...optional('rate', amount(cell('rate'))) }
  }

  const market = oneOf(MARKETS, cell('market'))
  const ticker = market && readTicker(market, cell('ticker'))
  const quantity = amount(cell('quantity'))
  const avgPrice = amount(cell('avgPrice'))
  if (!market || !ticker || quantity === undefined || avgPrice === undefined) return undefined
  return { ...base, category: 'stock', market, ticker, quantity, avgPrice, ...optional('manualPrice', price(cell('manualPrice'))) }
}

function readLoan(cell: Read<'loans'>): Loan | undefined {
  const id = required(cell('id'))
  const ownerId = required(cell('ownerId'))
  const balance = amount(cell('balance'))
  const rate = amount(cell('rate'))
  if (!id || !ownerId || balance === undefined || rate === undefined) return undefined
  return {
    id,
    ownerId,
    name: text(cell('name')),
    kind: text(cell('kind')),
    memo: text(cell('memo')),
    balance,
    rate,
    ...optional('maturity', date(cell('maturity'))),
    ...optional('assetId', required(cell('assetId'))),
  }
}

function readGoal(cell: Read<'goals'>): Goal | undefined {
  const id = required(cell('id'))
  const type = oneOf(GOAL_TYPES, cell('type'))
  const target = amount(cell('target'))
  const scope = required(cell('scope'))
  const group = category(cell('category'))
  if (!id || !type || target === undefined || !scope || (type === 'category' && !group)) return undefined
  return {
    id,
    type,
    name: text(cell('name')),
    target,
    scope,
    memo: text(cell('memo')),
    ...optional('refId', required(cell('refId'))),
    ...optional('category', group),
    ...optional('current', amount(cell('current'))),
    ...optional('targetMonth', month(cell('targetMonth'))),
  }
}

function readSchedule(cell: Read<'schedules'>): Schedule | undefined {
  const id = required(cell('id'))
  const day = date(cell('date'))
  const title = required(cell('title'))
  const ownerId = required(cell('ownerId'))
  if (!id || !day || !title || !ownerId) return undefined
  return { id, date: day, title, ownerId, memo: text(cell('memo')), todo: list(cell('todo')), refIds: list(cell('refIds')) }
}

function readCheck(cell: Read<'checks'>): [string, boolean] | undefined {
  const key = required(cell('key'))
  const value = flag(cell('value'))
  return key && value !== undefined ? [key, value] : undefined
}

function readExpense(cell: Read<'settings'>): number | undefined {
  return cell('key') === 'monthlyExpense' ? amount(cell('value')) : undefined
}

function readSnapshot(cell: Read<'snapshots'>): Portfolio['snapshots'][number] | undefined {
  const when = month(cell('month'))
  const net = number(cell('net'))
  return when && net !== undefined ? { month: when, net } : undefined
}

/** 조회된 종목명. 비었거나, 오류 값이거나, 계산 전이면 undefined. */
function quoteName(v: unknown): string | undefined {
  const value = required(v)
  return value && !/^[#=]/.test(value) && value !== 'Loading...' ? value : undefined
}

function readQuotes(rows: SheetRows): Pick<Portfolio, 'quotes' | 'quoteNames' | 'fx'> {
  const entries = parse(
    rows,
    'quotes',
    (cell) => {
      const id = required(cell('assetId'))
      return id ? { id, price: price(cell('price')), name: quoteName(cell('name')) } : undefined
    },
    byId,
  )
  const stocks = entries.filter((e) => e.id !== FX_KEY)
  return {
    quotes: Object.fromEntries(stocks.flatMap((e) => (e.price === undefined ? [] : [[e.id, e.price]]))),
    quoteNames: Object.fromEntries(stocks.flatMap((e) => (e.name === undefined ? [] : [[e.id, e.name]]))),
    fx: entries.find((e) => e.id === FX_KEY)?.price ?? null,
  }
}

/** 시트에서 읽은 행(머리글 포함)을 Portfolio로 바꾼다. 필수 값이 깨진 행은 건너뛰고, 틀린 선택 값은 없는 것으로 본다. */
export function fromRows(rows: SheetRows, fetchedAt: string): Portfolio {
  const expense = parse(rows, 'settings', readExpense, () => 'monthlyExpense')[0]
  return {
    owners: parse(rows, 'owners', readOwner, byId),
    assets: parse(rows, 'assets', readAsset, byId),
    loans: parse(rows, 'loans', readLoan, byId),
    goals: parse(rows, 'goals', readGoal, byId),
    schedules: parse(rows, 'schedules', readSchedule, byId),
    checks: Object.fromEntries(parse(rows, 'checks', readCheck, ([key]) => key)),
    settings: { monthlyExpense: expense ?? 0 },
    snapshots: parse(rows, 'snapshots', readSnapshot, (s) => s.month),
    ...readQuotes(rows),
    fetchedAt,
  }
}
