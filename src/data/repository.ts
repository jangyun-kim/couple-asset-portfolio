import { RuleError, type Mutation } from '../domain/mutations'
import type { Market, Portfolio } from '../domain/types'

export interface Repository {
  role(): Promise<'editor' | 'viewer'>
  /** 로그인한 계정이 시트의 소유자라고 확인되면 true. 확인하지 못하면 false이며 reject하지 않는다. 없으면 false로 본다. */
  isOwner?(): Promise<boolean>
  /** 로그인한 계정의 이메일. 알 수 없으면 null이며 reject하지 않는다. 없으면 null로 본다. */
  me?(): Promise<string | null>
  load(): Promise<Portfolio>
  /** 변경을 저장하고 저장 후의 전체 데이터를 돌려준다. */
  apply(m: Mutation): Promise<Portfolio>
  /**
   * 저장하기 전에 종목을 확인할 수 있게 현재가(국내 원, 해외 달러)와 종목명을 조회한다.
   * 알 수 없는 값은 null이며 reject하지 않는다. 보기 전용 계정에서는 조회하지 않는다.
   */
  lookupQuote?(market: Market, ticker: string): Promise<QuoteLookup>
  /**
   * 저장이 새로 쓴 시세 식이나 새 시트의 환율 식이 아직 계산 중일 수 있으면 true.
   * 그동안 앱은 잠시 뒤 settle로 다시 읽는다.
   */
  quotesPending?(): boolean
  /**
   * quotesPending이면 시트를 다시 읽어 전체 데이터를 돌려준다. 시트에 쓰지 않는다.
   * 기다릴 것이 없으면 읽지 않고 null이다. 한 번 기다리기 시작하면 두 번까지만 읽는다.
   */
  settle?(): Promise<Portfolio | null>
  /**
   * 이번 달의 순자산을 월별 기록에 적고, 적었으면 그때의 전체 데이터를 돌려준다.
   * 마지막으로 읽은 데이터에 적을 것이 없으면 요청 없이 null이다. 못 적어도 null이며 reject하지 않는다.
   */
  record?(): Promise<Portfolio | null>
}

export interface QuoteLookup {
  price: number | null
  name: string | null
}

/** 로그인이 없거나 만료됐다. */
export class AuthRequiredError extends Error {
  override name = 'AuthRequiredError'
}

/*
 * 아래 오류들은 RuleError를 이어받아 message를 화면에 그대로 보여준다.
 * 로그인 만료(AuthRequiredError)와 구분해 instanceof로 가린다.
 */

/** 시트를 읽을 수 없다(403·404). 초대받지 않은 계정이거나, 파일 선택기로 이 시트를 골라야 한다. */
export class SheetAccessError extends RuleError {
  override name = 'SheetAccessError'
  constructor(message = '이 시트를 열 수 없어요. 초대받은 Google 계정으로 로그인했는지 확인해 주세요.') {
    super(message)
  }
}

/** 보기 전용 계정이거나 쓰기가 거절됐다. */
export class PermissionError extends RuleError {
  override name = 'PermissionError'
  constructor(message = '이 시트를 수정할 권한이 없어요.') {
    super(message)
  }
}

/** 저장하면 시트의 내용이나 입력한 값이 사라지므로 아무것도 쓰지 않았다. */
export class SheetDataError extends RuleError {
  override name = 'SheetDataError'
  constructor(
    message: string,
    readonly tab?: string,
    /** 1부터 세는 시트 행 번호 */
    readonly row?: number,
  ) {
    super(message)
  }
}

/** 로그인 창에서 로그인을 마치지 못했다. message는 로그인 쪽이 알려준 이유다. */
export class LoginError extends RuleError {
  override name = 'LoginError'
}

/** 네트워크나 Google 서버 문제로 요청을 마치지 못했다. */
export class RequestError extends RuleError {
  override name = 'RequestError'
}

/** 다른 사람(기기)이 저장하는 중이라 잠금을 얻지 못했거나, 쓰기 전에 잠금을 넘겨받았다. 아무것도 쓰지 않았다. */
export class BusyError extends RuleError {
  override name = 'BusyError'
  constructor(message = '다른 사람이 저장하는 중이에요. 잠시 후 다시 눌러 주세요.') {
    super(message)
  }
}
