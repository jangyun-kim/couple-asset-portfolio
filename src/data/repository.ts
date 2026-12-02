import type { Mutation } from '../domain/mutations'
import type { Portfolio } from '../domain/types'

export interface Repository {
  role(): Promise<'editor' | 'viewer'>
  load(): Promise<Portfolio>
  /** 변경을 저장하고 저장 후의 전체 데이터를 돌려준다. */
  apply(m: Mutation): Promise<Portfolio>
}

/** 로그인이 없거나 만료됐다. */
export class AuthRequiredError extends Error {
  override name = 'AuthRequiredError'
}
