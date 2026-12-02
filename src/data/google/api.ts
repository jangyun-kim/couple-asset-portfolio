/** 저장소가 쓰는 Sheets·Drive 요청. 실패는 화면에 보여줄 수 있는 오류로 바꾼다. 응답 원문과 토큰은 오류에 담지 않는다. */
import { AuthRequiredError, PermissionError, RequestError, SheetAccessError, SheetDataError } from '../repository'
import type { TokenProvider } from './auth'
import { LOOKUP_TAB, TABS, type Tab } from './schema'

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'
const DRIVE = 'https://www.googleapis.com/drive/v3/files'

export type Rows = unknown[][]

type Kind = 'read' | 'write' | 'create' | 'invite' | 'find'

const OFFLINE: Record<Kind, string> = {
  read: '불러오지 못했어요. 네트워크를 확인해 주세요.',
  write: '저장하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.',
  create: '시트를 만들지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.',
  invite: '초대하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.',
  find: '이미 만든 시트가 있는지 확인하지 못했어요. 네트워크를 확인하고 다시 눌러 주세요.',
}

function failure(status: number, kind: Kind): Error {
  if (kind === 'find') return new RequestError(`이미 만든 시트가 있는지 확인하지 못했어요(${status}). 잠시 후 다시 눌러 주세요.`)
  if (kind === 'create' && status === 403) return new PermissionError('시트를 만들 수 없어요. 로그인할 때 파일 접근 권한을 허용했는지 확인해 주세요.')
  if (kind === 'invite' && status === 400) return new RequestError('이 이메일은 초대할 수 없어요. Google 계정 이메일인지 확인해 주세요.')
  if (kind === 'invite' && (status === 403 || status === 404)) return new PermissionError('이 시트를 공유할 권한이 없어요.')
  if (kind === 'write' && status === 403) return new PermissionError()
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

  const SCRATCH = `${LOOKUP_TAB}!A1:C1`

  return {
    readValues: () => read(TABS, 'UNFORMATTED_VALUE'),

    /** 식이 든 칸은 계산값 대신 식으로 읽는다. */
    readFormulas: <T extends Tab>(tabs: readonly T[]) => read(tabs, 'FORMULA'),

    /** 여러 탭을 A1부터 한 번의 요청으로 덮어쓴다. */
    write: (input: 'RAW' | 'USER_ENTERED', tabs: { tab: Tab; values: Rows }[]) =>
      write(
        input,
        tabs.map(({ tab, values }) => ({ range: `${tab}!A1`, values })),
      ),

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
    async addScratch(): Promise<void> {
      await send(`${SHEETS}/${id}:batchUpdate`, 'write', {
        requests: [{ addSheet: { properties: { title: LOOKUP_TAB, hidden: true } } }],
      })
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
