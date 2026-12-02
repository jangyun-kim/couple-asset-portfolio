/** Sheets·Drive API 중 저장소가 쓰는 부분만 흉내 내는 가짜. 데이터는 모두 가짜다. */
import type { TokenProvider } from '../../../src/data/google/auth'
import { TABS, toRows, type Tab } from '../../../src/data/google/schema'
import type { Portfolio } from '../../../src/domain/types'

export const SHEET_ID = 'fake-sheet-id'
export const TOKEN = 'fake-token'

export interface Call {
  method: string
  url: URL
  body?: { valueInputOption: string; data: { range: string; values: unknown[][] }[] }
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

export function fakeGoogle(seed: Portfolio) {
  const sheet = structuredClone(toRows(seed)) as Record<Tab, unknown[][]> & { [SCRATCH]?: unknown[][] }
  const added: { title: string; hidden?: boolean }[] = []
  const invited: unknown[] = []
  const calls: Call[] = []
  const state = {
    canEdit: true as boolean | undefined,
    /** 요청 종류별로 정상 응답 대신 돌려줄 것 */
    fail: {} as { read?: Reply; role?: Reply; raw?: Reply; formula?: Reply; add?: Reply; create?: Reply; invite?: Reply; list?: Reply; meta?: Reply },
    /** Drive 파일 목록에 보일 스프레드시트 */
    files: [] as FakeFile[],
    /** 파일 목록 한 쪽의 크기 */
    pageSize: 100,
    /** 시세 확인 탭을 값으로 읽을 때 계산 중으로 답할 횟수 */
    loading: 0,
  }

  const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const method = init.method ?? 'GET'
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, url, body, authorization: (init.headers as Record<string, string> | undefined)?.Authorization })

    const adding = url.pathname.endsWith(':batchUpdate') && !url.pathname.endsWith('values:batchUpdate')
    const kind = method === 'GET' && url.pathname === '/drive/v3/files'
      ? 'list'
      : method === 'GET' && /^\/v4\/spreadsheets\/[^/:]+$/.test(url.pathname)
      ? 'meta'
      : url.pathname === '/v4/spreadsheets'
      ? 'create'
      : url.pathname.endsWith('/permissions')
      ? 'invite'
      : adding
      ? 'add'
      : url.hostname === 'www.googleapis.com' ? 'role' : method === 'GET' ? 'read' : body.valueInputOption === 'RAW' ? 'raw' : 'formula'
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
    if (kind === 'invite') {
      invited.push(body)
      return respond(200, { id: 'permission-1' })
    }
    if (kind === 'create') {
      // 만든 파일의 칸을 그대로 시트로 삼는다.
      for (const tab of TABS) delete (sheet as Partial<typeof sheet>)[tab]
      for (const { properties, data } of (body as unknown as { sheets: CreatedSheet[] }).sheets) {
        sheet[properties.title as Tab] = data[0]!.rowData.map((row) =>
          row.values.map((cell) => Object.values(cell.userEnteredValue ?? {})[0] ?? ''),
        )
      }
      return respond(200, { spreadsheetId: CREATED_ID })
    }
    if (kind === 'role') return respond(200, state.canEdit === undefined ? {} : { capabilities: { canEdit: state.canEdit } })
    if (kind === 'add') {
      const { title, hidden } = body.requests[0].addSheet.properties
      if (title !== SCRATCH || sheet[SCRATCH]) return respond(400, {})
      added.push({ title, hidden })
      sheet[SCRATCH] = []
      return respond(200, {})
    }
    if (kind === 'read') {
      const formulas = url.searchParams.get('valueRenderOption') === 'FORMULA'
      const ranges = url.searchParams.getAll('ranges')
      // 없는 탭을 읽으면 Sheets는 400으로 답한다.
      if (ranges.some((range) => !sheet[range.split('!')[0] as Tab])) return respond(400, {})
      const pending = !formulas && ranges[0]!.startsWith(SCRATCH) && state.loading-- > 0
      return respond(200, {
        valueRanges: ranges.map((range) => {
          const tab = range.split('!')[0] as Tab
          const rows = sheet[tab]!
          const shown = (cell: unknown) => (pending && String(cell).startsWith('=') ? 'Loading...' : evaluate(cell))
          const values = trim(rows.map((r) => r.map(formulas ? asFormula : shown)))
          return values.length > 0 ? { range: tab, values } : { range: tab }
        }),
      })
    }
    for (const { range, values } of body.data) {
      const tab = range.replace('!A1', '') as Tab
      if (!TABS.includes(tab) && !sheet[tab as typeof SCRATCH]) return respond(400, {})
      const rows = sheet[tab]
      values.forEach((row: unknown[], i: number) => {
        const target = [...(rows[i] ?? [])]
        row.forEach((cell, j) => (target[j] = cell))
        rows[i] = target
      })
    }
    return respond(200, {})
  }) as typeof fetch

  const writes = () => calls.filter((c) => c.method !== 'GET')
  const written = () => writes().flatMap((c) => (c.body!.data ?? []).map((d) => d.range.replace('!A1', '')))

  return {
    sheet,
    calls,
    state,
    fetchFn,
    writes,
    written,
    rows: (tab: Tab) => trim(sheet[tab]),
    added: () => added,
    invited: () => invited,
    scratch: () => trim(sheet[SCRATCH] ?? []),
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
