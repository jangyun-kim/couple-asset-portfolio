/** Google Identity Services의 토큰 방식 로그인. 토큰은 기록(log)하지 않는다. */

import { LoginError } from '../repository'

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file'

const GIS_SCRIPT = 'https://accounts.google.com/gsi/client'
const KEY = 'fund.token'
/** 요청 도중에 만료되지 않게 이만큼 일찍 없는 것으로 본다. */
const MARGIN_MS = 60_000

export interface TokenProvider {
  /** 아직 쓸 수 있는 토큰. 없으면 null. */
  peek(): string | null
  /** 로그인 팝업을 연다. 팝업이 막히지 않게 탭 이벤트 안에서 기다림 없이 부른다. */
  request(options?: LoginOptions): Promise<string>
  /** 이 기기의 토큰을 지운다. */
  signOut(): void
}

export interface LoginOptions {
  /** 계정 고르기 화면을 보여준다. */
  selectAccount?: boolean
}

/** request()의 실패를 이유를 화면에 보여줄 수 있는 LoginError로 바꾼다. 탭 안에서 부른다. */
export function login(tokens: TokenProvider, options?: LoginOptions): Promise<string> {
  const requested = options ? tokens.request(options) : tokens.request()
  return requested.catch((error: unknown) => {
    throw new LoginError(error instanceof Error ? error.message : '로그인하지 못했어요. 다시 시도해 주세요.')
  })
}

interface TokenResponse {
  access_token?: string
  expires_in?: string | number
  scope?: string
  error?: string
}

interface OAuth2 {
  initTokenClient(config: {
    client_id: string
    scope: string
    callback(response: TokenResponse): void
    error_callback(error: { type?: string }): void
  }): { requestAccessToken(overrides?: { prompt: string }): void }
}

const oauth2 = (): OAuth2 | undefined => (globalThis as { google?: { accounts?: { oauth2?: OAuth2 } } }).google?.accounts?.oauth2

let script: Promise<void> | null = null

/** 로그인 스크립트를 미리 불러온다. 실패하면 reject하고, 다시 부르면 새로 시도한다. */
export function loadGoogleScript(): Promise<void> {
  if (oauth2()) return Promise.resolve()
  script ??= new Promise<void>((resolve, reject) => {
    const element = document.createElement('script')
    const fail = () => {
      script = null
      element.remove()
      reject(new Error('Google 로그인을 불러오지 못했어요. 네트워크를 확인해 주세요.'))
    }
    element.src = GIS_SCRIPT
    element.async = true
    element.onload = () => {
      if (!oauth2()) return fail()
      script = null
      resolve()
    }
    element.onerror = fail
    document.head.append(element)
  })
  return script
}

const preload = () => void loadGoogleScript().catch(() => {})

const popupMessage = (type: string | undefined) =>
  type === 'popup_closed'
    ? '로그인 창이 닫혔어요. 다시 시도해 주세요.'
    : type === 'popup_failed_to_open'
      ? '로그인 팝업이 열리지 않았어요. 팝업 차단을 확인하고 다시 눌러 주세요.'
      : '로그인하지 못했어요. 다시 시도해 주세요.'

export function createTokenProvider({
  clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined,
  now = Date.now,
}: { clientId?: string; now?: () => number } = {}): TokenProvider {
  /** 기기에 저장하지 못했을 때만 여기에 둔다. */
  let memory: string | null = null

  const stored = (): string | null => {
    try {
      return memory ?? localStorage.getItem(KEY)
    } catch {
      return null
    }
  }

  const keep = (value: string) => {
    try {
      localStorage.setItem(KEY, value)
      memory = null
    } catch {
      memory = value
    }
  }

  preload()

  return {
    peek() {
      try {
        const { token, expiresAt } = JSON.parse(stored() ?? 'null')
        return typeof token === 'string' && token && typeof expiresAt === 'number' && now() < expiresAt - MARGIN_MS ? token : null
      } catch {
        return null
      }
    },

    request(options) {
      // executor는 바로 실행되므로 requestAccessToken까지 부른 쪽의 탭 안에서 끝난다.
      return new Promise<string>((resolve, reject) => {
        const fail = (message: string) => reject(new Error(message))
        if (!clientId) return fail('Google 클라이언트 ID가 설정되지 않았어요.')
        const gis = oauth2()
        if (!gis) {
          preload()
          return fail('로그인을 준비하고 있어요. 잠시 후 다시 눌러 주세요.')
        }
        try {
          gis
            .initTokenClient({
              client_id: clientId,
              scope: DRIVE_FILE_SCOPE,
              callback: (response) => {
                const token = response.access_token
                const seconds = Number(response.expires_in)
                if (response.error || !token || !(seconds > 0)) return fail(popupMessage(undefined))
                // 동의 화면에서 파일 권한을 끌 수 있다.
                if (!response.scope?.split(' ').includes(DRIVE_FILE_SCOPE)) {
                  return fail('파일 접근 권한을 허용해야 해요. 다시 로그인해 권한을 선택해 주세요.')
                }
                keep(JSON.stringify({ token, expiresAt: now() + seconds * 1000 }))
                resolve(token)
              },
              error_callback: (error) => fail(popupMessage(error?.type)),
            })
            .requestAccessToken(options?.selectAccount ? { prompt: 'select_account' } : undefined)
        } catch {
          fail(popupMessage(undefined))
        }
      })
    },

    signOut() {
      memory = null
      try {
        localStorage.removeItem(KEY)
      } catch {
        // 저장소를 쓸 수 없으면 남은 것도 없다.
      }
    },
  }
}
