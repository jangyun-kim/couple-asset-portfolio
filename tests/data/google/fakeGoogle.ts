/** Sheets·Drive API 중 저장소가 쓰는 부분만 흉내 내는 가짜. 데이터는 모두 가짜다. */
import type { TokenProvider } from '../../../src/data/google/auth'
import { TABS, toRows, type Tab } from '../../../src/data/google/schema'
import type { Portfolio } from '../../../src/domain/types'

export const SHEET_ID = 'fake-sheet-id'
export const TOKEN = 'fake-token'

/** spreadsheets.batchUpdate의 요청 하나 */
export type SheetRequest = Record<string, any>

export interface Call {
  method: string
  url: URL
  /** 요청에 따라 values:batchUpdate의 valueInputOption·data, 또는 batchUpdate의 requests만 있다. */
  body?: { valueInputOption: string; data: { range: string; values: unknown[][] }[]; requests: SheetRequest[] }
  authorization: string | undefined
}

export interface FakeFile {
  id: string
  name: string
  modifiedTime: string
  tabs: readonly string[]
}

/** 이 앱의 구성을 가진 스프레드시트 */
export const portfolioFile = (id: string, modifiedTime = '2026-11-30T05:00:00.000Z', name = '우리 자산'): FakeFile => ({
  id,
  name,
  modifiedTime,
  tabs: TABS,
})

export const CREATED_ID = 'fake-created-sheet-id'

interface CreatedSheet {
  properties: { title: string }
  data: { rowData: { values: { userEnteredValue?: Record<string, unknown> }[] }[] }[]
}

type Reply = number | 'offline' | 'garbage'

const blank = (v: unknown) => v === undefined || v === null || v === ''

/** Sheets처럼 끝의 빈 칸과 빈 행을 지운다 */
function trim(rows: unknown[][]): unknown[][] {
  const result = rows.map((row) => {
    const cells = [...row]
    while (cells.length > 0 && blank(cells[cells.length - 1])) cells.pop()
    return cells
  })
  while (result.length > 0 && result[result.length - 1]!.length === 0) result.pop()
  return result
}

/** 시세를 미리 확인할 때 쓰는 탭. TABS에 없으며 처음에는 시트에 없다. */
export const SCRATCH = 'app_lookup'

/** 저장하는 동안 있는 잠금 탭 */
export const LOCK = 'app_lock'

export const PRICES: Record<string, number> = {
  'CURRENCY:USDKRW': 1400,
  'KRX:005930': 75_000,
  'KRX:102110': 40_000,
  AAPL: 250,
  VOO: 600,
  'KRX:000660': 190_000,
}

/** 시트에 손으로 넣은 식. FORMULA로 읽으면 식, 그 밖에는 계산값이 보인다. */
export const typedFormula = (formula: string, value: unknown) => ({ formula, value })

const isTyped = (cell: unknown): cell is ReturnType<typeof typedFormula> => typeof cell === 'object' && cell !== null && 'formula' in cell

const asFormula = (cell: unknown) => (isTyped(cell) ? cell.formula : cell)

function evaluate(cell: unknown): unknown {
  if (isTyped(cell)) return cell.value
  const match = typeof cell === 'string' ? /^=IFERROR\(GOOGLEFINANCE\("([^"]+)"(?:,"(\w+)")?\)/.exec(cell) : null
  if (!match) return cell
  const price = PRICES[match[1]!]
  if (price === undefined) return ''
  return match[2] === 'name' ? `이름 ${match[1]}` : price
}

/** 탭의 속성. Sheets의 새 탭은 1000행 26열이다. */
export interface Grid {
  sheetId: number
  hidden: boolean
  rowCount: number
  columnCount: number
  /** 차트·그림만 있는 탭. Sheets는 gridProperties를 주지 않고, 칸을 쓰거나 늘릴 수 없다. */
  object?: boolean
}

type Kind = 'list' | 'meta' | 'sheets' | 'create' | 'invite' | 'role' | 'owned' | 'about' | 'read' | 'raw' | 'formula' | 'add' | 'lock' | 'commit' | 'release'

/** batchUpdate 요청의 종류: 데이터를 쓰면 commit, 잠금 탭을 더하면 lock, 탭 지우기만이면 release, 그 밖은 add */
function batchKind(requests: SheetRequest[], held: Set<number>): Kind {
  const lockIds = new Set([...held, ...requests.flatMap((r) => (r.addSheet?.properties?.title === LOCK ? [r.addSheet.properties.sheetId] : []))])
  if (requests.some((r) => r.appendDimension || (r.updateCells && !lockIds.has(r.updateCells.start?.sheetId)))) return 'commit'
  if (requests.some((r) => r.addSheet?.properties?.title === LOCK)) return 'lock'
  if (requests.length > 0 && requests.every((r) => r.deleteSheet)) return 'release'
  return 'add'
}

/** 칸의 userEnteredValue를 가짜 시트의 값으로. 식은 글로 남겨 읽을 때 계산한다. */
const decode = (cell: { userEnteredValue?: Record<string, unknown> } | undefined) => Object.values(cell?.userEnteredValue ?? {})[0] ?? ''

export function fakeGoogle(seed: Portfolio) {
  const sheet = structuredClone(toRows(seed)) as Record<Tab, unknown[][]> & { [SCRATCH]?: unknown[][]; [LOCK]?: unknown[][] }
  const tabs = sheet as unknown as Record<string, unknown[][] | undefined>
  const grids = new Map<string, Grid>()
  let nextSheetId = 100
  const added: { title: string; hidden?: boolean }[] = []
  /** 실제로 칸이 써진 탭(잠금 탭 제외), 쓴 순서대로 */
  const log: string[] = []
  const invited: unknown[] = []
  const calls: Call[] = []
  const state = {
    canEdit: true as boolean | undefined,
    ownedByMe: true as boolean | undefined,
    /** 로그인한 계정의 이메일. 없으면 Drive가 알려주지 않는다. */
    email: undefined as string | undefined,
    /** 초대 응답의 role. 없으면 요청한 role, null이면 role 없이 답한다. */
    invitedRole: undefined as string | null | undefined,
    /** 요청 종류별로 정상 응답 대신 돌려줄 것 */
    fail: {} as Partial<Record<Kind, Reply>>,
    /** 요청 종류별로, 그 요청을 처리하기 전에 한 번 기다릴 일 */
    before: {} as Partial<Record<Kind, () => Promise<unknown>>>,
    /** Drive 파일 목록에 보일 스프레드시트 */
    files: [] as FakeFile[],
    /** 파일 목록 한 쪽의 크기 */
    pageSize: 100,
    /** 시세 확인 탭을 값으로 읽을 때 계산 중으로 답할 횟수 */
    loading: 0,
  }

  const titles = () => Object.keys(tabs).filter((title) => tabs[title] !== undefined)

  /** 탭의 속성. 테스트가 직접 넣은 탭도 처음 볼 때 속성이 생긴다. */
  function grid(title: string): Grid | undefined {
    const rows = tabs[title]
    if (!rows) {
      grids.delete(title)
      return undefined
    }
    let found = grids.get(title)
    if (!found) {
      found = {
        sheetId: nextSheetId++,
        hidden: title === SCRATCH || title === LOCK,
        rowCount: Math.max(1000, rows.length),
        columnCount: Math.max(26, ...rows.map((r) => r.length)),
      }
      grids.set(title, found)
    }
    return found
  }

  const current = () => new Map(titles().map((title) => [title, { ...grid(title)! }]))

  /**
   * 요청들을 차례로 적용한다. Sheets처럼 하나라도 틀리면(같은 제목의 탭 추가, 없는 sheetId, 격자 밖 쓰기)
   * 아무것도 바꾸지 않고 false. 먼저 속성만으로 모두 확인한 뒤 칸을 바꾼다.
   */
  function batch(requests: SheetRequest[]): boolean {
    const plan = current()
    const titleOf = (sheetId: unknown) => [...plan].find(([, g]) => g.sheetId === sheetId)?.[0]
    const steps: (() => void)[] = []
    for (const r of requests) {
      if (r.addSheet) {
        const { title, sheetId, hidden } = r.addSheet.properties ?? {}
        if (typeof title !== 'string' || plan.has(title) || (sheetId !== undefined && titleOf(sheetId) !== undefined)) return false
        if (sheetId !== undefined && !(Number.isInteger(sheetId) && sheetId > 0 && sheetId <= 0x7fffffff)) return false
        const made: Grid = { sheetId: sheetId ?? nextSheetId++, hidden: hidden === true, rowCount: 1000, columnCount: 26 }
        plan.set(title, made)
        steps.push(() => {
          tabs[title] = []
          grids.set(title, { ...made })
          added.push({ title, hidden })
        })
      } else if (r.deleteSheet) {
        const title = titleOf(r.deleteSheet.sheetId)
        if (title === undefined) return false
        plan.delete(title)
        steps.push(() => {
          delete tabs[title]
          grids.delete(title)
        })
      } else if (r.appendDimension) {
        const { sheetId, dimension, length } = r.appendDimension
        const title = titleOf(sheetId)
        if (title === undefined || !(Number.isInteger(length) && length > 0) || (dimension !== 'ROWS' && dimension !== 'COLUMNS')) return false
        const g = plan.get(title)!
        if (g.object) return false
        if (dimension === 'ROWS') g.rowCount += length
        else g.columnCount += length
        const next = { ...g }
        steps.push(() => grids.set(title, next))
      } else if (r.updateCells) {
        const { start, rows, fields } = r.updateCells
        const title = titleOf(start?.sheetId)
        if (title === undefined || fields !== 'userEnteredValue' || !Array.isArray(rows)) return false
        const g = plan.get(title)!
        if (g.object) return false
        const top = start.rowIndex ?? 0
        const left = start.columnIndex ?? 0
        const width = Math.max(0, ...rows.map((row: { values?: unknown[] }) => row.values?.length ?? 0))
        if (top + rows.length > g.rowCount || left + width > g.columnCount) return false
        steps.push(() => {
          const target = tabs[title]!
          rows.forEach((row: { values?: { userEnteredValue?: Record<string, unknown> }[] }, i: number) => {
            const cells = [...(target[top + i] ?? [])]
            ;(row.values ?? []).forEach((cell, j) => (cells[left + j] = decode(cell)))
            target[top + i] = cells
          })
          if (title !== LOCK) log.push(title)
        })
      } else {
        return false
      }
    }
    steps.forEach((step) => step())
    return true
  }

  const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const method = init.method ?? 'GET'
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, url, body, authorization: (init.headers as Record<string, string> | undefined)?.Authorization })

    const batching = url.pathname.endsWith(':batchUpdate') && !url.pathname.endsWith('values:batchUpdate')
    const lockIds = new Set([grid(LOCK)?.sheetId].filter((id) => id !== undefined))
    const kind: Kind = method === 'GET' && url.pathname === '/drive/v3/files'
      ? 'list'
      : method === 'GET' && /^\/v4\/spreadsheets\/[^/:]+$/.test(url.pathname)
      ? (url.searchParams.get('fields') ?? '').includes('sheetId') ? 'sheets' : 'meta'
      : url.pathname === '/v4/spreadsheets'
      ? 'create'
      : url.pathname.endsWith('/permissions')
      ? 'invite'
      : batching
      ? batchKind(body.requests ?? [], lockIds)
      : url.pathname === '/drive/v3/about'
      ? 'about'
      : url.hostname === 'www.googleapis.com'
      ? url.searchParams.get('fields') === 'ownedByMe' ? 'owned' : 'role'
      : method === 'GET' ? 'read' : body.valueInputOption === 'RAW' ? 'raw' : 'formula'
    const before = state.before[kind]
    if (before) {
      delete state.before[kind]
      await before()
    }
    const failure = state.fail[kind]
    if (failure === 'offline') throw new TypeError('Failed to fetch')
    if (failure === 'garbage') return new Response('<html>', { status: 200 })
    if (failure !== undefined) return respond(failure, { error: { code: failure } })

    if (kind === 'list') {
      const from = Number(url.searchParams.get('pageToken') ?? 0)
      const to = from + state.pageSize
      const files = state.files.slice(from, to).map(({ id, name, modifiedTime }) => ({ id, name, modifiedTime }))
      return respond(200, { files, ...(to < state.files.length ? { nextPageToken: String(to) } : {}) })
    }
    if (kind === 'meta') {
      const file = state.files.find((f) => url.pathname.endsWith(`/${f.id}`))
      return file ? respond(200, { sheets: file.tabs.map((title) => ({ properties: { title } })) }) : respond(404, {})
    }
    if (kind === 'sheets') {
      return respond(200, {
        sheets: titles().map((title) => {
          const { sheetId, hidden, rowCount, columnCount, object } = grid(title)!
          const size = object ? {} : { gridProperties: { rowCount, columnCount } }
          return { properties: { sheetId, title, ...(hidden ? { hidden } : {}), ...size } }
        }),
      })
    }
    if (kind === 'invite') {
      invited.push(body)
      const role = state.invitedRole === undefined ? body.role : state.invitedRole
      return respond(200, role === null ? { id: 'permission-1' } : { id: 'permission-1', role })
    }
    if (kind === 'create') {
      // 만든 파일의 칸을 그대로 시트로 삼는다.
      for (const tab of TABS) delete (sheet as Partial<typeof sheet>)[tab]
      for (const { properties, data } of (body as unknown as { sheets: CreatedSheet[] }).sheets) {
        sheet[properties.title as Tab] = data[0]!.rowData.map((row) => row.values.map(decode))
      }
      return respond(200, { spreadsheetId: CREATED_ID })
    }
    if (kind === 'role') return respond(200, state.canEdit === undefined ? {} : { capabilities: { canEdit: state.canEdit } })
    if (kind === 'owned') return respond(200, state.ownedByMe === undefined ? {} : { ownedByMe: state.ownedByMe })
    if (kind === 'about') return respond(200, { user: state.email === undefined ? {} : { emailAddress: state.email } })
    if (batching) return batch(body.requests ?? []) ? respond(200, { replies: [] }) : respond(400, { error: { code: 400 } })
    if (kind === 'read') {
      const formulas = url.searchParams.get('valueRenderOption') === 'FORMULA'
      const ranges = url.searchParams.getAll('ranges')
      // 없는 탭을 읽으면 Sheets는 400으로 답한다.
      if (ranges.some((range) => !tabs[range.split('!')[0]!])) return respond(400, {})
      const pending = !formulas && ranges[0]!.startsWith(SCRATCH) && state.loading-- > 0
      return respond(200, {
        valueRanges: ranges.map((range) => {
          const tab = range.split('!')[0]!
          const rows = tabs[tab]!
          const shown = (cell: unknown) => (pending && String(cell).startsWith('=') ? 'Loading...' : evaluate(cell))
          const values = trim(rows.map((r) => r.map(formulas ? asFormula : shown)))
          return values.length > 0 ? { range: tab, values } : { range: tab }
        }),
      })
    }
    for (const { range } of body.data) {
      if (!tabs[range.replace('!A1', '')]) return respond(400, {})
    }
    for (const { range, values } of body.data) {
      const tab = range.replace('!A1', '')
      const rows = tabs[tab]!
      values.forEach((row: unknown[], i: number) => {
        const target = [...(rows[i] ?? [])]
        row.forEach((cell, j) => (target[j] = cell))
        rows[i] = target
      })
      log.push(tab)
    }
    return respond(200, {})
  }) as typeof fetch

  const writes = () => calls.filter((c) => c.method !== 'GET')
  /** batchUpdate로 보낸 요청 목록(실패한 것 포함) */
  const batches = () => writes().flatMap((c) => (c.body?.requests ? [c.body.requests] : []))

  return {
    sheet,
    calls,
    state,
    fetchFn,
    writes,
    batches,
    /** 실제로 칸이 써진 탭(잠금 탭 제외), 쓴 순서대로 */
    written: () => [...log],
    rows: (tab: Tab) => trim(sheet[tab]),
    grid,
    /** 차트만 있는 탭을 더한다(사용자가 차트를 탭으로 옮긴 것). */
    addObjectSheet(title: string) {
      tabs[title] = []
      grid(title)!.object = true
    },
    /** 숨긴 탭의 제목 */
    hiddenTabs: () => titles().filter((title) => grid(title)!.hidden),
    added: () => added,
    invited: () => invited,
    scratch: () => trim(sheet[SCRATCH] ?? []),
    /** 잠금 탭의 칸. 없으면 undefined */
    lock: () => sheet[LOCK] && trim(sheet[LOCK]),
  }
}

export function fakeTokens(initial: string | null = TOKEN): TokenProvider & { token: string | null } {
  return {
    token: initial,
    peek() {
      return this.token
    },
    async request() {
      this.token = TOKEN
      return TOKEN
    },
    signOut() {
      this.token = null
    },
  }
}
