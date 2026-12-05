/**
 * Google 시트의 탭·열 구조.
 * 모든 탭의 1행은 머리글이고 아래 순서대로 A열부터 쓴다.
 *
 *   owners     id, name, email
 *   assets     id, ownerId, category, name, kind, memo, maturity, market, ticker, quantity, avgPrice, manualPrice, amount, principal, rate, region, trade, home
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
 * 이 밖에 저장하기 전 시세를 확인하는 숨긴 탭 app_lookup이 있다(처음 조회할 때 앱이 만든다). A1:C1에 가격 식,
 * 종목명 식, 'q:종목'을 USER_ENTERED로 잠깐 쓰고 지운다. TABS에 없으므로 데이터로 읽지 않는다.
 * 앱이 저장하는 동안에는 숨긴 잠금 탭 app_lock도 있다(lock.ts). 저장이 끝나면 지운다.
 *
 * 금액은 원(해외 주식의 avgPrice·manualPrice·시세는 달러), 날짜는 YYYY-MM-DD 문자열이다.
 * 데이터 탭은 spreadsheets.batchUpdate의 updateCells로 쓴다. 글은 모두 문자열 값, 수는 수 값이고 식은 quotes 탭의 식만
 * 식으로 쓴다(cells.ts). app_lookup 탭의 식은 USER_ENTERED로 쓴다.
 * 줄어든 행은 빈 값으로 덮으므로 읽을 때 빈 행은 건너뛴다.
 *
 * 시트는 valueRenderOption=UNFORMATTED_VALUE, dateTimeRenderOption=FORMATTED_STRING으로 읽는다.
 * fromRows는 읽지 못한 행과 값을 버리므로, 저장소는 findSheetIssues가 문제를 알린 탭을 다시 쓰지 않는다
 * (다시 쓰면 버린 내용이 시트에서 지워진다). 머리글이 위 열 순서와 다른 탭은 아예 읽지 않는다.
 * 다만 뒤에 덧붙인 열(owners의 email, assets의 region·trade·home)은 이전에 만든 시트에 없으므로 머리글 칸이 비어 있어도 된다.
 * 그 열의 값도 모두 비면 이전 구성이고, 값이 있으면 읽지 않고 findSheetIssues가 알린다. 머리글은 그 탭을 다시 쓸 때 생긴다.
 */
import { monthNumber, monthNumberOfDate } from '../../domain/events'
import { homeInfo, type HomeInfo } from '../../domain/home'
import { tradeLink, type TradeLink } from '../../domain/trade'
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
  owners: ['id', 'name', 'email'],
  assets: ['id', 'ownerId', 'category', 'name', 'kind', 'memo', 'maturity', 'market', 'ticker', 'quantity', 'avgPrice', 'manualPrice', 'amount', 'principal', 'rate', 'region', 'trade', 'home'],
  loans: ['id', 'ownerId', 'name', 'kind', 'memo', 'balance', 'rate', 'maturity', 'assetId'],
  goals: ['id', 'type', 'name', 'target', 'scope', 'refId', 'category', 'current', 'targetMonth', 'memo'],
  schedules: ['id', 'date', 'title', 'ownerId', 'memo', 'todo', 'refIds'],
  checks: ['key', 'value'],
  settings: ['key', 'value'],
  snapshots: ['month', 'net'],
  quotes: ['assetId', 'price', 'name'],
} as const satisfies Record<Tab, readonly string[]>

type Column<T extends Tab> = (typeof COLUMNS)[T][number]

/** 이전에 만든 시트에는 없을 수 있는 뒤쪽 열 */
const OPTIONAL: Partial<Record<Tab, readonly string[]>> = { owners: ['email'], assets: ['region', 'trade', 'home'] }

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

/** `[가격 식, 종목명 식]`과 조회 기호. 종목코드가 안전하지 않으면 null. */
function quoteFormulas(market: Market, ticker: string): { symbol: string; formulas: [string, string] } | null {
  const code = normalizeTicker(market, ticker)
  if (code === null) return null
  const symbol = `${{ KOSPI: 'KRX:', KOSDAQ: 'KOSDAQ:', OVERSEAS: '' }[market]}${code}`
  const formula = (attribute: string) => `=IFERROR(GOOGLEFINANCE("${symbol}","${attribute}"),"")`
  return { symbol, formulas: [formula('price'), formula('name')] }
}

/** 시세를 미리 확인할 때 쓰는 탭. 데이터 탭(TABS)이 아니다. */
export const LOOKUP_TAB = 'app_lookup'

/**
 * 확인 탭 A1:C1에 USER_ENTERED로 쓸 행. 셋째 칸은 어느 종목의 식인지 알리는 글이다.
 * 종목코드가 안전하지 않으면 null.
 */
export function lookupRow(market: Market, ticker: string): [string, string, string] | null {
  const quote = quoteFormulas(market, ticker)
  return quote && [...quote.formulas, `q:${quote.symbol}`]
}

/** 확인 탭에서 계산값으로 읽은 행. 계산 전이거나 조회되지 않은 값은 null. */
export function readLookup(row: unknown[]): { price: number | null; name: string | null } {
  return { price: price(row[0]) ?? null, name: quoteName(row[1]) ?? null }
}

/** quotes 탭의 종목 행 `[assetId, 가격 식, 종목명 식]`. 식으로 쓰므로 종목코드나 id가 안전하지 않은 종목은 뺀다. */
export function quoteRows(assets: Asset[]): string[][] {
  return assets.flatMap((a) => {
    if (a.category !== 'stock' || !isPlainId(a.id)) return []
    const quote = quoteFormulas(a.market, a.ticker)
    return quote ? [[a.id, ...quote.formulas]] : []
  })
}

const num = (v: number | undefined): Cell => (v !== undefined && Number.isFinite(v) ? v : '')

function table<T extends Tab>(tab: T, records: SheetRecord<T>[]): Cell[][] {
  const columns: readonly Column<T>[] = COLUMNS[tab]
  return [[...columns], ...records.map((r) => columns.map((c) => r[c] ?? ''))]
}

type SheetRecord<T extends Tab> = Partial<Record<Column<T>, Cell>>

const ownerRecord = (o: Owner): SheetRecord<'owners'> => ({ id: o.id, name: o.name, email: o.email })

function assetRecord(a: Asset): SheetRecord<'assets'> {
  const base = { id: a.id, ownerId: a.ownerId, category: a.category, name: a.name, kind: a.kind, memo: a.memo, maturity: a.maturity, region: a.region, trade: a.trade && JSON.stringify(a.trade), home: a.home && JSON.stringify(a.home) }
  return a.category === 'stock'
    ? { ...base, market: a.market, ticker: a.ticker, quantity: num(a.quantity), avgPrice: num(a.avgPrice), manualPrice: num(a.manualPrice) }
    : { ...base, amount: num(a.amount), principal: num(a.principal), rate: num(a.rate) }
}

const loanRecord = (l: Loan): SheetRecord<'loans'> => ({ ...l, balance: num(l.balance), rate: num(l.rate) })

const goalRecord = (g: Goal): SheetRecord<'goals'> => ({ ...g, target: num(g.target), current: num(g.current) })

const scheduleRecord = (s: Schedule): SheetRecord<'schedules'> => ({ ...s, todo: JSON.stringify(s.todo), refIds: JSON.stringify(s.refIds) })

const checkRecord = ([key, value]: [string, boolean]): SheetRecord<'checks'> => ({ key, value: value ? 1 : 0 })

const expenseRecord = (value: number): SheetRecord<'settings'> => ({ key: 'monthlyExpense', value: num(value) })

const snapshotRecord = (s: Portfolio['snapshots'][number]): SheetRecord<'snapshots'> => ({ month: s.month, net: num(s.net) })

/**
 * trade·home 열의 머리글은 값이 있을 때만 쓴다. 그전에는 빈 칸이라, 아직 이 열을 모르는 이전 버전의 앱도 저장할 수 있다.
 * home의 머리글을 쓰면 그 앞의 trade 머리글도 쓴다(머리글은 뒤에서부터만 비울 수 있다).
 * 열의 폭은 그대로 두어 마지막 값을 지우면 시트에 남은 머리글과 값이 지워진다.
 */
function assetTable(assets: Asset[]): Cell[][] {
  const rows = table('assets', assets.map(assetRecord))
  const homes = assets.some((a) => a.home)
  if (!homes) rows[0]![COLUMNS.assets.indexOf('home')] = ''
  if (!homes && !assets.some((a) => a.trade)) rows[0]![COLUMNS.assets.indexOf('trade')] = ''
  return rows
}

/** 머리글을 포함한 탭별 행. quotes 탭은 식이고, 그 밖은 글과 수로 저장할 값이다. */
export function toRows(p: Portfolio): Record<Tab, Cell[][]> {
  return {
    owners: table('owners', p.owners.map(ownerRecord)),
    assets: assetTable(p.assets),
    loans: table('loans', p.loans.map(loanRecord)),
    goals: table('goals', p.goals.map(goalRecord)),
    schedules: table('schedules', p.schedules.map(scheduleRecord)),
    checks: table('checks', Object.entries(p.checks).map(checkRecord)),
    settings: table('settings', [expenseRecord(p.settings.monthlyExpense)]),
    snapshots: table('snapshots', p.snapshots.map(snapshotRecord)),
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

/** 문자열(과 숫자)만 담은 JSON 배열 칸이면 그 배열, 아니면 undefined. */
function jsonArray(v: unknown): unknown[] | undefined {
  try {
    const parsed: unknown = JSON.parse(text(v))
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

const isListItem = (x: unknown) => typeof x === 'string' || typeof x === 'number'

/** JSON 문자열 배열. 손으로 고쳐 배열이 아니게 된 칸은 통째로 한 항목으로 본다. */
function list(v: unknown): string[] {
  const value = text(v)
  if (!value.trim()) return []
  return jsonArray(value)?.filter(isListItem).map(String) ?? [value]
}

/** 값이 없는 선택 항목은 속성 자체를 만들지 않는다. */
function optional<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V }
}

export interface SheetIssue {
  tab: Tab
  /** 1부터 세는 시트 행 번호 */
  row: number
  reason: string
}

type Read<T extends Tab> = (column: Column<T>) => unknown

const isBlank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

const isBlankRow = (row: unknown[]) => row.every(isBlank)

/** 머리글이 있는 열의 수. 뒤쪽 선택 열의 머리글 칸이 비었으면 그 앞까지다. */
function headedWidth(tab: Tab, rows: unknown[][]): number {
  const columns: readonly string[] = COLUMNS[tab]
  let width = columns.length
  while (OPTIONAL[tab]?.includes(columns[width - 1]!) && isBlank(rows[0]?.[width - 1])) width -= 1
  return width
}

/** 아무것도 없는 탭이거나, 1행이 정해진 열 이름으로 시작한다. 뒤쪽 선택 열의 머리글 칸은 비어도 된다. */
function headerMatches(tab: Tab, rows: unknown[][]): boolean {
  const columns = COLUMNS[tab].slice(0, headedWidth(tab, rows))
  return rows.every(isBlankRow) || columns.every((column, i) => text(rows[0]?.[i]).trim() === column)
}

/** 해석한 항목을 다시 쓸 때 칸의 내용이 사라지거나 달라지는가 */
function isLost(tab: Tab, column: string, input: unknown, output: Cell): boolean {
  if (isBlank(input)) return false
  if (tab === 'schedules' && (column === 'todo' || column === 'refIds')) return !jsonArray(input)?.every(isListItem)
  if (tab === 'quotes' && (column === 'price' || column === 'name') && isPendingQuote(input)) return false
  return output === ''
}

/**
 * 머리글 아래의 행을 해석한다. 해석하지 못한 행(빈 행 포함)과 키가 겹치는 뒤쪽 행은 버리고,
 * 머리글이 다른 탭은 읽지 않는다. 버린 내용은 issues에 남긴다.
 */
function parse<T extends Tab, R>(
  rows: SheetRows,
  issues: SheetIssue[],
  tab: T,
  read: (cell: Read<T>) => R | undefined,
  keyOf: (item: R) => string,
  write: (item: R) => SheetRecord<T>,
): R[] {
  const all = rows[tab] ?? []
  // 머리글이 없는 열은 정해진 열 밖으로 본다.
  const columns: readonly Column<T>[] = COLUMNS[tab].slice(0, headedWidth(tab, all))
  const report = (row: number, reason: string) => issues.push({ tab, row, reason })
  if (!headerMatches(tab, all)) {
    report(1, '머리글이 달라 이 탭을 읽지 않았어요.')
    return []
  }
  const found = new Map<string, R>()
  all.forEach((row, index) => {
    const number = index + 1
    if (isBlankRow(row)) return
    if (!row.slice(columns.length).every(isBlank)) report(number, '정해진 열 밖에 값이 있어요.')
    if (index === 0) return
    const item = read((c) => row[columns.indexOf(c)])
    if (item === undefined) return report(number, '필수 값이 비었거나 올바르지 않아 읽지 않은 행이에요.')
    if (found.has(keyOf(item))) return report(number, '앞의 행과 겹쳐 읽지 않은 행이에요.')
    found.set(keyOf(item), item)
    const record = write(item)
    columns.forEach((c, i) => {
      if (isLost(tab, c, row[i], record[c] ?? '')) report(number, `${c} 칸의 값을 읽을 수 없어요.`)
    })
  })
  return [...found.values()]
}

const byId = (x: { id: string }) => x.id

function readOwner(cell: Read<'owners'>): Owner | undefined {
  const id = required(cell('id'))
  const name = required(cell('name'))
  return id && name ? { id, name, ...optional('email', required(cell('email'))) } : undefined
}

/** 손으로 고쳐 숫자가 된 국내 종목코드는 앞의 0을 되살린다. */
function readTicker(market: Market, v: unknown): string | undefined {
  if (typeof v === 'number' && market !== 'OVERSEAS') return Number.isInteger(v) && v >= 0 ? String(v).padStart(6, '0') : undefined
  return required(v)
}

function readTrade(v: unknown): TradeLink | undefined {
  try {
    return tradeLink(JSON.parse(text(v)))
  } catch {
    return undefined
  }
}

function readHome(v: unknown): HomeInfo | undefined {
  try {
    return homeInfo(JSON.parse(text(v)))
  } catch {
    return undefined
  }
}

function readAsset(cell: Read<'assets'>): Asset | undefined {
  const id = required(cell('id'))
  const ownerId = required(cell('ownerId'))
  const kindOf = category(cell('category'))
  if (!id || !ownerId || !kindOf) return undefined
  const base = {
    id,
    ownerId,
    name: text(cell('name')),
    kind: text(cell('kind')),
    memo: text(cell('memo')),
    ...optional('maturity', date(cell('maturity'))),
    ...optional('region', required(cell('region'))),
    ...optional('trade', readTrade(cell('trade'))),
    ...optional('home', readHome(cell('home'))),
  }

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

/** 시세 칸의 계산 전·오류 값(과 아직 계산되지 않은 식) */
function isPendingQuote(v: unknown): boolean {
  const value = text(v).trim()
  return /^[#=]/.test(value) || value === 'Loading...'
}

/** 조회된 종목명. 비었거나, 오류 값이거나, 계산 전이면 undefined. */
function quoteName(v: unknown): string | undefined {
  return isPendingQuote(v) ? undefined : required(v)
}

function readQuote(cell: Read<'quotes'>) {
  const id = required(cell('assetId'))
  if (!id) return undefined
  return { id, price: price(cell('price')), name: id === FX_KEY ? undefined : quoteName(cell('name')) }
}

type Quote = NonNullable<ReturnType<typeof readQuote>>

const quoteRecord = (q: Quote): SheetRecord<'quotes'> => ({ assetId: q.id, price: num(q.price), name: q.name })

function toQuotes(entries: Quote[]): Pick<Portfolio, 'quotes' | 'quoteNames' | 'fx'> {
  const stocks = entries.filter((e) => e.id !== FX_KEY)
  return {
    quotes: Object.fromEntries(stocks.flatMap((e) => (e.price === undefined ? [] : [[e.id, e.price]]))),
    quoteNames: Object.fromEntries(stocks.flatMap((e) => (e.name === undefined ? [] : [[e.id, e.name]]))),
    fx: entries.find((e) => e.id === FX_KEY)?.price ?? null,
  }
}

function scan(rows: SheetRows): { data: Omit<Portfolio, 'fetchedAt'>; issues: SheetIssue[] } {
  const issues: SheetIssue[] = []
  const data = {
    owners: parse(rows, issues, 'owners', readOwner, byId, ownerRecord),
    assets: parse(rows, issues, 'assets', readAsset, byId, assetRecord),
    loans: parse(rows, issues, 'loans', readLoan, byId, loanRecord),
    goals: parse(rows, issues, 'goals', readGoal, byId, goalRecord),
    schedules: parse(rows, issues, 'schedules', readSchedule, byId, scheduleRecord),
    checks: Object.fromEntries(parse(rows, issues, 'checks', readCheck, ([key]) => key, checkRecord)),
    settings: { monthlyExpense: parse(rows, issues, 'settings', readExpense, () => 'monthlyExpense', expenseRecord)[0] ?? 0 },
    snapshots: parse(rows, issues, 'snapshots', readSnapshot, (s) => s.month, snapshotRecord),
    ...toQuotes(parse(rows, issues, 'quotes', readQuote, byId, quoteRecord)),
  }
  return { data, issues }
}

/** 시트에서 읽은 행(머리글 포함)을 Portfolio로 바꾼다. 필수 값이 깨진 행은 건너뛰고, 틀린 선택 값은 없는 것으로 본다. */
export function fromRows(rows: SheetRows, fetchedAt: string): Portfolio {
  return { ...scan(rows).data, fetchedAt }
}

/** fromRows가 버리는 것: 다른 머리글, 읽지 않은 행, 읽을 수 없는 칸. 빈 칸과 조회 중이거나 오류인 시세는 문제가 아니다. */
export function findSheetIssues(rows: SheetRows): SheetIssue[] {
  return scan(rows).issues
}
