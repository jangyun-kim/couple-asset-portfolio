import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import html from '../../spike/index.html?raw'

const click = (id: string) => document.getElementById(id)!.click()
const field = (id: string) => document.getElementById(id) as HTMLInputElement
const logText = () => document.getElementById('log')!.textContent ?? ''

const requestAccessToken = vi.fn()
let config: any
const fetchMock = vi.fn()

describe('사전 테스트 페이지', () => {
  beforeAll(async () => {
    document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML
    vi.stubGlobal('google', {
      accounts: {
        oauth2: {
          initTokenClient: (options: any) => {
            config = options
            return { requestAccessToken }
          },
        },
      },
    })
    vi.stubGlobal('fetch', fetchMock)
    await import('../../spike/spike')
    field('client-id').value = '123-fake'
  })

  afterAll(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('클릭 안에서 바로 토큰을 요청한다', () => {
    click('login')
    expect(requestAccessToken).toHaveBeenCalledTimes(1)
    expect(config.scope).toBe('https://www.googleapis.com/auth/drive.file')
    expect(config.include_granted_scopes).toBe(false)
    config.callback({ access_token: 'fake', expires_in: 3600, scope: config.scope })
    expect(document.getElementById('token-status')!.textContent).toContain('만료 시각')
  })

  it('사용자 글자는 RAW로 쓴다', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ spreadsheetId: 'fake-sheet-id_000000000000' })),
    )
    click('create')
    await vi.waitFor(() => expect(logText()).toContain('시트를 만들었습니다'))
    fetchMock.mockResolvedValueOnce(new Response('{}'))
    click('write')
    await vi.waitFor(() => expect(logText()).toContain('쓰기 성공'))
    expect(fetchMock.mock.lastCall![0]).toContain('valueInputOption=RAW')
  })

  it('역할 확인이 404면 오류 원문과 함께 뜻을 알려준다', async () => {
    fetchMock.mockResolvedValueOnce(new Response('File not found', { status: 404 }))
    click('role')
    await vi.waitFor(() => expect(logText()).toContain('File not found'))
    expect(logText()).toContain('파일 선택기로 고르지 않은 파일')
  })

  it('강제 만료 뒤의 오류 원문을 글자로만 보여준다', async () => {
    click('expire')
    fetchMock.mockResolvedValueOnce(new Response('<img src=x> UNAUTHENTICATED', { status: 401 }))
    click('read')
    await vi.waitFor(() => expect(logText()).toContain('<img src=x> UNAUTHENTICATED'))
    expect(fetchMock.mock.lastCall![1].headers.Authorization).toBe('Bearer forced-expired-token')
    expect(document.querySelector('#log img')).toBeNull()
  })
})
