/** 이 기기에 연결한 시트. 주소에 링크가 없어도 다시 열 수 있게 보관한다. */
import { isSheetId } from './setup'

const KEY = 'fund.sheet'

export interface Connection {
  sheetId: string
  /** 마지막으로 확인한 권한. 보관한 데이터를 보여줄 때 쓴다. */
  role: 'editor' | 'viewer'
  /** 바꾸지 않겠다고 답한 다른 시트의 링크 */
  dismissed?: string
}

export const connection = {
  read(): Connection | null {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Connection> | null
      if (!isSheetId(value?.sheetId)) return null
      return {
        sheetId: value.sheetId,
        role: value.role === 'editor' ? 'editor' : 'viewer',
        ...(isSheetId(value.dismissed) ? { dismissed: value.dismissed } : {}),
      }
    } catch {
      return null
    }
  },
  save(value: Connection): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(value))
    } catch {
      // 저장하지 못하면 다음에는 링크로 연다.
    }
  },
  /** 연결이 그 시트일 때만 바꾼다. 해제한 연결을 되살리지 않는다. */
  setRole(sheetId: string, role: Connection['role']): void {
    const current = connection.read()
    if (current?.sheetId === sheetId) connection.save({ ...current, role })
  },
  clear(): void {
    try {
      localStorage.removeItem(KEY)
    } catch {
      // 저장소를 쓸 수 없으면 남은 것도 없다.
    }
  },
}
