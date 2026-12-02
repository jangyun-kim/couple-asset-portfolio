import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTokenProvider, DRIVE_FILE_SCOPE, loadGoogleScript } from '../../../src/data/google/auth'

interface Config {
  client_id: string
  scope: string
  callback(r: Record<string, unknown>): void
  error_callback(e: { type?: string }): void
}

let config: Config
let requested: number

function installGis() {
  requested = 0
  vi.stubGlobal('google', {
    accounts: {
      oauth2: {
        initTokenClient: (c: Config) => {
          config = c
          return { requestAccessToken: () => requested++ }
        },
      },
    },
  })
}

const ok = { access_token: 'fake-token', expires_in: '3599', scope: DRIVE_FILE_SCOPE }
let time = 1_000_000
const create = (clientId = 'fake-client') => createTokenProvider({ clientId, now: () => time })

beforeEach(() => {
  localStorage.clear()
  time = 1_000_000
  installGis()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.head.querySelectorAll('script').forEach((s) => s.remove())
})

describe('token provider', () => {
  it('can ask GIS to show the account chooser', () => {
    const prompts: unknown[] = []
    vi.stubGlobal('google', {
      accounts: { oauth2: { initTokenClient: () => ({ requestAccessToken: (o?: unknown) => prompts.push(o) }) } },
    })
    const tokens = create()
    void tokens.request()
    void tokens.request({ selectAccount: true })
    expect(prompts).toEqual([undefined, { prompt: 'select_account' }])
  })

  it('asks GIS before returning, with only the drive.file scope', async () => {
    const tokens = create()
    const pending = tokens.request()
    // 팝업이 막히지 않으려면 호출한 그 자리에서 요청해야 한다.
    expect(requested).toBe(1)
    expect(config.scope).toBe('https://www.googleapis.com/auth/drive.file')
    expect(config.client_id).toBe('fake-client')
    config.callback(ok)
    await expect(pending).resolves.toBe('fake-token')
    expect(tokens.peek()).toBe('fake-token')
  })

  it('keeps the token on the device until 60 seconds before it expires', async () => {
    const pending = create().request()
    config.callback(ok)
    await pending
    const reopened = create()
    time += (3599 - 61) * 1000
    expect(reopened.peek()).toBe('fake-token')
    time += 1000
    expect(reopened.peek()).toBeNull()
  })

  it('forgets the token on sign out', async () => {
    const tokens = create()
    const pending = tokens.request()
    config.callback(ok)
    await pending
    tokens.signOut()
    expect(tokens.peek()).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it.each([
    ['popup_closed', '닫'],
    ['popup_failed_to_open', '팝업'],
    ['unknown', '로그인'],
  ])('rejects in Korean on %s', async (type, word) => {
    const pending = create().request()
    config.error_callback({ type })
    await expect(pending).rejects.toThrow(word)
  })

  it.each([
    { error: 'access_denied' },
    { ...ok, scope: 'openid' },
    { ...ok, access_token: '' },
    { ...ok, expires_in: 'x' },
  ])('rejects an unusable response: %o', async (response) => {
    const tokens = create()
    const pending = tokens.request()
    config.callback(response)
    await expect(pending).rejects.toThrow(/[가-힣]/)
    expect(tokens.peek()).toBeNull()
  })

  it('rejects when GIS throws', async () => {
    vi.stubGlobal('google', {
      accounts: {
        oauth2: {
          initTokenClient: () => {
            throw new Error('boom')
          },
        },
      },
    })
    await expect(create().request()).rejects.toThrow(/[가-힣]/)
  })

  it('rejects without a client id', async () => {
    await expect(create('').request()).rejects.toThrow('클라이언트 ID')
    expect(requested).toBe(0)
  })

  it('treats broken stored data as signed out', () => {
    const tokens = create()
    for (const raw of ['x', 'null', '{"token":1,"expiresAt":9e15}', '{"token":"a"}']) {
      localStorage.setItem('fund.token', raw)
      expect(tokens.peek()).toBeNull()
    }
  })

  it('still works for this visit when storage is unavailable, without logging', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError')
      })
    }
    const tokens = create()
    const pending = tokens.request()
    config.callback(ok)
    await pending
    expect(tokens.peek()).toBe('fake-token')
    tokens.signOut()
    expect(tokens.peek()).toBeNull()
    for (const log of logs) expect(log).not.toHaveBeenCalled()
  })
})

describe('GIS script', () => {
  const scripts = () => [...document.querySelectorAll('script')]

  // jsdom은 외부 스크립트를 실행하지 않으므로 load와 error를 직접 알린다.
  it('is loaded ahead of time, once, from accounts.google.com', async () => {
    vi.stubGlobal('google', undefined)
    create()
    const first = loadGoogleScript()
    loadGoogleScript()
    expect(scripts().map((s) => s.src)).toEqual(['https://accounts.google.com/gsi/client'])
    installGis()
    scripts()[0]!.onload!(new Event('load'))
    await first
  })

  it('asks to try again while it is not ready, and retries a failed load', async () => {
    vi.stubGlobal('google', undefined)
    const tokens = create()
    const loading = loadGoogleScript()
    await expect(tokens.request()).rejects.toThrow('잠시 후')
    scripts()[0]!.onerror!(new Event('error'))
    await expect(loading).rejects.toThrow(/[가-힣]/)
    expect(scripts()).toEqual([])
    const again = loadGoogleScript()
    expect(scripts()).toHaveLength(1)
    scripts()[0]!.onerror!(new Event('error'))
    await expect(again).rejects.toThrow()
  })
})
