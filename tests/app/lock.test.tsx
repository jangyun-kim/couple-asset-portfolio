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

const lockScreen = () => screen.queryByRole('dialog', { name: '잠금 화면' })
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
    expect(lockScreen()).toHaveTextContent('Google 시트는 그대로 남아요')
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

describe('app lock settings', () => {
  const settings = () => screen.getByRole('dialog', { name: '앱 잠금' })
  const openSettings = async () => {
    await click('설정')
    await click('앱 잠금')
  }
  const turnOn = async (first = PIN, second = first) => {
    await openSettings()
    expect(screen.getByText('새 비밀번호')).toBeInTheDocument()
    await enter(first)
    await screen.findByText('한 번 더 입력하세요')
    await enter(second)
  }

  async function opened(role: 'editor' | 'viewer' = 'editor', locked = false) {
    connected(role)
    if (locked) await appLock.set(PIN)
    const made = setup()
    if (role === 'viewer') made.google.state.canEdit = false
    const rendered = made.view()
    if (locked) await unlock()
    await screen.findByRole('navigation')
    return { ...made, rendered }
  }

  it('turns the lock on and asks for it the next time the app opens', async () => {
    const { rendered, view } = await opened()
    await openSettings()
    expect(settings()).toHaveTextContent('Google 드라이브에서 시트를 여는 것은 막지 못해요')
    await click('완료')
    await turnOn()
    expect(await screen.findByText('앱 잠금을 켰어요')).toBeInTheDocument()
    expect(appLock.state()).toBe('on')
    expect(lockScreen()).toBeNull()
    rendered.unmount()
    view()
    expect(screen.getByRole('group', { name: '숫자판' })).toBeInTheDocument()
    expect(veiled()).toBe(true)
  })

  it('does not turn on when the two entries differ', async () => {
    await opened()
    await turnOn(PIN, BAD)
    expect(await screen.findByRole('alert')).toHaveTextContent('두 번 입력한 숫자가 달라요. 처음부터 다시 입력해 주세요.')
    expect(screen.getByText('새 비밀번호')).toBeInTheDocument()
    expect(appLock.state()).toBe('off')
  })

  it('says so when the device cannot keep the lock', async () => {
    await opened()
    await openSettings()
    await enter(PIN)
    await screen.findByText('한 번 더 입력하세요')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    await enter(PIN)
    expect(await screen.findByText('이 기기에서는 잠금을 켤 수 없어요.')).toBeInTheDocument()
    expect(appLock.state()).toBe('off')
  })

  it('turns off only with the current pin', async () => {
    await opened('editor', true)
    await openSettings()
    await click('잠금 끄기')
    await enter(BAD)
    expect(await screen.findByText('비밀번호가 맞지 않아요.')).toBeInTheDocument()
    expect(appLock.state()).toBe('on')
    await enter(PIN)
    expect(await screen.findByText('앱 잠금을 껐어요')).toBeInTheDocument()
    expect(appLock.state()).toBe('off')
  })

  it('changes the pin only with the current one', async () => {
    const NEW = '246802'
    await opened('editor', true)
    await openSettings()
    await click('비밀번호 바꾸기')
    await enter(BAD)
    expect(await screen.findByText('비밀번호가 맞지 않아요.')).toBeInTheDocument()
    expect(screen.queryByText('새 비밀번호')).toBeNull()
    await enter(PIN)
    await screen.findByText('새 비밀번호')
    await enter(NEW)
    await screen.findByText('한 번 더 입력하세요')
    await enter(NEW)
    expect(await screen.findByText('비밀번호를 바꿨어요')).toBeInTheDocument()
    expect(await appLock.check(PIN)).toBe('wrong')
    expect(await appLock.check(NEW)).toBe('ok')
  })

  it('is offered to a viewer too', async () => {
    await opened('viewer')
    await click('설정')
    expect(screen.getByRole('button', { name: '앱 잠금' })).toBeInTheDocument()
  })

  it('is not offered in the demo', async () => {
    setup({ token: null }).view()
    await click('체험하기')
    await screen.findByRole('navigation')
    await click('설정')
    expect(screen.getByRole('button', { name: '체험 종료' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '앱 잠금' })).toBeNull()
  })

  it('stays on after logging out', async () => {
    await opened('editor', true)
    await click('설정')
    await click('로그아웃')
    await click('로그아웃하기')
    expect(await screen.findByRole('button', { name: '시작하기' })).toBeInTheDocument()
    expect(appLock.state()).toBe('on')
  })
})

describe('app lock edges', () => {
  const keys = (text: string) => userEvent.keyboard(text)

  it('stays covered when the check finishes while the app is going away', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    let finish!: () => void
    vi.spyOn(appLock, 'check').mockImplementation(() => new Promise((resolve) => (finish = () => resolve('ok'))))
    await enter(PIN)
    show('hidden')
    await act(async () => finish())
    expect(lockScreen()).toBeNull()
    expect(veiled()).toBe(true)
    show('visible')
    expect(veiled()).toBe(false)
  })

  it('opens when the lock was removed in another tab', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    localStorage.removeItem('fund.lock')
    await unlock()
    expect(veiled()).toBe(false)
  })

  it('takes digits and backspace from a keyboard', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    await keys('9{Backspace}')
    expect(screen.getByLabelText('0자리 입력')).toBeInTheDocument()
    await keys(PIN)
    await waitFor(() => expect(lockScreen()).toBeNull())
  })

  it('gives keyboard digits only to the lock screen, not to a pad covered by it', async () => {
    connected()
    setup().view()
    await screen.findByRole('navigation')
    await click('설정')
    await click('앱 잠금')
    await appLock.set(PIN)
    away(61_000)
    await keys('12')
    const covered = screen.getByRole('dialog', { name: '앱 잠금' })
    expect(within(covered).getByLabelText('0자리 입력')).toBeInTheDocument()
    expect(within(lockScreen()!).getByLabelText('2자리 입력')).toBeInTheDocument()
  })

  it('does not close the settings while the new pin is being saved', async () => {
    connected()
    setup().view()
    await screen.findByRole('navigation')
    await click('설정')
    await click('앱 잠금')
    let finish!: (saved: boolean) => void
    vi.spyOn(appLock, 'set').mockImplementation(() => new Promise<boolean>((resolve) => (finish = resolve)))
    await enter(PIN)
    await screen.findByText('한 번 더 입력하세요')
    await enter(PIN)
    await click('완료')
    expect(screen.getByRole('dialog', { name: '앱 잠금' })).toBeInTheDocument()
    await act(async () => finish(true))
    expect(screen.queryByRole('dialog', { name: '앱 잠금' })).toBeNull()
  })

  it('says a change failed when the new pin cannot be kept', async () => {
    connected()
    await appLock.set(PIN)
    setup().view()
    await unlock()
    await screen.findByRole('navigation')
    await click('설정')
    await click('앱 잠금')
    await click('비밀번호 바꾸기')
    await enter(PIN)
    await screen.findByText('새 비밀번호')
    vi.spyOn(appLock, 'set').mockResolvedValue(false)
    await enter(PIN)
    await screen.findByText('한 번 더 입력하세요')
    await enter(PIN)
    expect(await screen.findByText('이 기기에서는 비밀번호를 바꾸지 못했어요.')).toBeInTheDocument()
  })
})
