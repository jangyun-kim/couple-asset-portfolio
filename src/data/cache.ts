/** 마지막으로 읽거나 저장한 데이터를 기기에 보관한다. 저장소를 쓸 수 없어도 오류를 내지 않는다. */
import type { Portfolio } from '../domain/types'
import { findSheetIssues, toRows } from './google/schema'

const KEY = 'fund.cache'

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 화면이 그대로 써도 되는 모양인가. 항목은 시트에 썼다 다시 읽을 수 있어야 한다. */
function isPortfolio(v: unknown): v is Portfolio {
  if (!isObject(v)) return false
  const p = v as unknown as Portfolio
  if (![p.checks, p.settings, p.quotes, p.quoteNames].every(isObject)) return false
  if (typeof p.fetchedAt !== 'string' || (p.fx !== null && !Number.isFinite(p.fx))) return false
  if (!p.schedules.every((s) => Array.isArray(s.todo) && Array.isArray(s.refIds))) return false
  // 모양이 틀리면 toRows가 던진다. quotes 탭의 식은 읽을 값이 아니므로 뺀다.
  return findSheetIssues({ ...toRows(p), quotes: [] }).length === 0
}

export const cache = {
  read(): Portfolio | null {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
      return isPortfolio(value) ? value : null
    } catch {
      return null
    }
  },
  /** 공간이 없거나 저장할 수 없으면 앞의 내용을 그대로 둔다. */
  write(p: Portfolio): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(p))
    } catch {
      // 보관은 편의 기능이다.
    }
  },
  clear(): void {
    try {
      localStorage.removeItem(KEY)
    } catch {
      // 저장소를 쓸 수 없으면 지울 것도 없다.
    }
  },
}
