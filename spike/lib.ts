export const SCOPES = {
  'drive.file': 'https://www.googleapis.com/auth/drive.file',
  // 가족 초대(Drive 권한 API)에는 Drive 범위가 필요해서 drive.file을 함께 요청한다
  spreadsheets:
    'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file',
} as const

export type ScopeChoice = keyof typeof SCOPES

const TICKER = /^(?:[A-Z]{2,12}:)?[A-Z0-9]{1,10}(?:[.-][A-Z0-9]{1,4})?$/
const SHEET_ID = /^[A-Za-z0-9_-]{20,120}$/

/** 수식에 넣어도 안전한 종목코드만 돌려준다. 아니면 null */
export function parseTicker(input: string): string | null {
  const ticker = input.trim().toUpperCase()
  return TICKER.test(ticker) ? ticker : null
}

export function readSheetId(hash: string): string | null {
  const id = new URLSearchParams(hash.replace(/^#/, '')).get('s')
  return id && SHEET_ID.test(id) ? id : null
}

export function buildLink(pageUrl: string, sheetId: string): string {
  return `${pageUrl.split('#')[0]}#s=${sheetId}`
}

/** 클라이언트 ID 앞부분의 숫자가 Google Cloud 프로젝트 번호(Picker의 appId)다 */
export function projectNumber(clientId: string): string {
  return /^(\d+)-/.exec(clientId)?.[1] ?? ''
}
