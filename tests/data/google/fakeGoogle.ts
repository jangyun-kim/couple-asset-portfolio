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
  const sheet = structuredClone(toRows(seed)) as Record<Tab, unknown[][]>
  const calls: Call[] = []
  const state = {
    canEdit: true as boolean | undefined,
    /** 요청 종류별로 정상 응답 대신 돌려줄 것 */
    fail: {} as { read?: Reply; role?: Reply; raw?: Reply; formula?: Reply },
  }

  const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const method = init.method ?? 'GET'
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, url, body, authorization: (init.headers as Record<string, string> | undefined)?.Authorization })

    const kind =
      url.hostname === 'www.googleapis.com' ? 'role' : method === 'GET' ? 'read' : body.valueInputOption === 'RAW' ? 'raw' : 'formula'
    const failure = state.fail[kind]
    if (failure === 'offline') throw new TypeError('Failed to fetch')
    if (failure === 'garbage') return new Response('<html>', { status: 200 })
    if (failure !== undefined) return respond(failure, { error: { code: failure } })

    if (kind === 'role') return respond(200, state.canEdit === undefined ? {} : { capabilities: { canEdit: state.canEdit } })
    if (kind === 'read') {
      const formulas = url.searchParams.get('valueRenderOption') === 'FORMULA'
      return respond(200, {
        valueRanges: url.searchParams.getAll('ranges').map((tab) => {
          const rows = sheet[tab as Tab]
          const values = trim(rows.map((r) => r.map(formulas ? asFormula : evaluate)))
          return values.length > 0 ? { range: tab, values } : { range: tab }
        }),
      })
    }
    for (const { range, values } of body.data) {
      const tab = range.replace('!A1', '') as Tab
      if (!TABS.includes(tab)) return respond(400, {})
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
  const written = () => writes().flatMap((c) => c.body!.data.map((d) => d.range.replace('!A1', '')))

  return { sheet, calls, state, fetchFn, writes, written, rows: (tab: Tab) => trim(sheet[tab]) }
}

export function fakeTokens(initial: string | null = TOKEN): TokenProvider & { token: string | null } {
  return {
    token: initial,
    peek() {
      return this.token
    },
    request: async () => TOKEN,
    signOut() {
      this.token = null
    },
  }
}
