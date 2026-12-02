/** 처음 설정: 만든 시트 찾기, 시트 만들기, 가족 초대, 초대 링크 */
import { RuleError } from '../../domain/mutations'
import type { Portfolio } from '../../domain/types'
import { RequestError } from '../repository'
import { googleSender } from './api'
import type { TokenProvider } from './auth'
import { TABS, toRows, type Tab } from './schema'

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'
const DRIVE = 'https://www.googleapis.com/drive/v3/files'

const SHEET_TITLE = '우리 자산'

const SHEET_ID = /^[A-Za-z0-9_-]{3,128}$/
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

export const isSheetId = (value: unknown): value is string => typeof value === 'string' && SHEET_ID.test(value)

export const isEmail = (value: string) => EMAIL.test(value.trim())

export const INVALID_EMAIL = '올바른 Google 계정 이메일을 입력해 주세요.'

/** 주소의 `#s=<시트 id>`. 없거나 형식이 아니면 null. */
export function sheetIdFromUrl(url: string): string | null {
  const at = url.indexOf('#')
  const id = at < 0 ? null : new URLSearchParams(url.slice(at + 1)).get('s')
  return isSheetId(id) ? id : null
}

/** 앱 주소에 시트를 붙인 링크 */
export const inviteLink = (appUrl: string, sheetId: string) => `${appUrl.split(/[?#]/)[0]}#s=${sheetId}`

const EMPTY: Portfolio = {
  owners: [
    { id: 'owner-me', name: '본인' },
    { id: 'owner-spouse', name: '배우자' },
    { id: 'owner-joint', name: '공동' },
  ],
  assets: [],
  loans: [],
  goals: [],
  schedules: [],
  checks: {},
  settings: { monthlyExpense: 0 },
  snapshots: [],
  quotes: {},
  quoteNames: {},
  fx: null,
  fetchedAt: '',
}

/** 글자는 그대로 저장하고, 앱이 만든 quotes 탭의 식만 식으로 넣는다. */
function cell(tab: Tab, value: string | number) {
  if (value === '') return {}
  if (typeof value === 'number') return { userEnteredValue: { numberValue: value } }
  const formula = tab === 'quotes' && value.startsWith('=')
  return { userEnteredValue: formula ? { formulaValue: value } : { stringValue: value } }
}

/**
 * 모든 탭과 머리글, 처음 명의를 담은 새 시트를 만들고 id를 돌려준다.
 * 한 번의 요청으로 만들어 반만 만들어진 시트가 남지 않는다.
 */
export async function createPortfolioSheet(tokens: TokenProvider, fetchFn: typeof fetch = fetch): Promise<string> {
  const rows = toRows(EMPTY)
  const result = (await googleSender(tokens, fetchFn)(`${SHEETS}?fields=spreadsheetId`, 'create', {
    properties: { title: SHEET_TITLE, locale: 'ko_KR', timeZone: 'Asia/Seoul' },
    sheets: TABS.map((tab) => ({
      properties: { title: tab },
      data: [{ rowData: rows[tab].map((row) => ({ values: row.map((value) => cell(tab, value)) })) }],
    })),
  })) as { spreadsheetId?: unknown } | null
  const id = result?.spreadsheetId
  if (!isSheetId(id)) throw new RequestError('Google의 응답을 읽지 못했어요. 다시 시도해 주세요.')
  return id
}

export interface FoundSheet {
  id: string
  name: string
  /** ISO 시각 */
  modifiedAt: string
}

const OWN_SHEETS = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and 'me' in owners"

const unknownAnswer = () => new RequestError('이미 만든 시트가 있는지 확인하지 못했어요. 다시 눌러 주세요.')

/**
 * 로그인한 계정이 소유하고 이 앱의 탭을 모두 가진 시트를 최근에 고친 순서로 돌려준다.
 * drive.file 권한에서는 앱이 만들었거나 고른 파일만 보이고, 그중 공유받은 것은 소유자 조건에서 빠진다.
 * 이름은 바꿀 수 있어 보지 않는다. 하나라도 확인하지 못하면 "없음"으로 여기지 않고 실패한다.
 */
export async function findPortfolioSheets(tokens: TokenProvider, fetchFn: typeof fetch = fetch): Promise<FoundSheet[]> {
  const send = googleSender(tokens, fetchFn)
  const files: FoundSheet[] = []
  let page: string | undefined
  do {
    const query = new URLSearchParams({
      q: OWN_SHEETS,
      fields: 'nextPageToken,files(id,name,modifiedTime)',
      pageSize: '100',
      ...(page ? { pageToken: page } : {}),
    })
    const result = (await send(`${DRIVE}?${query}`, 'find')) as {
      files?: { id?: unknown; name?: unknown; modifiedTime?: unknown }[]
      nextPageToken?: unknown
    } | null
    if (!Array.isArray(result?.files)) throw unknownAnswer()
    for (const { id, name, modifiedTime } of result.files) {
      if (!isSheetId(id)) throw unknownAnswer()
      files.push({ id, name: String(name ?? ''), modifiedAt: String(modifiedTime ?? '') })
    }
    page = typeof result.nextPageToken === 'string' && result.nextPageToken ? result.nextPageToken : undefined
  } while (page)

  const checked = await Promise.all(
    files.map(async (file) => {
      const result = (await send(`${SHEETS}/${file.id}?fields=sheets(properties(title))`, 'find')) as {
        sheets?: { properties?: { title?: unknown } }[]
      } | null
      if (!Array.isArray(result?.sheets)) throw unknownAnswer()
      const titles = new Set(result.sheets.map((s) => s?.properties?.title))
      return TABS.every((tab) => titles.has(tab)) ? file : null
    }),
  )
  return checked.filter((file) => file !== null).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
}

/** 이메일의 Google 계정에 보기 권한을 주고 초대 링크를 돌려준다. 알림 메일은 보내지 않는다. */
export async function invite(
  sheetId: string,
  email: string,
  tokens: TokenProvider,
  fetchFn: typeof fetch = fetch,
  appUrl: string = location.href,
): Promise<string> {
  if (!isEmail(email)) throw new RuleError(INVALID_EMAIL)
  await googleSender(tokens, fetchFn)(
    `${DRIVE}/${encodeURIComponent(sheetId)}/permissions?sendNotificationEmail=false`,
    'invite',
    { type: 'user', role: 'reader', emailAddress: email.trim() },
  )
  return inviteLink(appUrl, sheetId)
}
