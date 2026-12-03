/**
 * Google 시트 저장소. 실제 자산 데이터를 덮어쓰므로, 확실하지 않으면 쓰지 않는다.
 *
 * apply는 최신 데이터를 다시 읽어 변경하고 바뀐 탭만 덮어쓴다. snapshots 탭은 Apps Script의 것이라 쓰지 않는다.
 * 사용자 데이터는 RAW 요청 하나로 먼저 쓰고, quotes 탭의 식은 그 뒤에 USER_ENTERED 요청으로 쓴다.
 * 식 쓰기만 실패하면 데이터는 저장된 것이므로 성공으로 보고, 다음 apply가 식을 다시 만든다.
 * 그동안 종목과 맞지 않는 식의 시세는 버린다.
 * 저장은 새로 쓴 식의 계산을 기다리지 않는다. 대신 quotesPending이 켜지고, 앱이 잠시 뒤 부르는 settle이
 * 쓰지 않고 다시 읽어(두 번까지) 새 시세를 채운다. 불러온 시트에 환율이 없을 때(방금 만든 시트)도 같다.
 *
 * lookupQuote는 데이터 탭을 건드리지 않고 숨긴 확인 탭(schema의 LOOKUP_TAB)에만 식을 잠깐 썼다가 지운다.
 */
import { applyMutation, type Mutation } from '../../domain/mutations'
import type { Market, Portfolio } from '../../domain/types'
import { cache } from '../cache'
import { PermissionError, SheetDataError, type QuoteLookup, type Repository } from '../repository'
import { createGoogleApi, type Rows } from './api'
import type { TokenProvider } from './auth'
import { findSheetIssues, fromRows, lookupRow, quoteRows, readLookup, TABS, toRows, type SheetIssue, type Tab } from './schema'

/** 앱이 RAW로 쓰는 탭 */
const DATA_TABS = TABS.filter((tab) => tab !== 'snapshots' && tab !== 'quotes')

/** 식까지 읽는 탭 */
const FORMULA_TABS = [...DATA_TABS, 'quotes'] as const

/** 명의가 쓰이는지 확인하는 데 필요한 탭. 읽지 못한 행이 있으면 지워도 되는지 알 수 없다. */
const OWNER_USERS: readonly Tab[] = ['assets', 'loans', 'goals', 'schedules']

const normalizeFormula = (v: unknown) => String(v ?? '').replace(/\s/g, '').toUpperCase()

/** quotes 탭을 비교할 수 있는 글로. 끝의 빈 행은 없는 것으로 본다. */
function quoteTable(rows: Rows): string {
  const lines = rows.map((row) => [0, 1, 2].map((i) => normalizeFormula(row[i])))
  while (lines.length > 0 && lines[lines.length - 1]!.every((c) => c === '')) lines.pop()
  return JSON.stringify(lines)
}

/** 시트의 식이 지금의 종목을 조회하는 시세만 남긴다. */
function trustedQuotes(p: Portfolio, formulas: Rows): Pick<Portfolio, 'quotes' | 'quoteNames'> {
  const inSheet = new Map<string, string>()
  for (const row of formulas) {
    const id = String(row[0] ?? '')
    if (!inSheet.has(id)) inSheet.set(id, normalizeFormula(row[1]))
  }
  const current = new Set(quoteRows(p.assets).flatMap(([id, price]) => (inSheet.get(id!) === normalizeFormula(price) ? [id!] : [])))
  const keep = <V>(record: Record<string, V>) => Object.fromEntries(Object.entries(record).filter(([id]) => current.has(id)))
  return { quotes: keep(p.quotes), quoteNames: keep(p.quoteNames) }
}

/** 빈 값과 없는 값을 같게 보고 키 순서를 무시한 글 */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join()}]`
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined && v !== '')
      .sort(([a], [b]) => (a < b ? -1 : 1))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join()}}`
  }
  return typeof value === 'number' ? String(value) : JSON.stringify(value)
}

/** 새 행이 지금 시트보다 짧으면 남는 행을 빈 값으로 덮는다. */
function padded(rows: Rows, length: number): Rows {
  const blank = () => rows[0]!.map(() => '')
  return [...rows, ...Array.from({ length: Math.max(0, length - rows.length) }, blank)]
}

/**
 * 손으로 넣은 식이 있는 칸. 다시 쓰면 식이 계산값으로 바뀐다.
 * RAW로 저장한 '='로 시작하는 글은 두 방식으로 똑같이 읽히므로 식이 아니다.
 */
function typedFormulas(tab: Tab, values: Rows, formulas: Rows): SheetIssue[] {
  return formulas.flatMap((row, r) =>
    row.some((cell, c) => typeof cell === 'string' && cell.startsWith('=') && cell !== values[r]?.[c])
      ? [{ tab, row: r + 1, reason: '직접 넣은 식이 있어요.' }]
      : [],
  )
}

const refusal = ({ tab, row, reason }: SheetIssue) =>
  new SheetDataError(`시트의 ${tab} 탭 ${row}행을 확인해 주세요. ${reason} 내용이 지워지지 않게 저장하지 않았어요.`, tab, row)

/** 쓴 값을 다시 읽었을 때 달라지는 항목이 있으면 쓰지 않는다. */
function assertSurvivesReload(next: Portfolio, rows: ReturnType<typeof toRows>, changed: readonly Exclude<Tab, 'snapshots' | 'quotes'>[]) {
  const reread = fromRows(rows, next.fetchedAt)
  for (const tab of changed) {
    if (canonical(reread[tab]) !== canonical(next[tab])) {
      throw new SheetDataError(`입력한 값 중에 시트에 저장할 수 없는 것이 있어 저장하지 않았어요(${tab}).`, tab)
    }
  }
}

/** 시세 식이 계산되기를 기다리며 다시 읽기 전에 쉬는 시간(ms) */
const LOOKUP_DELAYS = [500, 1000, 1500]

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** 새 시세 식을 쓴 뒤 계산을 기다리며 다시 읽는 최대 횟수(처음 한 번과 다시 한 번) */
const SETTLE_READS = 2

/** 환율과 식이 있는 모든 종목의 시세가 있다. */
const hasAllQuotes = (p: Portfolio) => p.fx !== null && quoteRows(p.assets).every(([id]) => p.quotes[id!] !== undefined)

/** 비었거나 지우지 못하고 남은 시세 식. 그 밖의 내용이 있는 칸에는 쓰지 않는다. */
const isReusable = (row: unknown[]) =>
  row.every((cell) => {
    const value = String(cell ?? '')
    return value === '' || value.startsWith('=IFERROR(GOOGLEFINANCE(') || value.startsWith('q:')
  })

export function createSheetsRepository(
  sheetId: string,
  tokens: TokenProvider,
  fetchFn: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = sleep,
): Repository {
  const api = createGoogleApi(sheetId, tokens, fetchFn)
  /** 로그아웃이나 시트 바꾸기로 보관본을 지우면, 그 전에 만든 저장소는 보관본을 다시 쓰지 않는다. */
  const since = cache.epoch()
  let queue: Promise<unknown> = Promise.resolve()
  /** 끝나지 않은 작업의 수 */
  let waiting = 0
  /** 새로 쓴 시세 식(새 시트면 환율 식)의 계산을 기다리며 settle이 더 읽을 횟수 */
  let settleReads = 0

  async function read() {
    const [rows, formulas] = await Promise.all([api.readValues(), api.readFormulas(FORMULA_TABS)])
    const data = fromRows(rows, new Date().toISOString())
    return { rows, formulas, data: { ...data, ...trustedQuotes(data, formulas.quotes) } }
  }

  const role = async () => ((await api.canEdit()) ? 'editor' : 'viewer')

  async function save(m: Mutation): Promise<Portfolio> {
    if ((await role()) !== 'editor') throw new PermissionError('보기 전용 계정이라 저장할 수 없어요.')
    const { rows, formulas, data: before } = await read()
    const next = applyMutation(before, m)
    const oldRows = toRows(before)
    const newRows = toRows(next)
    const changed = DATA_TABS.filter((tab) => JSON.stringify(oldRows[tab]) !== JSON.stringify(newRows[tab]))

    const issues = findSheetIssues(rows)
    const guarded: readonly Tab[] = m.type === 'delete' && m.target === 'owner' ? [...changed, ...OWNER_USERS] : changed
    const issue = issues.find((i) => guarded.includes(i.tab)) ?? changed.flatMap((tab) => typedFormulas(tab, rows[tab], formulas[tab]))[0]
    if (issue) throw refusal(issue)
    assertSurvivesReload(next, newRows, changed)

    // 종목을 다 읽지 못했으면 식을 다시 만들지 않는다.
    const quotesDue =
      !issues.some((i) => i.tab === 'assets') &&
      (JSON.stringify(quoteRows(before.assets)) !== JSON.stringify(quoteRows(next.assets)) ||
        quoteTable(formulas.quotes) !== quoteTable(newRows.quotes))

    if (changed.length > 0) {
      await api.write(
        'RAW',
        changed.map((tab) => ({ tab, values: padded(newRows[tab], rows[tab].length) })),
      )
    }
    let wroteQuotes = false
    if (quotesDue) {
      const length = Math.max(rows.quotes.length, formulas.quotes.length)
      wroteQuotes = await api.write('USER_ENTERED', [{ tab: 'quotes', values: padded(newRows.quotes, length) }]).then(
        () => true,
        () => false,
      )
    }

    // 방금 쓴 식의 시세는 아직 믿을 수 없으므로 settle이 잠시 뒤 다시 읽는다.
    const saved = { ...next, ...trustedQuotes(next, formulas.quotes), fetchedAt: new Date().toISOString() }
    if (wroteQuotes && !hasAllQuotes(saved)) settleReads = SETTLE_READS
    cache.write(sheetId, saved, since)
    return saved
  }

  async function settle(): Promise<Portfolio | null> {
    if (settleReads === 0) return null
    settleReads -= 1
    const { data } = await read()
    if (hasAllQuotes(data)) settleReads = 0
    cache.write(sheetId, data, since)
    return data
  }

  /** 읽고 쓰는 사이에 다른 저장이 끼거나 앞선 불러오기가 캐시를 되돌리지 않게 하나씩 실행한다. */
  function inOrder<T>(task: () => Promise<T>): Promise<T> {
    waiting += 1
    const result = queue.then(task).finally(() => (waiting -= 1))
    queue = result.catch(() => {})
    return result
  }

  async function lookup(market: Market, ticker: string): Promise<QuoteLookup> {
    const nothing: QuoteLookup = { price: null, name: null }
    const row = lookupRow(market, ticker)
    if (!row || (await role()) !== 'editor') return nothing
    let held = await api.readScratch('FORMULA')
    if (held === null) {
      await api.addScratch()
      held = []
    }
    if (!isReusable(held)) return nothing
    try {
      await api.writeScratch('USER_ENTERED', row)
      let found = nothing
      for (let attempt = 0; ; attempt += 1) {
        const values = (await api.readScratch('UNFORMATTED_VALUE')) ?? []
        // 다른 기기가 그사이 다른 종목을 썼으면 그 값은 쓰지 않는다.
        if (values[2] !== row[2]) return nothing
        found = readLookup(values)
        const delay = LOOKUP_DELAYS[attempt]
        // 저장이나 불러오기가 기다리면 더 붙잡지 않는다.
        if ((found.price !== null && found.name !== null) || delay === undefined || waiting > 1) return found
        await wait(delay)
      }
    } finally {
      await api.writeScratch('RAW', ['', '', '']).catch(() => {})
    }
  }

  return {
    role,
    load: () =>
      inOrder(async () => {
        const { data } = await read()
        // 방금 만든 시트는 환율 식이 아직 계산 중일 수 있다.
        if (data.fx === null) settleReads = SETTLE_READS
        cache.write(sheetId, data, since)
        return data
      }),
    apply: (m) => inOrder(() => save(m)),
    quotesPending: () => settleReads > 0,
    settle: () => inOrder(settle),
    lookupQuote: (market, ticker) => inOrder(() => lookup(market, ticker)).catch(() => ({ price: null, name: null })),
  }
}
