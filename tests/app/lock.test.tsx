import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App, { type Env } from '../../src/App'
import { cache } from '../../src/data/cache'
import { DEMO } from '../../src/data/demoData'
import { connection } from '../../src/data/google/connection'
import { appLock } from '../../src/state/appLock'
import { click, pick, type } from '../screens/helpers'
import { fakeGoogle, fakeTokens, SHEET_ID, TOKEN } from '../data/google/fakeGoogle'

const PIN = '135790'
const BAD = '000000'

function setup({ token = TOKEN as string | null } = {}) {
  const google = fakeGoogle(DEMO)
  const tokens = fakeTokens(token)
  const picker = { prepare: vi.fn(), pick: vi.fn(async () => true), pickShared: vi.fn(async (): Promise<string | null> => null) }
  const env: Env = { clientId: '123-fake', tokens, fetchFn: google.fetchFn, picker }
  const view = () => render(<App today="2026-12-02" env={env} />)
  return { google, tokens, view }
}

function connected(role: 'editor' | 'viewer' = 'editor') {
  connection.save({ sheetId: SHEET_ID, role })
  cache.write(SHEET_ID, DEMO)
}

let now = 0
let visibility: DocumentVisibilityState = 'visible'

function show(state: DocumentVisibilityState) {
  visibility = state
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

/** 다른 앱에 갔다가 ms 뒤에 돌아온다. */
function away(ms: number) {
  show('hidden')
  now += ms
  show('visible')
}

const lockScreen = () => screen.queryByRole('dialog', { name: '앱 잠금' })
const veiled = () => document.body.classList.contains('veiled')

async function enter(pin: string) {
  const pad = within(screen.getByRole('group', { name: '숫자판' }))
  for (const digit of pin) await userEvent.click(pad.getByRole('button', { name: digit }))
}

const unlock = async () => {
  await enter(PIN)
  await waitFor(() => expect(lockScreen()).toBeNull())
}

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/')
  now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
})
afterEach(() => {
  vi.restoreAllMocks()
  delete (document as { visibilityState?: unknown }).visibilityState
})

describe('lock screen', () => {
  it('does not appear without a lock, also after switching apps', async () => {
    connected()
    setup().view()
    await screen.findByRole('navigation')
    show('hidden')
    expect(veiled()).toBe(false)
    now += 120_000
    show('visible')
    expect(lockScreen()).toBeNull()
  })

  it('hides everything on start until the right pin', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    expect(lockScreen()).toBeInTheDocument()
    expect(veiled()).toBe(true)
    await enter(BAD)
    expect(await screen.findByRole('alert')).toHaveTextContent('비밀번호가 맞지 않아요.')
    expect(veiled()).toBe(true)
    await unlock()
    expect(veiled()).toBe(false)
    expect(await screen.findByRole('navigation')).toBeInTheDocument()
  })

  it('shows how long to wait after five wrong pins and takes no input meanwhile', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    for (let i = 0; i < 5; i++) {
      await enter(BAD)
      await waitFor(() => expect(JSON.parse(localStorage.getItem('fund.lock')!).fails).toBe(i + 1))
      await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    }
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('30초 뒤에 다시 입력해 주세요.'))
    expect(within(screen.getByRole('group', { name: '숫자판' })).getByRole('button', { name: '1' })).toBeDisabled()
    now += 30_000
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), { timeout: 2500 })
    await unlock()
  })

  it('erases the last digit', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    await enter('99')
    await click('지우기')
    expect(screen.getByLabelText('1자리 입력')).toBeInTheDocument()
    await click('지우기')
    await unlock()
  })

  it('locks only after more than a minute away, covering the screen meanwhile', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    await unlock()
    show('hidden')
    expect(veiled()).toBe(true)
    now += 60_000
    show('visible')
    expect(veiled()).toBe(false)
    expect(lockScreen()).toBeNull()
    away(61_000)
    expect(lockScreen()).toBeInTheDocument()
    expect(veiled()).toBe(true)
  })

  it('locks when the clock moved back while away', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    await unlock()
    away(-5_000)
    expect(lockScreen()).toBeInTheDocument()
  })

  it('stays locked when switching apps while locked', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    away(1_000)
    expect(lockScreen()).toBeInTheDocument()
    expect(veiled()).toBe(true)
  })

  it('keeps what was being typed', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    await unlock()
    await click('자산 추가')
    await pick('종류', '현금')
    await type('이름', '비상금')
    away(61_000)
    await unlock()
    expect(screen.getByLabelText('이름')).toHaveValue('비상금')
  })

  it('goes back from forgot without erasing anything', async () => {
    connected()
    await appLock.set(PIN)
    const { tokens, view } = setup()
    view()
    await click('비밀번호를 잊었어요')
    await click('돌아가기')
    expect(screen.getByRole('group', { name: '숫자판' })).toBeInTheDocument()
    expect(tokens.peek()).toBe(TOKEN)
    expect(connection.read()).not.toBeNull()
    expect(appLock.state()).toBe('on')
  })

  it.each([
    ['forgot', async () => void (await appLock.set(PIN))],
    ['a broken record', async () => localStorage.setItem('fund.lock', '{')],
  ])('starts over after %s, clearing this device and leaving the sheet alone', async (_, prepare) => {
    connected()
    await prepare()
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    const { google, tokens, view } = setup()
    view()
    await click('비밀번호를 잊었어요')
    expect(screen.getByRole('dialog', { name: '앱 잠금' })).toHaveTextContent('Google 시트는 그대로 남아요')
    const before = google.calls.length
    await click('지우고 처음부터')
    expect(await screen.findByRole('button', { name: '시작하기' })).toBeInTheDocument()
    expect(lockScreen()).toBeNull()
    expect(veiled()).toBe(false)
    expect(tokens.peek()).toBeNull()
    expect(cache.read(SHEET_ID)).toBeNull()
    expect(connection.read()).toBeNull()
    expect(appLock.state()).toBe('off')
    expect(location.hash).toBe('')
    expect(google.calls.slice(before)).toEqual([])
  })

  it('offers only forgot when the record is broken', () => {
    localStorage.setItem('fund.lock', '{')
    setup().view()
    expect(lockScreen()).toHaveTextContent('잠금 기록을 읽지 못했어요.')
    expect(screen.queryByRole('group', { name: '숫자판' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '비밀번호를 잊었어요' }))
  })
})
