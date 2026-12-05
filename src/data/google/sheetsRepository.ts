/**
 * Google 시트 저장소. 실제 자산 데이터를 덮어쓰므로, 확실하지 않으면 쓰지 않는다.
 *
 * apply는 시트를 잠근 뒤(lock.ts) 최신 데이터를 다시 읽어 변경하고, 바뀐 탭만 덮어쓴다.
 * snapshots 탭은 apply가 쓰지 않고 record만 쓴다.
 * 바뀐 탭(필요하면 quotes 탭의 식까지)과 잠금 해제는 spreadsheets.batchUpdate 한 요청이다. 그사이 잠금을 넘겨받은
 * 사람이 있으면 내 잠금 탭이 없어 요청 전체가 실패하므로, 남의 저장을 조용히 덮어쓰지 않는다(BusyError).
 * 글은 모두 문자열 값으로 쓰고 식은 quotes 탭의 식만 식으로 쓴다(cells.ts). 종목과 맞지 않는 식의 시세는 버린다.
 * 쓸 것이 없거나, 거절하거나, 실패해도 잠금을 푼다. 풀지 못했으면 다음 저장이 먼저 지운다.
 * 저장은 새로 쓴 식의 계산을 기다리지 않는다. 대신 quotesPending이 켜지고, 앱이 잠시 뒤 부르는 settle이
 * 쓰지 않고 다시 읽어(두 번까지) 새 시세를 채운다. 불러온 시트에 환율이 없을 때(방금 만든 시트)도 같다.
 *
 * record는 이번 달 순자산을 snapshots 탭에만 적는다. 마지막으로 읽은 데이터에 적을 것이 없으면 요청하지 않고,
 * 있으면 잠근 뒤(기다리지 않는다) 다시 읽어 확실할 때만 쓴다. 실패는 알리지 않는다. 앞선 불러오기·저장 뒤에 하고 뒤의
 * 불러오기·저장은 record를 기다리지만, lookupQuote는 record를 기다리지 않고 record 때문에 조회를 줄이지도 않는다.
 *
 * lookupQuote는 데이터 탭을 건드리지 않고 숨긴 확인 탭(schema의 LOOKUP_TAB)에만 식을 잠깐 썼다가 지운다.
 */
import { applyMutation, type Mutation } from '../../domain/mutations'
import { monthlyRecord } from '../../domain/record'
import type { Market, Portfolio } from '../../domain/types'
import { cache } from '../cache'
import { BusyError, PermissionError, SheetDataError, type QuoteLookup, type Repository } from '../repository'
import { BatchRejectedError, createGoogleApi, type Rows, type SheetProperties } from './api'
import type { TokenProvider } from './auth'
import { updateCellsRequest } from './cells'
import { acquireLock, LOCK_RETRY_MS, releaseRequest } from './lock'
import { findSheetIssues, fromRows, lookupRow, quoteRows, readLookup, TABS, toRows, type SheetIssue, type Tab } from './schema'

/** 앱이 글과 수로 쓰는 탭 */
const DATA_TABS = TABS.filter((tab) => tab !== 'snapshots' && tab !== 'quotes')

/** 식까지 읽는 탭 */
const FORMULA_TABS = [...DATA_TABS, 'quotes'] as const

/** 명의가 쓰이는지 확인하는 데 필요한 탭. 읽지 못한 행이 있으면 지워도 되는지 알 수 없다. */
const OWNER_USERS: readonly Tab[] = ['assets', 'loans', 'goals', 'schedules']

/** 월별 기록의 바탕이 되거나 그것을 담는 탭. 읽지 못한 것이 있으면 기록하지 않는다. */
const RECORD_TABS: readonly Tab[] = ['assets', 'loans', 'snapshots']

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
 * 글로 저장한 '='로 시작하는 글은 두 방식으로 똑같이 읽히므로 식이 아니다.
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

/** 격자가 모자란 만큼 행과 열을 늘리는 요청 */
function growRequests({ sheetId, rowCount, columnCount }: SheetProperties, values: Rows): object[] {
  const rows = values.length - rowCount
  const columns = Math.max(0, ...values.map((row) => row.length)) - columnCount
  return [
    ...(rows > 0 ? [{ appendDimension: { sheetId, dimension: 'ROWS', length: rows } }] : []),
    ...(columns > 0 ? [{ appendDimension: { sheetId, dimension: 'COLUMNS', length: columns } }] : []),
  ]
}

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
  now: () => number = Date.now,
): Repository {
  const api = createGoogleApi(sheetId, tokens, fetchFn)
  /** 로그아웃이나 시트 바꾸기로 보관본을 지우면, 그 전에 만든 저장소는 보관본을 다시 쓰지 않는다. */
  const since = cache.epoch()
  let queue: Promise<unknown> = Promise.resolve()
  /** 끝나지 않은 작업의 수. record는 세지 않는다. */
  let waiting = 0
  /** 데이터 탭을 읽거나 쓰는 작업(불러오기, 저장, settle, record) 중 마지막 것이 끝나는 때 */
  let dataQueue: Promise<unknown> = Promise.resolve()
  /** 새로 쓴 시세 식(새 시트면 환율 식)의 계산을 기다리며 settle이 더 읽을 횟수 */
  let settleReads = 0
  /** 풀지 못했을 수 있는 내 잠금 탭. 다음 저장이 먼저 지운다. */
  let leftover: number | null = null
  /** 마지막으로 읽거나 저장한 데이터. record가 적을 것이 있는지 요청 없이 가린다. */
  let last: Portfolio | null = null

  async function read(formulaTabs: readonly Tab[] = FORMULA_TABS) {
    const [rows, formulas] = await Promise.all([api.readValues(), api.readFormulas(formulaTabs)])
    const parsed = fromRows(rows, new Date().toISOString())
    const data = { ...parsed, ...trustedQuotes(parsed, formulas.quotes) }
    last = data
    return { rows, formulas, data }
  }

  const role = async () => ((await api.canEdit()) ? 'editor' : 'viewer')

  /** 잠근 채로 work를 한다. work가 쓰는 요청으로 잠금까지 풀었으면(wrote) 두고, 아니면 여기서 푼다. */
  async function locked<T extends { wrote: boolean }>(retries: readonly number[], work: (lockId: number) => Promise<T>): Promise<T> {
    if (leftover !== null) {
      const stale = leftover
      leftover = null
      await api.batch([releaseRequest(stale)]).catch(() => {})
    }
    const lock = await acquireLock(api, { now, wait, retries })
    let released = false
    try {
      const result = await work(lock.sheetId)
      released = result.wrote
      return result
    } finally {
      if (!released) {
        await api.batch([releaseRequest(lock.sheetId)]).catch((error) => {
          // 400이면 이미 없는 잠금이다. 그 밖은 보내지 못했을 수 있다.
          if (!(error instanceof BatchRejectedError)) leftover = lock.sheetId
        })
      }
    }
  }

  async function save(m: Mutation): Promise<Portfolio> {
    if ((await role()) !== 'editor') throw new PermissionError('보기 전용 계정이라 저장할 수 없어요.')
    return (await locked(LOCK_RETRY_MS, (lockId) => writeLocked(m, lockId))).saved
  }

  /** 잠근 채로 다시 읽고 바꿔 쓴다. 썼으면(wrote) 같은 요청이 잠금도 풀었다. 아니면 푸는 것은 부른 쪽의 몫이다. */
  async function writeLocked(m: Mutation, lockId: number): Promise<{ saved: Portfolio; wrote: boolean }> {
    const [{ rows, formulas, data: before }, grid] = await Promise.all([read(), api.sheets()])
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

    // 줄어든 행은 빈 값으로 덮는다.
    const tabs: { tab: Tab; values: Rows }[] = [
      ...changed.map((tab) => ({ tab, values: padded(newRows[tab], rows[tab].length) })),
      ...(quotesDue ? [{ tab: 'quotes' as const, values: padded(newRows.quotes, Math.max(rows.quotes.length, formulas.quotes.length)) }] : []),
    ]
    if (tabs.length > 0) {
      const props = tabs.map(({ tab }) => {
        const found = grid.find((s) => s.title === tab)
        if (!found) throw new SheetDataError('시트의 구성이 앱과 달라 저장하지 않았어요. 탭을 지우거나 이름을 바꿨는지 확인해 주세요.', tab)
        return found
      })
      const requests = [
        ...tabs.flatMap(({ values }, i) => growRequests(props[i]!, values)),
        ...tabs.map(({ tab, values }, i) => updateCellsRequest(props[i]!.sheetId, tab, values)),
        releaseRequest(lockId),
      ]
      try {
        await api.batch(requests)
      } catch (error) {
        // 내 잠금 탭이 없어 거절됐으면 그사이 누군가 잠금을 넘겨받아 저장했다.
        if (error instanceof BatchRejectedError) {
          const current = await api.sheets().catch(() => null)
          if (current && !current.some((s) => s.sheetId === lockId)) throw new BusyError()
        }
        throw error
      }
    }

    // 방금 쓴 식의 시세는 아직 믿을 수 없으므로 settle이 잠시 뒤 다시 읽는다.
    const saved = { ...next, ...trustedQuotes(next, formulas.quotes), fetchedAt: new Date().toISOString() }
    if (quotesDue && !hasAllQuotes(saved)) settleReads = SETTLE_READS
    last = saved
    cache.write(sheetId, saved, since)
    return { saved, wrote: tabs.length > 0 }
  }

  async function settle(): Promise<Portfolio | null> {
    if (settleReads === 0) return null
    settleReads -= 1
    const { data } = await read()
    if (hasAllQuotes(data)) settleReads = 0
    cache.write(sheetId, data, since)
    return data
  }

  /** 마지막으로 읽은 데이터에 기록할 것이 있다. 로그아웃이나 시트 바꾸기 뒤에는 쓰지 않는다. */
  const recordDue = () => cache.epoch() === since && last !== null && monthlyRecord(last, new Date(now())) !== null

  async function record(): Promise<Portfolio | null> {
    // 기다리는 동안 달라졌을 수 있어 다시 본다.
    if (!recordDue() || (await role()) !== 'editor') return null
    return (await locked([], recordLocked)).recorded
  }

  /** 잠근 채로 다시 읽어 snapshots 탭만 쓴다. */
  async function recordLocked(lockId: number): Promise<{ recorded: Portfolio | null; wrote: boolean }> {
    const skip = { recorded: null, wrote: false }
    const [{ rows, formulas, data }, grid] = await Promise.all([read(TABS), api.sheets()])
    const entry = monthlyRecord(data, new Date(now()))
    const sheet = grid.find((s) => s.title === 'snapshots')
    if (!entry || !sheet || cache.epoch() !== since) return skip
    if (findSheetIssues(rows).some((i) => RECORD_TABS.includes(i.tab))) return skip
    if (typedFormulas('snapshots', rows.snapshots, formulas.snapshots).length > 0) return skip

    const had = data.snapshots.some((s) => s.month === entry.month)
    const snapshots = had ? data.snapshots.map((s) => (s.month === entry.month ? entry : s)) : [...data.snapshots, entry]
    const next = { ...data, snapshots }
    const values = padded(toRows(next).snapshots, rows.snapshots.length)
    await api.batch([...growRequests(sheet, values), updateCellsRequest(sheet.sheetId, 'snapshots', values), releaseRequest(lockId)])
    last = next
    cache.write(sheetId, next, since)
    return { recorded: next, wrote: true }
  }

  /** 읽고 쓰는 사이에 다른 저장이 끼거나 앞선 불러오기가 캐시를 되돌리지 않게 하나씩 실행한다. */
  function inOrder<T>(task: () => Promise<T>): Promise<T> {
    waiting += 1
    const result = queue.then(task).finally(() => (waiting -= 1))
    queue = result.catch(() => {})
    return result
  }

  /** 불러오기·저장·settle. 앞선 record가 끝난 뒤 시작해 내 잠금과 부딪히지 않는다. */
  function dataInOrder<T>(task: () => Promise<T>): Promise<T> {
    const earlier = dataQueue
    const result = inOrder(() => earlier.then(task))
    dataQueue = result.catch(() => {})
    return result
  }

  /**
   * 적을 것이 없으면 아무 줄에도 서지 않는다. 있으면 데이터 작업 뒤에만 서서, 시세 확인(lookup)이 기다리는 작업으로
   * 여겨 조회를 일찍 끝내지 않고, record도 조회를 기다려 뒤의 저장을 붙잡지 않는다.
   */
  function recordInOrder(): Promise<Portfolio | null> {
    if (!recordDue()) return Promise.resolve(null)
    const result = dataQueue.then(record).catch(() => null)
    dataQueue = result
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
    isOwner: () => api.ownedByMe(),
    me: () => api.me(),
    load: () =>
      dataInOrder(async () => {
        const { data } = await read()
        // 방금 만든 시트는 환율 식이 아직 계산 중일 수 있다.
        if (data.fx === null) settleReads = SETTLE_READS
        cache.write(sheetId, data, since)
        return data
      }),
    apply: (m) => dataInOrder(() => save(m)),
    quotesPending: () => settleReads > 0,
    settle: () => dataInOrder(settle),
    record: recordInOrder,
    lookupQuote: (market, ticker) => inOrder(() => lookup(market, ticker)).catch(() => ({ price: null, name: null })),
  }
}
