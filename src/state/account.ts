/** 실제 시트에 연결한 화면이 저장소 밖에서 필요한 것 */
import type { TokenProvider } from '../data/google/auth'
import type { Portfolio } from '../domain/types'

export type Role = 'editor' | 'viewer'

export interface Account {
  sheetId: string
  tokens: TokenProvider
  /** 이 기기에 보관한 이 시트의 마지막 데이터 */
  cached: Portfolio | null
  /** 이 화면에서 만들었거나 내 파일에서 찾은 시트가 아니라 링크로 받은(또는 보관한) 연결 */
  invited: boolean
  /** 마지막으로 확인한 권한 */
  role: Role
  rememberRole(role: Role): void
  /** 이 시트를 고르는 파일 선택기 */
  picker: { prepare(): void; pick(token: string): Promise<boolean> }
  /**
   * 공유받은 시트를 골라 이 기기의 연결을 옮긴다. 고르지 않으면 아무것도 바꾸지 않고, 앱의 시트가 아니거나
   * 확인하지 못하면 실패한다. 로그인 창을 열 수 있으므로 탭 안에서 기다림 없이 부른다.
   * 이미 연결한 시트를 골랐으면 아무것도 바꾸지 않고 true.
   */
  openShared(): Promise<boolean>
  /** 편집 권한을 주고 초대 링크를 돌려준다. */
  invite(email: string): Promise<string>
  /** 이 시트의 연결 링크 */
  link(): string
  /** 토큰, 보관본, 시트 연결을 지우고 첫 화면으로 간다. */
  logout(): void
}
