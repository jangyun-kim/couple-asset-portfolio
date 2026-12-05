import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App, { type Env } from '../../src/App'
import { cache } from '../../src/data/cache'
import { DEMO } from '../../src/data/demoData'
import { connection } from '../../src/data/google/connection'
import { click, dialog, pick, type } from '../screens/helpers'
import { CREATED_ID, fakeGoogle, fakeTokens, portfolioFile, SHEET_ID, TOKEN } from '../data/google/fakeGoogle'

const OTHER = 'fake-other-sheet'
const ACCESS = '초대받은 Google 계정으로 로그인했는지 확인해 주세요'

function setup({ token = TOKEN as string | null, clientId = '123-fake' } = {}) {
  const google = fakeGoogle(DEMO)
  const tokens = fakeTokens(token)
  const request = vi.spyOn(tokens, 'request')
  const picker = { prepare: vi.fn(), pick: vi.fn(async () => true), pickShared: vi.fn(async (): Promise<string | null> => null) }
  const env: Env = { clientId, tokens, fetchFn: google.fetchFn, picker }
  const view = () => render(<App today="2026-12-02" env={env} />)
  return { google, tokens, request, picker, view }
}

/** 이 기기에 연결과 마지막 데이터가 남아 있는 상태 */
function connected(role: 'editor' | 'viewer' = 'editor') {
  connection.save({ sheetId: SHEET_ID, role })
  cache.write(SHEET_ID, DEMO)
}

const tabs = () => screen.findByRole('navigation')
const plus = () => screen.queryByRole('button', { name: '자산 추가' })
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))
const names = (rows: unknown[][]) => rows.map((r) => r[3])
const creations = (google: ReturnType<typeof fakeGoogle>) =>
  google.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v4/spreadsheets')

async function fillCash(name: string) {
  await click('자산 추가')
  await pick('종류', '현금')
  await type('이름', name)
  await type('금액(만원)', '100')
}

const save = () => userEvent.click(within(screen.getByRole('dialog', { name: '자산 추가' })).getByRole('button', { name: '저장' }))

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('welcome', () => {
  it('describes the app, links the privacy page and keeps start disabled without a client id', async () => {
    const { view } = setup({ clientId: '', token: null })
    view()
    expect(screen.getByRole('main')).toHaveTextContent('Google 시트')
    expect(screen.getByRole('link', { name: '개인정보처리방침' })).toHaveAttribute('href', './privacy.html')
    expect(screen.getByRole('button', { name: '시작하기' })).toBeDisabled()
    expect(screen.getByRole('main')).toHaveTextContent('Google 연결 설정이 없어')
    await click('체험하기')
    expect(await screen.findByText('2억 5,200만원')).toBeInTheDocument()
  })

  it('leaves the demo from the settings', async () => {
    const { view } = setup({ token: null })
    view()
    await click('체험하기')
    await tabs()
    await click('설정')
    expect(screen.queryByRole('button', { name: '가족 초대' })).toBeNull()
    expect(screen.queryByRole('button', { name: '로그아웃' })).toBeNull()
    await click('체험 종료')
    expect(screen.getByRole('button', { name: '시작하기' })).toBeEnabled()
  })

  it('asks to log in within the tap, creates the sheet and shows the home screen guide', async () => {
    const { view, request, google } = setup({ token: null })
    view()
    fireEvent.click(screen.getByRole('button', { name: '시작하기' }))
    expect(request).toHaveBeenCalledTimes(1)
    await screen.findByRole('heading', { name: '처음이신가요?' })
    await click('새로 만들기')
    expect(await screen.findByRole('heading', { name: '홈 화면에 추가' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveTextContent('공유')
    expect(connection.read()).toMatchObject({ sheetId: CREATED_ID })
    expect(location.hash).toBe(`#s=${CREATED_ID}`)
    expect(google.rows('owners').map((r) => r[1])).toEqual(['name', '본인', '배우자', '공동'])
    await click('계속')
    await tabs()
    expect(plus()).toBeInTheDocument()
  })

  it('shows why the login failed', async () => {
    const { view, request, google } = setup({ token: null })
    request.mockRejectedValueOnce(new Error('로그인 창이 닫혔어요. 다시 시도해 주세요.'))
    view()
    await click('시작하기')
    expect(await screen.findByText('로그인 창이 닫혔어요. 다시 시도해 주세요.')).toBeInTheDocument()
    expect(google.calls).toHaveLength(0)
  })
})

describe('starting again', () => {
  it('opens the only sheet the app made before instead of creating another', async () => {
    const { view, google, request } = setup({ token: null })
    google.state.files = [portfolioFile(SHEET_ID)]
    view()
    fireEvent.click(screen.getByRole('button', { name: '시작하기' }))
    expect(request).toHaveBeenCalledTimes(1)
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
    expect(connection.read()).toMatchObject({ sheetId: SHEET_ID, role: 'editor' })
    expect(location.hash).toBe(`#s=${SHEET_ID}`)
    expect(creations(google)).toHaveLength(0)
  })

  it('lets one of several sheets be chosen by its modified time', async () => {
    const { view, google } = setup()
    google.state.files = [portfolioFile(OTHER, '2026-10-05T01:00:00.000Z'), portfolioFile(SHEET_ID, '2026-11-20T01:00:00.000Z')]
    view()
    await click('시작하기')
    await screen.findByRole('heading', { name: '시트 고르기' })
    const rows = screen.getAllByRole('button', { name: /마지막 수정/ })
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('2026년 11월 20일'),
      expect.stringContaining('2026년 10월 5일'),
    ])
    expect(connection.read()).toBeNull()
    await userEvent.click(rows[1]!)
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
    expect(connection.read()).toMatchObject({ sheetId: OTHER, role: 'editor' })
    expect(creations(google)).toHaveLength(0)
  })

  it('creates a new one from the chooser only on purpose', async () => {
    const { view, google, tokens, request } = setup()
    google.state.files = [portfolioFile(OTHER), portfolioFile(SHEET_ID)]
    view()
    await click('시작하기')
    await screen.findByRole('heading', { name: '시트 고르기' })
    tokens.signOut()
    fireEvent.click(screen.getByRole('button', { name: '새로 만들기' }))
    expect(request).toHaveBeenCalledTimes(1)
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
    expect(connection.read()).toMatchObject({ sheetId: CREATED_ID })
    expect(creations(google)).toHaveLength(1)
  })

  it.each(['list', 'meta'] as const)('creates nothing when the %s check fails, and can be retried', async (kind) => {
    const { view, google } = setup()
    google.state.files = [portfolioFile(SHEET_ID)]
    google.state.fail[kind] = 'offline'
    view()
    await click('시작하기')
    expect(await screen.findByText(/이미 만든 시트가 있는지 확인하지 못했어요/)).toBeInTheDocument()
    expect(creations(google)).toHaveLength(0)
    expect(connection.read()).toBeNull()
    google.state.fail[kind] = undefined
    await click('시작하기')
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
    expect(connection.read()).toMatchObject({ sheetId: SHEET_ID })
    expect(creations(google)).toHaveLength(0)
  })
})

const NOT_APP = '이 앱의 시트가 아니에요. 초대한 사람의 "우리 자산" 시트를 골라 주세요.'
const openSharedButton = () => screen.getByRole('button', { name: '초대받은 시트 열기' })

/** 공유받은 파일 하나를 고르는 사람 */
function sharing(context: ReturnType<typeof setup>, file = portfolioFile(OTHER)) {
  context.google.state.files = [file]
  context.google.state.ownedByMe = false
  context.picker.pickShared.mockResolvedValue(file.id)
}

/** 목록에는 내 시트가 없고, 고른 공유 파일만 확인할 수 있는 상태에서 시작하기를 누른다. */
async function startWithoutSheets(token: string | null = TOKEN) {
  const context = setup({ token })
  context.view()
  await click('시작하기')
  await screen.findByRole('heading', { name: '처음이신가요?' })
  return context
}

describe('starting without an own sheet', () => {
  it('asks instead of creating, and can be cancelled', async () => {
    const { google, picker } = await startWithoutSheets()
    expect(openSharedButton()).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '새로 만들기' })).toBeInTheDocument()
    expect(picker.prepare).toHaveBeenCalled()
    await click('취소')
    expect(screen.getByRole('button', { name: '시작하기' })).toBeInTheDocument()
    expect(creations(google)).toHaveLength(0)
    expect(connection.read()).toBeNull()
  })

  it('connects the picked shared sheet', async () => {
    const context = await startWithoutSheets()
    const { google, picker } = context
    sharing(context)
    await userEvent.click(openSharedButton())
    expect(picker.pickShared).toHaveBeenCalledWith(TOKEN)
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
    expect(connection.read()).toMatchObject({ sheetId: OTHER })
    expect(location.hash).toBe(`#s=${OTHER}`)
    await click('계속')
    await tabs()
    expect(plus()).toBeInTheDocument()
    await click('설정')
    expect(screen.queryByRole('button', { name: '가족 초대' })).toBeNull()
    expect(creations(google)).toHaveLength(0)
  })

  it('asks to log in within the tap when the login has gone', async () => {
    const context = await startWithoutSheets()
    sharing(context)
    context.tokens.signOut()
    fireEvent.click(openSharedButton())
    expect(context.request).toHaveBeenCalledTimes(1)
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
  })

  it('refuses a file without the app tabs', async () => {
    const context = await startWithoutSheets()
    sharing(context, { ...portfolioFile(OTHER), tabs: ['test'] })
    await userEvent.click(openSharedButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_APP)
    expect(screen.getByRole('heading', { name: '처음이신가요?' })).toBeInTheDocument()
    expect(connection.read()).toBeNull()
    expect(location.hash).toBe('')
    expect(creations(context.google)).toHaveLength(0)
  })

  it('connects nothing when the picked file cannot be checked', async () => {
    const context = await startWithoutSheets()
    sharing(context)
    context.google.state.fail.meta = 'offline'
    await userEvent.click(openSharedButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('고른 시트를 확인하지 못했어요')
    expect(connection.read()).toBeNull()
    expect(creations(context.google)).toHaveLength(0)
  })

  it('does nothing when the picker is cancelled', async () => {
    const { google, picker } = await startWithoutSheets()
    const before = google.calls.length
    await userEvent.click(openSharedButton())
    expect(picker.pickShared).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: '처음이신가요?' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(google.calls).toHaveLength(before)
    expect(connection.read()).toBeNull()
  })

  it('does not connect after the screen was left during the check', async () => {
    const context = await startWithoutSheets()
    sharing(context)
    let answer!: () => void
    context.google.state.before.meta = () => new Promise<void>((resolve) => (answer = resolve))
    await userEvent.click(openSharedButton())
    await click('취소')
    await act(async () => answer())
    await tick()
    expect(screen.getByRole('button', { name: '시작하기' })).toBeInTheDocument()
    expect(connection.read()).toBeNull()
  })
})

/** 월별 순자산 기록(앱이 스스로 쓴다)을 뺀, 써진 탭 */
const edits = (google: ReturnType<typeof fakeGoogle>) => google.written().filter((tab) => tab !== 'snapshots')

describe('opening a shared sheet from the settings', () => {
  async function openMenu(token: string | null = TOKEN) {
    const context = setup({ token })
    connected()
    context.view()
    await tabs()
    await tick()
    await click('설정')
    return context
  }

  it('moves to the picked sheet and drops the previous cache', async () => {
    const context = await openMenu()
    const { google, picker } = context
    expect(picker.prepare).toHaveBeenCalled()
    sharing(context)
    // 이전 시트를 연 뒤의 월별 기록이 끝나기를 기다린다.
    await waitFor(() => expect(google.written()).toEqual(['snapshots']))
    const before = google.writes().length
    // 새 시트를 읽지 못해도 이전 시트의 보관본을 보여주지 않고, 초대받은 시트로 다룬다.
    google.state.fail.read = 404
    await userEvent.click(openSharedButton())
    expect(await screen.findByText(/처음 한 번 파일 선택에서 이 시트를 골라 주세요/)).toBeInTheDocument()
    expect(screen.queryByText('2억 5,200만원')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(connection.read()).toMatchObject({ sheetId: OTHER })
    expect(location.hash).toBe(`#s=${OTHER}`)
    expect(cache.read(SHEET_ID)).toBeNull()
    expect(google.writes().slice(before)).toEqual([])
  })

  it('shows the data of the new sheet', async () => {
    const context = await openMenu()
    const { google } = context
    sharing(context)
    google.sheet.owners[1]![1] = '새 시트 사람'
    await userEvent.click(openSharedButton())
    expect(await screen.findByRole('button', { name: '새 시트 사람' })).toBeInTheDocument()
    expect(cache.read(OTHER)!.owners[0]!.name).toBe('새 시트 사람')
    expect(cache.read(SHEET_ID)).toBeNull()
    expect(google.calls.some((c) => c.url.pathname.includes(OTHER))).toBe(true)
  })

  it('keeps the connection and the cache for a file without the app tabs', async () => {
    const context = await openMenu()
    sharing(context, { ...portfolioFile(OTHER), tabs: ['test'] })
    await userEvent.click(openSharedButton())
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(NOT_APP)
    expect(connection.read()!.sheetId).toBe(SHEET_ID)
    expect(location.hash).toBe(`#s=${SHEET_ID}`)
    expect(cache.read(SHEET_ID)).not.toBeNull()
    expect(creations(context.google)).toHaveLength(0)
  })

  it('does nothing when the picker is cancelled', async () => {
    const { picker } = await openMenu()
    await userEvent.click(openSharedButton())
    expect(picker.pickShared).toHaveBeenCalledTimes(1)
    expect(within(dialog()).queryByRole('alert')).toBeNull()
    expect(connection.read()!.sheetId).toBe(SHEET_ID)
    expect(cache.read(SHEET_ID)).not.toBeNull()
  })

  it('asks to log in within the tap and shows why it failed', async () => {
    const { request, picker } = await openMenu(null)
    request.mockRejectedValueOnce(new Error('로그인 창이 닫혔어요.'))
    fireEvent.click(openSharedButton())
    expect(request).toHaveBeenCalledTimes(1)
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('로그인 창이 닫혔어요.')
    expect(picker.pickShared).not.toHaveBeenCalled()
  })

  it('ignores the old home screen link of the previous sheet on the next launch', async () => {
    const context = setup()
    connected()
    // 홈 화면 아이콘은 내 시트의 주소로 열린다.
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    const first = context.view()
    await tabs()
    await tick()
    await click('설정')
    sharing(context)
    await userEvent.click(openSharedButton())
    await waitFor(() => expect(connection.read()).toMatchObject({ sheetId: OTHER }))
    first.unmount()
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    const second = context.view()
    await tabs()
    expect(screen.queryByRole('button', { name: '새 시트로 바꾸기' })).toBeNull()
    expect(connection.read()!.sheetId).toBe(OTHER)
    expect(location.hash).toBe(`#s=${OTHER}`)

    // 일부러 내 시트로 돌아가면 다시 그 시트를 연다.
    await tick()
    await click('설정')
    context.google.state.files = [portfolioFile(SHEET_ID), portfolioFile(OTHER)]
    context.picker.pickShared.mockResolvedValue(SHEET_ID)
    await userEvent.click(openSharedButton())
    await waitFor(() => expect(connection.read()).toMatchObject({ sheetId: SHEET_ID }))
    second.unmount()
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    context.view()
    await tabs()
    expect(connection.read()!.sheetId).toBe(SHEET_ID)
    expect(location.hash).toBe(`#s=${SHEET_ID}`)
  })

  it('closes the menu and keeps everything when the open sheet is picked again', async () => {
    const context = await openMenu()
    const { google, picker } = context
    google.state.files = [portfolioFile(SHEET_ID)]
    picker.pickShared.mockResolvedValue(SHEET_ID)
    await waitFor(() => expect(google.written()).toEqual(['snapshots']))
    const before = google.calls.length
    await userEvent.click(openSharedButton())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(google.calls).toHaveLength(before)
    expect(cache.read(SHEET_ID)).not.toBeNull()
    expect(connection.read()).toEqual({ sheetId: SHEET_ID, role: 'editor' })
    expect(screen.getByText('2억 5,200만원')).toBeInTheDocument()
  })

  it('is not offered in the demo', async () => {
    const { view } = setup({ token: null })
    view()
    await click('체험하기')
    await tabs()
    await click('설정')
    expect(screen.queryByRole('button', { name: '초대받은 시트 열기' })).toBeNull()
  })
})

describe('invited viewer before picking the file', () => {
  const FIRST = /처음 한 번 파일 선택에서 이 시트를 골라 주세요/

  it('is told to pick the file as the next step, then sees the sheet', async () => {
    const { view, google, picker } = setup({ token: null })
    // drive.file에서는 고르기 전의 공유 파일은 읽히지 않고 Drive에도 보이지 않는다.
    google.state.fail.read = 404
    google.state.canEdit = false
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    view()
    await click('Google로 계속')
    expect(await screen.findByText(FIRST)).toBeInTheDocument()
    expect(screen.getByRole('main')).not.toHaveTextContent('이 시트를 열 수 없어요')
    expect(screen.getByRole('main')).toHaveTextContent(ACCESS)
    expect(screen.getByRole('button', { name: '파일 선택' })).toHaveClass('primary')
    expect(screen.getByRole('button', { name: '다른 계정으로 로그인' })).not.toHaveClass('primary')
    picker.pick.mockImplementationOnce(async () => {
      google.state.fail.read = undefined
      return true
    })
    await click('파일 선택')
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
    await click('계속')
    await tabs()
    expect(plus()).toBeNull()
  })

  it('does not call it a first step once the sheet has been read', async () => {
    const { view, google } = setup()
    connected('viewer')
    google.state.fail.read = 404
    view()
    expect(await screen.findByText(new RegExp(ACCESS))).toBeInTheDocument()
    expect(screen.queryByText(FIRST)).toBeNull()
  })

  it('does not call it a first step for the own sheet just opened', async () => {
    const { view, google } = setup()
    google.state.files = [portfolioFile(SHEET_ID)]
    google.state.fail.read = 404
    view()
    await click('시작하기')
    expect(await screen.findByText(new RegExp(ACCESS))).toBeInTheDocument()
    expect(screen.queryByText(FIRST)).toBeNull()
  })
})

describe('invite link', () => {
  it('logs in, loads the sheet and keeps the link in the address', async () => {
    const { view, request } = setup({ token: null })
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    view()
    expect(screen.queryByRole('button', { name: '시작하기' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Google로 계속' }))
    expect(request).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('heading', { name: '홈 화면에 추가' })).toBeInTheDocument()
    await click('계속')
    await tabs()
    expect(connection.read()).toMatchObject({ sheetId: SHEET_ID, role: 'editor' })
    expect(location.hash).toBe(`#s=${SHEET_ID}`)
  })

  it('follows a link entered into the open page', () => {
    const { view } = setup({ token: null })
    view()
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    act(() => void window.dispatchEvent(new HashChangeEvent('hashchange')))
    expect(screen.getByRole('button', { name: 'Google로 계속' })).toBeInTheDocument()
  })

  it('ignores a malformed link', () => {
    const { view } = setup({ token: null })
    history.replaceState(null, '', '/#s=../etc')
    view()
    expect(screen.getByRole('button', { name: '시작하기' })).toBeInTheDocument()
  })

  it('asks before switching to another sheet', async () => {
    const { view, google } = setup()
    connected()
    history.replaceState(null, '', `/#s=${OTHER}`)
    view()
    expect(screen.getByRole('main')).toHaveTextContent('다른 시트')
    expect(google.calls).toHaveLength(0)
    expect(connection.read()!.sheetId).toBe(SHEET_ID)
    await click('새 시트로 바꾸기')
    await tabs()
    expect(connection.read()).toMatchObject({ sheetId: OTHER, dismissed: SHEET_ID })
    expect(cache.read(SHEET_ID)).toBeNull()
    expect(google.calls.some((c) => c.url.pathname.includes(OTHER))).toBe(true)
  })

  it('can keep the current sheet and does not ask again for that link', async () => {
    const { view } = setup()
    connected()
    history.replaceState(null, '', `/#s=${OTHER}`)
    const first = view()
    await click('지금 시트 유지')
    await tabs()
    expect(connection.read()!.sheetId).toBe(SHEET_ID)
    expect(location.hash).toBe(`#s=${SHEET_ID}`)
    first.unmount()
    history.replaceState(null, '', `/#s=${OTHER}`)
    view()
    await tabs()
  })
})

describe('opening a connected app', () => {
  it('uses the stored sheet without a link and shows the cache with its time before any login', async () => {
    const { view, request, google } = setup({ token: null })
    connected()
    view()
    await tabs()
    expect(screen.getByRole('main')).toHaveTextContent(/\d+월 \d+일 \d{2}:\d{2} 기준 저장해 둔 데이터/)
    expect(request).not.toHaveBeenCalled()
    expect(google.calls).toHaveLength(0)
    expect(location.hash).toBe(`#s=${SHEET_ID}`)
    expect(plus()).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Google로 계속' }))
    expect(request).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByRole('main')).not.toHaveTextContent('저장해 둔 데이터'))
  })

  it('shows the cache read only when loading fails, and edits again after a retry', async () => {
    const { view, google } = setup()
    connected()
    google.state.fail.read = 'offline'
    view()
    await tabs()
    expect(await screen.findByText(/지금은 수정할 수 없어요/)).toBeInTheDocument()
    expect(screen.getByText('2억 5,200만원')).toBeInTheDocument()
    expect(plus()).toBeNull()
    expect(screen.queryByRole('button', { name: '명의 편집' })).toBeNull()
    google.state.fail.read = undefined
    google.state.fail.role = undefined
    await click('다시 시도')
    await waitFor(() => expect(screen.queryByText(/지금은 수정할 수 없어요/)).toBeNull())
    expect(plus()).toBeInTheDocument()
  })

  it('is read only while the device is offline', async () => {
    const { view } = setup({ token: null })
    connected()
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    view()
    await tabs()
    expect(screen.getByRole('main')).toHaveTextContent('지금은 수정할 수 없어요')
    expect(plus()).toBeNull()
    online.mockReturnValue(true)
    act(() => void window.dispatchEvent(new Event('online')))
    expect(plus()).toBeInTheDocument()
  })

  it('keeps a viewer read only', async () => {
    const { view, google } = setup()
    google.state.canEdit = false
    connected('viewer')
    view()
    await tabs()
    await tick()
    expect(plus()).toBeNull()
    await click('설정')
    expect(screen.queryByRole('button', { name: '가족 초대' })).toBeNull()
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
  })
})

describe('saving with an expired login', () => {
  it('requests the login within the save tap when there is no token', async () => {
    const { view, request, google } = setup({ token: null })
    connected()
    view()
    await tabs()
    await fillCash('새 통장')
    fireEvent.click(within(dialog()).getByRole('button', { name: '저장' }))
    expect(request).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(names(google.rows('assets')).filter((n) => n === '새 통장')).toHaveLength(1)
  })

  it('keeps the form open with its input when the login popup fails', async () => {
    const { view, request } = setup({ token: null })
    request.mockRejectedValueOnce(new Error('로그인 팝업이 열리지 않았어요.'))
    connected()
    view()
    await tabs()
    await fillCash('새 통장')
    await save()
    expect(await screen.findByText('로그인 팝업이 열리지 않았어요.')).toBeInTheDocument()
    expect(screen.getByLabelText('이름')).toHaveValue('새 통장')
  })

  it('offers to log in again and runs the same save once', async () => {
    const { view, request, google } = setup()
    connected()
    view()
    await tabs()
    await tick()
    await fillCash('새 통장')
    google.state.fail.commit = 401
    await save()
    const prompt = await screen.findByRole('dialog', { name: '다시 로그인' })
    expect(screen.getByLabelText('이름')).toHaveValue('새 통장')
    expect(request).not.toHaveBeenCalled()
    google.state.fail.commit = undefined
    fireEvent.click(within(prompt).getByRole('button', { name: 'Google로 계속' }))
    expect(request).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(names(google.rows('assets')).filter((n) => n === '새 통장')).toHaveLength(1)
  })

  it('shows a failed re-login in the prompt and keeps the input after cancel', async () => {
    const { view, request, google } = setup()
    connected()
    view()
    await tabs()
    await tick()
    await fillCash('새 통장')
    google.state.fail.commit = 401
    await save()
    const prompt = await screen.findByRole('dialog', { name: '다시 로그인' })
    request.mockRejectedValueOnce(new Error('로그인 창이 닫혔어요.'))
    await userEvent.click(within(prompt).getByRole('button', { name: 'Google로 계속' }))
    expect(within(prompt).getByText('로그인 창이 닫혔어요.')).toBeInTheDocument()
    await userEvent.click(within(prompt).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog', { name: '다시 로그인' })).toBeNull()
    expect(screen.getByLabelText('이름')).toHaveValue('새 통장')
  })
})

describe('other edits without a login', () => {
  it('keeps a typed owner name when the login popup fails', async () => {
    const { view, request } = setup({ token: null })
    connected()
    view()
    await tabs()
    await click('명의 편집')
    request.mockRejectedValueOnce(new Error('로그인 창이 닫혔어요.'))
    await type('이름 1', '새 이름')
    await userEvent.tab()
    expect(await screen.findByText('로그인 창이 닫혔어요.')).toBeInTheDocument()
    expect(screen.getByLabelText('이름 1')).toHaveValue('새 이름')
  })

  it('does not report a price lookup as missing before the login', async () => {
    const { view } = setup({ token: null })
    connected()
    view()
    await tabs()
    await click('자산 추가')
    await type('종목코드', '005930')
    await act(() => new Promise<void>((r) => setTimeout(r, 700)))
    expect(dialog()).not.toHaveTextContent('시세를 확인하는 중')
    expect(dialog()).not.toHaveTextContent('조회된 종목')
    expect(dialog()).not.toHaveTextContent('코드와 구분을 확인해 주세요. 그대로')
  })
})

describe('sheet access', () => {
  it('explains it, lets the file be picked and retries', async () => {
    const { view, google, picker } = setup()
    connection.save({ sheetId: SHEET_ID, role: 'viewer' })
    google.state.fail.read = 403
    view()
    expect(await screen.findByText(new RegExp(ACCESS))).toBeInTheDocument()
    expect(picker.prepare).toHaveBeenCalled()
    picker.pick.mockImplementationOnce(async () => {
      google.state.fail.read = undefined
      return true
    })
    await click('파일 선택')
    expect(picker.pick).toHaveBeenCalledWith(SHEET_ID, TOKEN)
    await tabs()
    expect(screen.queryByText(new RegExp(ACCESS))).toBeNull()
  })

  it('can log in with another account', async () => {
    const { view, google, request, tokens } = setup()
    connected()
    google.state.fail.read = 404
    view()
    expect(await screen.findByText(new RegExp(ACCESS))).toBeInTheDocument()
    const signOut = vi.spyOn(tokens, 'signOut')
    google.state.fail.read = undefined
    fireEvent.click(screen.getByRole('button', { name: '다른 계정으로 로그인' }))
    expect(signOut).toHaveBeenCalled()
    expect(request).toHaveBeenCalledWith({ selectAccount: true })
    await waitFor(() => expect(screen.queryByText(new RegExp(ACCESS))).toBeNull())
  })

  it('can disconnect from a sheet that cannot be opened', async () => {
    const { view, google } = setup()
    connection.save({ sheetId: SHEET_ID, role: 'viewer' })
    google.state.fail.read = 403
    view()
    await screen.findByText(new RegExp(ACCESS))
    await click('연결 해제')
    expect(screen.getByRole('button', { name: '시작하기' })).toBeInTheDocument()
    expect(connection.read()).toBeNull()
  })
})

describe('logout', () => {
  it('removes the token, the cache and the stored sheet', async () => {
    const { view, tokens } = setup()
    connected()
    view()
    await tabs()
    await tick()
    await click('설정')
    await click('로그아웃')
    await click('로그아웃하기')
    expect(screen.getByRole('button', { name: '시작하기' })).toBeInTheDocument()
    expect(cache.read(SHEET_ID)).toBeNull()
    expect(connection.read()).toBeNull()
    expect(tokens.peek()).toBeNull()
    expect(location.hash).toBe('')
  })
})

describe('logout notice', () => {
  it('says that an invited sheet can be opened again without the link', async () => {
    const { view } = setup()
    connected()
    view()
    await tabs()
    await tick()
    await click('설정')
    await click('로그아웃')
    expect(dialog()).toHaveTextContent('초대받은 시트 열기')
    expect(dialog()).not.toHaveTextContent('링크가 필요해요')
  })
})

describe('family invite', () => {
  async function openInvite() {
    const context = setup()
    connected()
    context.view()
    await tabs()
    await tick()
    await click('설정')
    await click('가족 초대')
    return context
  }

  it('says that the invited account can see and edit', async () => {
    await openInvite()
    expect(dialog()).toHaveTextContent('입력한 Google 계정은 이 시트의 자산을 보고 고칠 수 있어요.')
    expect(dialog()).not.toHaveTextContent('보기만')
  })

  it.each(['someone else owns the sheet', 'the owner cannot be checked'])('is not offered to an editor when %s', async (why) => {
    const { view, google } = setup()
    if (why === 'someone else owns the sheet') google.state.ownedByMe = false
    else google.state.fail.owned = 500
    connected()
    view()
    await tabs()
    await tick()
    expect(screen.queryByText(/지금은 수정할 수 없어요/)).toBeNull()
    expect(plus()).toBeInTheDocument()
    await click('설정')
    expect(screen.queryByRole('button', { name: '가족 초대' })).toBeNull()
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
  })

  it('lets an invited editor add after opening the link', async () => {
    const { view, google } = setup({ token: null })
    google.state.ownedByMe = false
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    view()
    await click('Google로 계속')
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
    await click('계속')
    await tabs()
    expect(plus()).toBeInTheDocument()
    await click('설정')
    expect(screen.queryByRole('button', { name: '가족 초대' })).toBeNull()
  })

  it('refuses a wrong address', async () => {
    const { google } = await openInvite()
    await type('Google 계정 이메일', 'family')
    await click('초대하기')
    expect(screen.getByText(/올바른 Google 계정 이메일/)).toBeInTheDocument()
    expect(google.invited()).toEqual([])
  })

  it('grants edit access and offers to copy and share the link', async () => {
    const share = vi.fn(async () => {})
    const writeText = vi.fn(async () => {})
    const { google } = await openInvite()
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    await type('Google 계정 이메일', 'family@example.com')
    await click('초대하기')
    const link = `${location.origin}/#s=${SHEET_ID}`
    expect(await screen.findByText(link)).toBeInTheDocument()
    expect(dialog()).toHaveTextContent('초대했어요. 아래 링크를 보내 주세요.')
    expect(google.invited()).toEqual([{ type: 'user', role: 'writer', emailAddress: 'family@example.com' }])
    expect(dialog()).toHaveTextContent('처음 한 번 파일 선택에서 이 시트를 고르')
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: '링크 복사' }))
    expect(writeText).toHaveBeenCalledWith(link)
    await screen.findByText('링크를 복사했어요')
    fireEvent.click(screen.getByRole('button', { name: '공유하기' }))
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: link }))
    Reflect.deleteProperty(navigator, 'share')
  })

  it('does not call it invited when the person stays a viewer', async () => {
    const { google } = await openInvite()
    google.state.invitedRole = 'reader'
    await type('Google 계정 이메일', 'family@example.com')
    await click('초대하기')
    expect(await within(dialog()).findByText(/공유 설정을 열어 그 사람을 편집자로 바꿔 주세요/)).toBeInTheDocument()
    expect(dialog()).not.toHaveTextContent('초대했어요')
  })

  it('requests a login within the tap when there is no token', async () => {
    const { request, tokens, google } = await openInvite()
    tokens.signOut()
    await type('Google 계정 이메일', 'family@example.com')
    fireEvent.click(screen.getByRole('button', { name: '초대하기' }))
    expect(request).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(google.invited()).toHaveLength(1))
  })
})

describe('editing what the other person deleted', () => {
  /** 정기예금 수정 창을 연 뒤 다른 사람이 그 행을 지운다. */
  async function openDeleted() {
    const context = setup()
    connected()
    context.view()
    await tabs()
    await tick()
    await click(/^.?예\/적금\s*\d+개 항목/)
    await click(/^예?정기예금/)
    const rows = context.google.sheet.assets
    rows.splice(rows.findIndex((r) => r[0] === 'asset-deposit'), 1)
    return context
  }

  const staleRow = () => within(screen.getByRole('main')).queryByRole('button', { name: /^예?정기예금/ })

  it('keeps the form open with the reason and does not bring the item back', async () => {
    const { google } = await openDeleted()
    expect(staleRow()).not.toBeNull()
    await type('금액(만원)', '3,000')
    await userEvent.click(within(dialog()).getByRole('button', { name: '저장' }))
    expect(await screen.findByText('다른 곳에서 삭제한 항목이에요. 창을 닫고 확인해 주세요.')).toBeInTheDocument()
    await waitFor(() => expect(staleRow()).toBeNull())
    expect(screen.getByLabelText('금액(만원)')).toHaveValue('3,000')
    expect(google.rows('assets').map((r) => r[0])).not.toContain('asset-deposit')
    expect(edits(google)).toEqual([])
  })

  it('offers no undo when deleting it, and removes the stale row', async () => {
    const { google } = await openDeleted()
    await userEvent.click(within(dialog()).getByRole('button', { name: '삭제' }))
    expect(await screen.findByText('다른 곳에서 삭제한 항목이에요. 창을 닫고 확인해 주세요.')).toBeInTheDocument()
    await waitFor(() => expect(staleRow()).toBeNull())
    expect(screen.queryByRole('button', { name: '실행 취소' })).toBeNull()
    expect(edits(google)).toEqual([])
  })
})
