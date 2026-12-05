/** 로그인한 계정의 명의와, 이름을 나중에 정하겠다는 이 기기의 답 */
import { sameEmail } from '../domain/email'
import type { Owner, Portfolio } from '../domain/types'

export const myOwner = (p: Portfolio, email: string | null): Owner | undefined => p.owners.find((o) => sameEmail(o.email, email))

const key = (sheetId: string) => `fund.nameLater.${sheetId}`

export const nameLater = {
  read(sheetId: string): boolean {
    try {
      return localStorage.getItem(key(sheetId)) !== null
    } catch {
      return false
    }
  },
  set(sheetId: string): void {
    try {
      localStorage.setItem(key(sheetId), '1')
    } catch {
      // 저장하지 못하면 다음에 다시 묻는다.
    }
  },
}
