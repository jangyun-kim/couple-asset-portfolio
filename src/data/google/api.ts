/** 저장소가 쓰는 Sheets·Drive 요청. 실패는 화면에 보여줄 수 있는 오류로 바꾼다. 응답 원문과 토큰은 오류에 담지 않는다. */
import { AuthRequiredError, PermissionError, RequestError, SheetAccessError, SheetDataError } from '../repository'
import type { TokenProvider } from './auth'
import { LOOKUP_TAB, TABS, type Tab } from './schema'

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'
const DRIVE = 'https://www.googleapis.com/drive/v3/files'
const ABOUT = 'https://www.googleapis.com/drive/v3/about'

export type Rows = unknown[][]

export interface SheetProperties {
  sheetId: number
  title: string
  rowCount: number
  columnCount: number
}

export type GoogleApi = ReturnType<typeof createGoogleApi>

type Kind = 'read' | 'write' | 'batch' | 'create' | 'invite' | 'find' | 'verify'

const OFFLINE: Record<Kind, string> = {
  read: '불러오지 못했어요. 네트워크를 확인해 주세요.',
  write: '저장하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.',
  batch: '저장하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.',
  create: '시트를 만들지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.',
  invite: '초대하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.',
  find: '이미 만든 시트가 있는지 확인하지 못했어요. 네트워크를 확인하고 다시 눌러 주세요.',
  verify: '고른 시트를 확인하지 못했어요. 네트워크를 확인하고 다시 눌러 주세요.',
}

/**
 * spreadsheets.batchUpdate가 400으로 거절했다. 요청 전체가 적용되지 않았다.
 * 같은 제목의 탭이 이미 있거나(잠금), 지우거나 쓸 탭이 없거나, 격자 밖을 쓰려 했을 때다. 응답 원문은 보지 않는다.
 */
export class BatchRejectedError extends RequestError {
  override name = 'BatchRejectedError'
  constructor(message = '그사이 시트가 바뀌어 저장하지 못했어요. 다시 시도해 주세요.') {
    super(message)
  }
}

const DRIVE_FULL = 'Google 드라이브 저장 공간이 가득 차지 않았는지 확인해 주세요.'

function failure(status: number, kind: Kind): Error {
  if (kind === 'batch' && status === 400) return new BatchRejectedError()
  if (kind === 'find') return new RequestError(`이미 만든 시트가 있는지 확인하지 못했어요(${status}). 잠시 후 다시 눌러 주세요.`)
  if (kind === 'verify') return new RequestError(`고른 시트를 확인하지 못했어요(${status}). 잠시 후 다시 눌러 주세요.`)
  if (kind === 'create' && status === 403) {
    return new PermissionError(`시트를 만들 수 없어요. 로그인할 때 파일 접근 권한을 허용했는지, ${DRIVE_FULL}`)
  }
  if (kind === 'create' && status !== 429) return new RequestError(`시트를 만들지 못했어요(${status}). ${DRIVE_FULL}`)
  if (kind === 'invite' && status === 400) return new RequestError('이 이메일은 초대할 수 없어요. Google 계정 이메일인지 확인해 주세요.')
  if (kind === 'invite' && (status === 403 || status === 404)) return new PermissionError('이 시트를 공유할 권한이 없어요.')
  if ((kind === 'write' || kind === 'batch') && status === 403) return new PermissionError()
  if (kind === 'read' && (status === 403 || status === 404)) return new SheetAccessError()
  if (kind === 'read' && status === 400) return new SheetDataError('시트의 구성이 앱과 달라 읽지 못했어요. 탭을 지우거나 이름을 바꿨는지 확인해 주세요.')
  const reason = status === 429 ? '요청이 많아요. 잠시 후 다시 시도해 주세요.' : `Google 요청이 실패했어요(${status}). 잠시 후 다시 시도해 주세요.`
  return new RequestError(reason)
}

const isRows = (v: unknown): v is Rows => Array.isArray(v) && v.every(Array.isArray)

/** 로그인 토큰을 붙여 보내고 JSON 응답을 돌려준다. */
export function googleSender(tokens: TokenProvider, fetchFn: typeof fetch) {
  return async function send(url: string, kind: Kind, body?: unknown): Promise<unknown> {
    const token = tokens.peek()
    if (!token) throw new AuthRequiredError()
    let response: Response
    try {
      response = await fetchFn(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch {
      throw new RequestError(OFFLINE[kind])
    }
    if (response.status === 401) {
      // 거절된 토큰은 버려서 다음에 새로 로그인하게 한다.
      if (tokens.peek() === token) tokens.signOut()
      throw new AuthRequiredError()
    }
    if (!response.ok) throw failure(response.status, kind)
    try {
      return await response.json()
    } catch {
      throw new RequestError(OFFLINE[kind])
    }
  }
}

export function createGoogleApi(sheetId: string, tokens: TokenProvider, fetchFn: typeof fetch) {
  const id = encodeURIComponent(sheetId)
  const send = googleSender(tokens, fetchFn)

  /** 요청한 범위(탭) 순서대로의 행. 응답이 요청한 범위를 모두 담지 않으면 빈 시트로 여기지 않고 실패한다. */
  async function read<T extends string>(tabs: readonly T[], render: 'UNFORMATTED_VALUE' | 'FORMULA'): Promise<Record<T, Rows>> {
    const query = new URLSearchParams([
      ...tabs.map((tab) => ['ranges', tab]),
      ['valueRenderOption', render],
      ['dateTimeRenderOption', 'FORMATTED_STRING'],
    ])
    const result = (await send(`${SHEETS}/${id}/values:batchGet?${query}`, 'read')) as { valueRanges?: { values?: unknown }[] } | null
    const ranges = result?.valueRanges
    const rows = Array.isArray(ranges) && ranges.length === tabs.length ? ranges.map((r) => r?.values ?? []) : []
    if (rows.length !== tabs.length || !rows.every(isRows)) throw new RequestError('Google의 응답을 읽지 못했어요. 다시 시도해 주세요.')
    return Object.fromEntries(tabs.map((tab, i) => [tab, rows[i]])) as Record<T, Rows>
  }

  const write = async (input: 'RAW' | 'USER_ENTERED', data: { range: string; values: Rows }[]) => {
    await send(`${SHEETS}/${id}/values:batchUpdate`, 'write', { valueInputOption: input, data })
  }

  /** 요청들을 한 번에 보낸다. Sheets는 하나라도 틀리면 아무것도 적용하지 않는다(400, BatchRejectedError). */
  const batch = async (requests: object[]): Promise<void> => {
    await send(`${SHEETS}/${id}:batchUpdate`, 'batch', { requests })
  }

  const SCRATCH = `${LOOKUP_TAB}!A1:C1`

  return {
    readValues: () => read(TABS, 'UNFORMATTED_VALUE'),

    /** 식이 든 칸은 계산값 대신 식으로 읽는다. */
    readFormulas: <T extends Tab>(tabs: readonly T[]) => read(tabs, 'FORMULA'),

    /** 범위 하나의 행(계산값). 탭이 없으면(400) null. */
    async readRange(range: string): Promise<Rows | null> {
      try {
        return (await read([range], 'UNFORMATTED_VALUE'))[range]
      } catch (error) {
        if (error instanceof SheetDataError) return null
        throw error
      }
    },

    /**
     * 격자 탭의 sheetId·제목·격자 크기. 차트·그림만 있는 탭은 gridProperties가 없으므로 빼고,
     * 앱이 쓰는 탭이 목록에 없으면 쓰는 쪽이 거절한다. 그 밖에 응답이 온전하지 않으면 실패한다.
     */
    async sheets(): Promise<SheetProperties[]> {
      const fields = 'sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))'
      const result = (await send(`${SHEETS}/${id}?fields=${encodeURIComponent(fields)}`, 'read')) as {
        sheets?: { properties?: { sheetId?: unknown; title?: unknown; gridProperties?: { rowCount?: unknown; columnCount?: unknown } } }[]
      } | null
      const unreadable = () => new RequestError('Google의 응답을 읽지 못했어요. 다시 시도해 주세요.')
      if (!Array.isArray(result?.sheets)) throw unreadable()
      const whole = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0
      return result.sheets.flatMap((sheet) => {
        const p = sheet?.properties
        // 첫 탭의 sheetId 0은 응답에서 빠질 수 있다.
        const sheetId = p?.sheetId ?? 0
        if (!whole(sheetId) || typeof p?.title !== 'string') throw unreadable()
        if (p.gridProperties === undefined) return []
        const { rowCount, columnCount } = p.gridProperties
        if (!whole(rowCount) || !whole(columnCount)) throw unreadable()
        return [{ sheetId, title: p.title, rowCount, columnCount }]
      })
    },

    batch,

    /** 시세 확인 칸(A1:C1). 확인 탭이 없으면(400) null. */
    async readScratch(render: 'UNFORMATTED_VALUE' | 'FORMULA'): Promise<unknown[] | null> {
      try {
        return (await read([SCRATCH], render))[SCRATCH][0] ?? []
      } catch (error) {
        if (error instanceof SheetDataError) return null
        throw error
      }
    },

    writeScratch: (input: 'RAW' | 'USER_ENTERED', row: readonly string[]) =>
      write(input, [{ range: `${LOOKUP_TAB}!A1`, values: [[...row]] }]),

    /** 숨긴 확인 탭을 더한다. 있던 탭은 바뀌지 않는다. */
    addScratch: () => batch([{ addSheet: { properties: { title: LOOKUP_TAB, hidden: true } } }]),

    /** 내가 소유한 파일이라고 Drive가 답할 때만 true. 확인하지 못하면 false. */
    async ownedByMe(): Promise<boolean> {
      try {
        const result = (await send(`${DRIVE}/${id}?fields=ownedByMe`, 'read')) as { ownedByMe?: unknown } | null
        return result?.ownedByMe === true
      } catch {
        return false
      }
    },

    /** 로그인한 계정의 이메일. 알 수 없으면 null. */
    async me(): Promise<string | null> {
      try {
        const result = (await send(`${ABOUT}?fields=user(emailAddress)`, 'read')) as { user?: { emailAddress?: unknown } } | null
        const email = result?.user?.emailAddress
        return typeof email === 'string' && email.trim() ? email.trim() : null
      } catch {
        return null
      }
    },

    /** 편집할 수 있다고 확인될 때만 true. Drive가 파일을 보여주지 않으면(403·404) false. */
    async canEdit(): Promise<boolean> {
      try {
        const result = (await send(`${DRIVE}/${id}?fields=capabilities(canEdit)`, 'read')) as {
          capabilities?: { canEdit?: unknown }
        } | null
        return result?.capabilities?.canEdit === true
      } catch (error) {
        if (error instanceof SheetAccessError) return false
        throw error
      }
    },
  }
}
