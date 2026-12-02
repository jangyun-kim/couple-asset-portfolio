// 본 제작 전에 Google 연동을 실제 기기에서 확인하는 시험 페이지.
// 외부에서 온 글자는 모두 textContent / value로만 화면에 넣는다.
import { SCOPES, buildLink, parseTicker, projectNumber, readSheetId } from './lib'
import type { ScopeChoice } from './lib'

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'
const DRIVE = 'https://www.googleapis.com/drive/v3/files'
const TAB = 'test'

const w = window as any

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}
const input = (id: string) => el<HTMLInputElement>(id)

// 저장소를 쓸 수 없는 환경에서도 페이지는 동작해야 한다
function load(key: string): string {
  try {
    return localStorage.getItem(`spike.${key}`) ?? ''
  } catch {
    return ''
  }
}
function save(key: string, value: string) {
  try {
    if (value) localStorage.setItem(`spike.${key}`, value)
    else localStorage.removeItem(`spike.${key}`)
  } catch (error) {
    log('저장 실패', error)
  }
}

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}\n${value.stack ?? ''}`
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function log(title: string, detail?: unknown) {
  const entry = document.createElement('pre')
  const time = new Date().toLocaleTimeString('ko-KR')
  entry.textContent =
    detail === undefined ? `[${time}] ${title}` : `[${time}] ${title}\n${describe(detail)}`
  el('log').prepend(entry)
}

// ---------- 설정 ----------

const envClientId: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
const envApiKey: string = import.meta.env.VITE_GOOGLE_API_KEY ?? ''

const clientId = () => envClientId || input('client-id').value.trim()
const apiKey = () => envApiKey || input('api-key').value.trim()
const scopeChoice = () => el<HTMLSelectElement>('scope').value as ScopeChoice

function setupKey(id: string, envValue: string) {
  const field = input(id)
  if (envValue) {
    field.disabled = true
    field.placeholder = '빌드 설정값 사용 중'
    return
  }
  field.value = load(id)
  field.addEventListener('input', () => save(id, field.value.trim()))
}

// ---------- 로그인 ----------

let token = ''
let expiresAt = 0

function showToken() {
  const status = el('token-status')
  if (!token) {
    status.textContent = '로그인 전'
    return
  }
  const left = Math.max(0, Math.round((expiresAt - Date.now()) / 1000))
  const at = new Date(expiresAt).toLocaleTimeString('ko-KR')
  status.textContent =
    left > 0
      ? `만료 시각 ${at} (남은 시간 ${Math.floor(left / 60)}분 ${left % 60}초)`
      : `만료됨 (${at})`
}

// 팝업이 차단되지 않도록 클릭 처리 안에서 기다림 없이 바로 호출한다
function login() {
  const oauth2 = w.google?.accounts?.oauth2
  if (!oauth2) return log('Google 로그인 스크립트가 아직 로드되지 않았습니다. 잠시 후 다시 누르세요.')
  if (!clientId()) return log('클라이언트 ID를 먼저 입력하세요.')
  const choice = scopeChoice()
  const started = Date.now()
  try {
    const client = oauth2.initTokenClient({
      client_id: clientId(),
      scope: SCOPES[choice],
      // 이전에 허용한 범위가 섞이면 범위 비교 시험이 되지 않는다
      include_granted_scopes: false,
      callback: (response: any) => {
        if (response.error) return log('로그인 오류', response)
        token = response.access_token
        expiresAt = Date.now() + Number(response.expires_in) * 1000
        showToken()
        const seconds = ((Date.now() - started) / 1000).toFixed(1)
        log(`로그인 성공 (${choice}, ${seconds}초)\n허용된 범위: ${response.scope}`)
      },
      error_callback: (error: any) =>
        log('로그인 팝업 오류', { type: error?.type, message: error?.message }),
    })
    client.requestAccessToken({ prompt: input('choose-account').checked ? 'select_account' : '' })
  } catch (error) {
    log('로그인 호출 실패', error)
  }
}

function forceExpire() {
  if (!token) return log('로그인 전입니다.')
  // 일부러 잘못된 토큰으로 바꿔 다음 요청이 실제 401을 받게 한다
  token = 'forced-expired-token'
  expiresAt = Date.now()
  showToken()
  log('토큰을 강제로 만료시켰습니다. 읽기를 눌러 오류를 확인한 뒤 다시 로그인하세요.')
}

// ---------- API ----------

async function api(url: string, method = 'GET', body?: unknown): Promise<any> {
  if (!token) throw new Error('먼저 로그인하세요.')
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`HTTP ${response.status} ${method}\n${text}`)
  return text ? JSON.parse(text) : {}
}

// ---------- 시트 ----------

let sheetId = ''

function showSheet(source: string) {
  el('sheet-status').textContent = sheetId ? `${sheetId} (${source})` : '없음'
  el('url-id').textContent = readSheetId(location.hash) ?? '없음'
  el('stored-id').textContent = load('sheetId') || '없음'
}

function clearHash() {
  history.replaceState(null, '', location.pathname + location.search)
}

function setSheet(id: string, source: string) {
  const linked = readSheetId(location.hash)
  // 새로 연 뒤에 예전 링크의 시트로 되돌아가지 않게 한다
  if (linked && linked !== id) clearHash()
  sheetId = id
  save('sheetId', id)
  showSheet(source)
}

function currentSheet(): string {
  if (!sheetId) throw new Error('연결된 시트가 없습니다. 시트를 만들거나 링크/파일 선택으로 연결하세요.')
  return encodeURIComponent(sheetId)
}

const range = (a1: string) => encodeURIComponent(`${TAB}!${a1}`)

async function createSheet() {
  const created = await api(SHEETS, 'POST', {
    properties: { title: '자산관리 사전 테스트' },
    sheets: [{ properties: { title: TAB } }],
  })
  setSheet(created.spreadsheetId, '새로 만듦')
  log('시트를 만들었습니다.', created.spreadsheetUrl)
}

async function writeRow() {
  const values = [[new Date().toISOString(), input('row-text').value]]
  // 사용자가 쓴 글자는 수식으로 해석되지 않도록 RAW로 저장한다
  const result = await api(
    `${SHEETS}/${currentSheet()}/values/${range('A1:B1')}?valueInputOption=RAW`,
    'PUT',
    { values },
  )
  log('쓰기 성공', result)
}

async function readRow() {
  const result = await api(`${SHEETS}/${currentSheet()}/values/${range('A1:B1')}`)
  log('읽기 성공', result.values ?? '(빈 줄)')
}

// ---------- 시세 ----------

// 셀의 오류 원문까지 보려면 values API가 아니라 grid data가 필요하다
async function readQuote() {
  const result = await api(
    `${SHEETS}/${currentSheet()}?ranges=${range('A3:C3')}` +
      '&includeGridData=true&fields=sheets(data(rowData(values(formattedValue,effectiveValue))))',
  )
  const cells: any[] = result.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values ?? []
  let pending = false
  const texts = [0, 1, 2].map((index) => {
    const cell = cells[index]
    const error = cell?.effectiveValue?.errorValue
    const text: string = cell?.formattedValue ?? ''
    if (!text || error || /loading/i.test(text)) pending = true
    if (error) return `${text} ${error.message ?? error.type}`
    return text || '(값 없음)'
  })
  el('quote-price').textContent = texts[0]
  el('quote-name').textContent = texts[1]
  el('quote-fx').textContent = texts[2]
  return { pending, texts }
}

async function quote() {
  const ticker = parseTicker(input('ticker').value)
  if (!ticker) throw new Error('종목코드 형식이 아닙니다. 예: KRX:005930, NASDAQ:AAPL')
  const formulas = [
    [
      `=GOOGLEFINANCE("${ticker}","price")`,
      `=GOOGLEFINANCE("${ticker}","name")`,
      '=GOOGLEFINANCE("CURRENCY:USDKRW")',
    ],
  ]
  // 형식을 검사한 종목코드로 만든 수식만 USER_ENTERED로 넣는다
  await api(
    `${SHEETS}/${currentSheet()}/values/${range('A3:C3')}?valueInputOption=USER_ENTERED`,
    'PUT',
    { values: formulas },
  )
  // 계산에 시간이 걸릴 수 있어 몇 번 다시 읽는다
  for (let attempt = 1; ; attempt++) {
    const { pending, texts } = await readQuote()
    if (!pending || attempt === 5) {
      log(`시세 조회 결과 ${ticker} (${attempt}번째 읽기)`, {
        가격: texts[0],
        이름: texts[1],
        환율: texts[2],
      })
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
}

// ---------- 공유, 역할, 링크 ----------

async function invite() {
  const email = input('email').value.trim()
  if (!email.includes('@')) throw new Error('초대할 Google 계정의 이메일을 입력하세요.')
  const result = await api(
    `${DRIVE}/${currentSheet()}/permissions?sendNotificationEmail=false`,
    'POST',
    { type: 'user', role: 'reader', emailAddress: email },
  )
  log('보기 권한을 주었습니다.', result)
}

async function checkRole() {
  el('role-status').textContent = '-'
  let result: any
  try {
    result = await api(`${DRIVE}/${currentSheet()}?fields=capabilities(canEdit)`)
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('HTTP 404')) {
      log(
        '참고: 역할 확인의 404는 파일 선택기로 고르지 않은 파일을 Drive가 볼 수 없다는 뜻일 수 있습니다. ' +
          '읽기 성공과 쓰기 403으로 판단하세요.',
      )
    }
    throw error
  }
  const canEdit = result.capabilities?.canEdit
  el('role-status').textContent =
    canEdit === true ? '편집 가능' : canEdit === false ? '보기만 가능' : '알 수 없음'
  log('역할 확인 결과', result)
}

function makeLink() {
  currentSheet()
  const link = buildLink(location.href, sheetId)
  input('link').value = link
  history.replaceState(null, '', link)
  showSheet('링크 만듦')
  log('링크를 만들고 주소창에도 반영했습니다.')
}

async function copyLink() {
  if (!input('link').value) throw new Error('먼저 링크를 만드세요.')
  await navigator.clipboard.writeText(input('link').value)
  log('링크를 복사했습니다.')
}

function connectFromUrl() {
  const id = readSheetId(location.hash)
  if (id) return setSheet(id, '주소의 링크')
  sheetId = load('sheetId')
  showSheet('이 기기에 저장됨')
}

function forgetSheet() {
  sheetId = ''
  save('sheetId', '')
  input('link').value = ''
  clearHash()
  showSheet('')
  log('저장된 연결을 지웠습니다.')
}

// ---------- 파일 선택기(Picker) ----------

let pickerReady = false

function loadPicker() {
  w.gapi?.load('picker', () => {
    pickerReady = true
  })
}

function openPicker(onlyLinked: boolean) {
  if (!pickerReady) {
    loadPicker()
    return log('파일 선택기 스크립트를 불러오는 중입니다. 잠시 후 다시 누르세요.')
  }
  if (!token) return log('먼저 로그인하세요.')
  if (!apiKey()) return log('API 키를 먼저 입력하세요.')
  if (onlyLinked && !sheetId) return log('연결된 시트 ID가 없습니다.')
  const picker = w.google.picker
  const view = new picker.DocsView(picker.ViewId.SPREADSHEETS)
  if (onlyLinked) view.setFileIds(sheetId)
  else view.setOwnedByMe(false)
  new picker.PickerBuilder()
    // drive.file 범위에서는 appId가 있어야 선택한 파일의 접근 권한이 앱에 생긴다
    .setAppId(projectNumber(clientId()))
    .setOAuthToken(token)
    .setDeveloperKey(apiKey())
    .setLocale('ko')
    .addView(view)
    .setCallback((data: any) => {
      if (data.action === picker.Action.PICKED) {
        setSheet(data.docs[0].id, '파일 선택기')
        log('파일을 선택했습니다.', data.docs[0].name)
      } else if (data.action !== 'loaded') {
        log('파일 선택기 응답', data)
      }
    })
    .build()
    .setVisible(true)
}

// ---------- 연결 ----------

function onClick(id: string, action: () => unknown) {
  const button = el<HTMLButtonElement>(id)
  button.addEventListener('click', async () => {
    button.disabled = true
    try {
      await action()
    } catch (error) {
      log(`오류: ${button.textContent}`, error)
    } finally {
      button.disabled = false
    }
  })
}

window.addEventListener('error', (event) => log('스크립트 오류', event.error ?? event.message))
window.addEventListener('unhandledrejection', (event) => log('처리되지 않은 오류', event.reason))
window.addEventListener('hashchange', connectFromUrl)

setupKey('client-id', envClientId)
setupKey('api-key', envApiKey)

const scope = el<HTMLSelectElement>('scope')
scope.value = load('scope') in SCOPES ? load('scope') : 'drive.file'
scope.addEventListener('change', () => {
  save('scope', scope.value)
  token = ''
  showToken()
  log('범위를 바꿨습니다. 다시 로그인하세요.')
})

onClick('login', login)
onClick('expire', forceExpire)
onClick('create', createSheet)
onClick('write', writeRow)
onClick('read', readRow)
onClick('quote', quote)
onClick('requote', readQuote)
onClick('invite', invite)
onClick('role', checkRole)
onClick('make-link', makeLink)
onClick('copy-link', copyLink)
onClick('forget', forgetSheet)
onClick('pick', () => openPicker(false))
onClick('pick-linked', () => openPicker(true))

const standalone =
  w.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches
el('env').textContent =
  `실행 방식: ${standalone ? '홈 화면 앱' : '브라우저'}\n` +
  `주소: ${location.origin}${location.pathname}\n${navigator.userAgent}`

connectFromUrl()
showToken()
setInterval(showToken, 1000)
// Google 스크립트(defer)가 모듈보다 늦게 끝나는 경우를 위해 load에서도 시도한다
loadPicker()
window.addEventListener('load', loadPicker)
