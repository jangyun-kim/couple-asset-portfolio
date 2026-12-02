/** 실제 시트에 연결한 화면이 저장소 밖에서 필요한 것 */
import type { TokenProvider } from '../data/google/auth'
import type { Portfolio } from '../domain/types'

export type Role = 'editor' | 'viewer'

export interface Account {
  tokens: TokenProvider
  /** 이 기기에 보관한 이 시트의 마지막 데이터 */
  cached: Portfolio | null
  /** 마지막으로 확인한 권한 */
  role: Role
  rememberRole(role: Role): void
  /** 이 시트를 고르는 파일 선택기 */
  picker: { prepare(): void; pick(token: string): Promise<boolean> }
  /** 보기 권한을 주고 초대 링크를 돌려준다. */
  invite(email: string): Promise<string>
  /** 이 시트의 연결 링크 */
  link(): string
  /** 토큰, 보관본, 시트 연결을 지우고 첫 화면으로 간다. */
  logout(): void
}
