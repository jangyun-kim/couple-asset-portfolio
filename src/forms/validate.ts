import { normalizeTicker } from '../data/google/schema'
import { cleanTickerInput } from '../data/tickers'
import { monthNumber, monthNumberOfDate } from '../domain/events'
import { parseAmount } from '../domain/format'
import { dealOf, JEONSE_KIND, MONTHLY_KIND, type DealType, type HomeInfo } from '../domain/home'
import type { TradeLink } from '../domain/trade'
import {
  KINDS,
  type Asset,
  type Category,
  type Goal,
  type GoalType,
  type Loan,
  type Market,
  type Schedule,
  type Scope,
} from '../domain/types'

export type FormKind = Category | 'loan'

/** 입력 창의 값. 숫자도 입력한 문자열 그대로 둔다. */
export interface AssetDraft {
  id: string
  category: FormKind
  /** 구분. 주식은 구분이 시장을 정한다. */
  kind: string
  ownerId: string
  name: string
  /** 부동산의 지역 */
  region: string
  /** 실거래가를 볼 단지. 아파트가 아니면 저장하지 않는다. */
  trade?: TradeLink
  /** 전세·월세·분양·매매. 주거가 아니면 빈 문자열 */
  deal: DealType | ''
  /** 전세·월세의 주택 유형. 분양·매매는 kind가 주택 유형이다. */
  housing: string
  /** 만원 */
  monthly: string
  /** 계약일(매매는 매입일) YYYY-MM-DD */
  signed: string
  /** 분양가(만원) */
  price: string
  /** 분양의 예상 시세(만원) */
  expected: string
  memo: string
  ticker: string
  quantity: string
  /** 현지 통화. 국내는 원, 해외는 달러 */
  avgPrice: string
  manualPrice: string
  /** 만원. 대출은 잔액 */
  amount: string
  /** 만원 */
  principal: string
  /** 연 % */
  rate: string
  /** YYYY-MM-DD */
  maturity: string
  /** 대출의 연결 자산. 없으면 빈 문자열 */
  assetId: string
}

/** 글로 입력받는 칸 */
export type TextField = Exclude<keyof AssetDraft, 'trade' | 'deal'>

export type DraftErrors = Partial<Record<TextField, string>>

export type Validation = { ok: true; asset: Asset | Loan } | { ok: false; errors: DraftErrors }

const MAN = 10_000

const MARKET_KIND: Record<Market, string> = { KOSPI: '코스피', KOSDAQ: '코스닥', OVERSEAS: '해외' }

export const kindOfMarket = (market: Market): string => MARKET_KIND[market]

export const marketOf = (kind: string): Market | undefined =>
  (Object.keys(MARKET_KIND) as Market[]).find((market) => MARKET_KIND[market] === kind)

export type Currency = 'KRW' | 'USD'

export const currencyOf = (kind: string): Currency => (marketOf(kind) === 'OVERSEAS' ? 'USD' : 'KRW')

type Prices = Pick<AssetDraft, 'avgPrice' | 'manualPrice'>

/** 입력 창의 값과, 가격 칸이 어느 통화인지 */
export interface PricedDraft {
  draft: AssetDraft
  /** draft의 가격 칸의 통화 */
  currency: Currency
  /** 다른 통화로 적어 둔 가격 */
  shelf: Prices
}

export const priced = (draft: AssetDraft): PricedDraft => ({
  draft,
  currency: draft.category === 'stock' ? currencyOf(draft.kind) : 'KRW',
  shelf: { avgPrice: '', manualPrice: '' },
})

/**
 * 값을 next로 바꾼다. 주식의 통화가 바뀌면 원을 달러로(또는 거꾸로) 읽지 않게 가격 칸을 그 통화로 적었던 값으로
 * 바꾸고(처음이면 빈 칸), 지금 값은 되돌아올 때를 위해 둔다.
 */
export function repriced(state: PricedDraft, next: AssetDraft): PricedDraft {
  const currency = next.category === 'stock' ? currencyOf(next.kind) : state.currency
  if (currency === state.currency) return { ...state, draft: next }
  const { avgPrice, manualPrice } = next
  return { draft: { ...next, ...state.shelf }, currency, shelf: { avgPrice, manualPrice } }
}

export const isHousing = (category: FormKind): category is 'jeonse' | 'realestate' => category === 'jeonse' || category === 'realestate'

export function emptyDraft(id: string, category: FormKind, ownerId: string, market?: Market): AssetDraft {
  return {
    id,
    category,
    kind: category === 'stock' && market ? MARKET_KIND[market] : KINDS[category][0]!,
    ownerId,
    name: '',
    region: '',
    memo: '',
    ticker: '',
    quantity: '',
    avgPrice: '',
    manualPrice: '',
    amount: '',
    principal: '',
    rate: '',
    maturity: '',
    assetId: '',
    deal: category === 'jeonse' ? 'jeonse' : category === 'realestate' ? 'sale' : '',
    housing: category === 'jeonse' ? '아파트' : '',
    monthly: '',
    signed: '',
    price: '',
    expected: '',
  }
}

/** 값의 뜻이 같은 거래 형태끼리. 전세와 월세의 금액은 둘 다 보증금이다. */
const dealGroup = (deal: DealType | '') => (deal === 'presale' || deal === 'sale' ? deal : 'lease')

const TERMS = ['amount', 'principal', 'maturity', 'signed', 'monthly', 'price', 'expected'] as const

export type Terms = Pick<AssetDraft, (typeof TERMS)[number]>

/** 거래 형태별로 적어 둔 계약 값 */
export type Shelf = Partial<Record<ReturnType<typeof dealGroup>, Terms>> & {
  /** 주택 유형을 고르지 않은 전세·월세에서 옮겨 갔다. */
  unpicked?: boolean
}

const terms = (d: AssetDraft) => Object.fromEntries(TERMS.map((key) => [key, d[key]])) as Terms

const NO_TERMS = Object.fromEntries(TERMS.map((key) => [key, ''])) as Terms

/**
 * 거래 형태를 바꾼다. 분류와 구분이 따라 바뀌고, 뜻이 다른 금액과 날짜는 옮기지 않는다.
 * 바꾸기 전의 값은 shelf에 두어 돌아오면 되살리고, 처음 형태로 돌아오면 처음 값을 쓴다.
 */
export function switchDeal(draft: AssetDraft, initial: AssetDraft, deal: DealType, shelf: Shelf): { draft: AssetDraft; shelf: Shelf } {
  const from = dealGroup(draft.deal)
  const to = dealGroup(deal)
  const kept: Shelf = from === to ? { ...shelf } : { ...shelf, [from]: terms(draft) }
  const first = isHousing(initial.category) && dealGroup(initial.deal) === to ? terms(initial) : NO_TERMS
  const values = from === to ? {} : (kept[to] ?? first)
  const returning = draft.category === 'realestate' && to === 'lease'
  // 고르지 않았던 주택 유형은, 옮겨 가 있는 동안 채운 기본값 그대로면 다시 비운다.
  const housing = returning && shelf.unpicked && draft.kind === KINDS.realestate[0] ? '' : draft.category === 'realestate' ? draft.kind : draft.housing
  if (draft.category === 'jeonse' && to !== 'lease') kept.unpicked = draft.housing === ''
  const place =
    to === 'lease'
      ? {
          category: 'jeonse' as const,
          kind: deal === initial.deal && initial.category === 'jeonse' ? initial.kind : deal === 'monthly' ? MONTHLY_KIND : JEONSE_KIND,
          housing,
        }
      : { category: 'realestate' as const, kind: housing || KINDS.realestate[0]!, housing: '' }
  return { draft: { ...draft, ...values, ...place, deal }, shelf: kept }
}

/** 분양의 입주. 매입가는 분양가, 평가액은 예상 시세(없으면 분양가), 매입일은 오늘로 채운다. */
export function moveIn(draft: AssetDraft, today: string): AssetDraft {
  return {
    ...draft,
    deal: 'sale',
    principal: draft.price,
    amount: draft.expected || draft.price,
    signed: today,
    maturity: '',
    price: '',
    expected: '',
  }
}

const toInput = (v: number | undefined) =>
  v !== undefined && Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 10 }) : ''

const toMan = (won: number | undefined) => toInput(won === undefined ? undefined : won / MAN)

/** 저장된 항목을 수정 창의 값으로 바꾼다. */
export function draftOf(item: Asset | Loan): AssetDraft {
  const base = (category: FormKind): AssetDraft => ({
    ...emptyDraft(item.id, category, item.ownerId),
    kind: item.kind,
    name: item.name,
    memo: item.memo,
    maturity: item.maturity ?? '',
    region: 'category' in item ? (item.region ?? '') : '',
    ...('category' in item && item.trade ? { trade: item.trade } : {}),
  })
  if ('balance' in item) {
    return { ...base('loan'), deal: '', housing: '', amount: toMan(item.balance), rate: toInput(item.rate), assetId: item.assetId ?? '' }
  }
  if (item.category === 'stock') {
    return {
      ...base('stock'),
      kind: MARKET_KIND[item.market],
      ticker: item.ticker,
      quantity: toInput(item.quantity),
      avgPrice: toInput(item.avgPrice),
      manualPrice: toInput(item.manualPrice),
    }
  }
  const home = item.home
  return {
    ...base(item.category),
    amount: toMan(item.amount),
    principal: toMan(item.principal),
    rate: toInput(item.rate),
    deal: dealOf(item) ?? '',
    housing: home?.housing ?? '',
    monthly: toMan(home?.monthly),
    signed: home?.signed ?? '',
    price: toMan(home?.presale?.price),
    expected: toMan(home?.presale?.expected),
  }
}

const NOT_NEGATIVE = '0 이상의 숫자를 입력해 주세요'
const POSITIVE = '0보다 큰 숫자를 입력해 주세요'

/**
 * 저장할 항목을 만든다. 시트에서 다시 읽을 때 버려지는 값은 오류로 돌려주고, 비운 선택 항목은 속성을 만들지 않는다.
 */
export function validateAsset(draft: AssetDraft): Validation {
  const errors: DraftErrors = {}

  const read = (field: TextField, unit: 1 | typeof MAN, positive: boolean): number => {
    const parsed = parseAmount(draft[field], unit)
    // 만원의 소수 입력은 원 단위로 맞춘다.
    const value = parsed === null || unit === 1 ? parsed : Math.round(parsed)
    if (value === null || (positive && value <= 0)) errors[field] = positive ? POSITIVE : NOT_NEGATIVE
    return value ?? 0
  }

  const optional = <K extends 'manualPrice' | 'principal' | 'rate'>(field: K, unit: 1 | typeof MAN, positive = false) =>
    (draft[field].trim() ? { [field]: read(field, unit, positive) } : {}) as { [P in K]?: number }

  const maturity = draft.maturity.trim()
  if (maturity && monthNumberOfDate(maturity) === null) errors.maturity = '날짜를 확인해 주세요'
  else if (!maturity && draft.category === 'jeonse') errors.maturity = '계약 만료일을 입력해 주세요'
  const dated = maturity ? { maturity } : {}

  const name = draft.name.trim()
  if (!name && draft.category !== 'stock') errors.name = '이름을 입력해 주세요'
  if (!draft.ownerId) errors.ownerId = '명의를 골라 주세요'

  const base = { id: draft.id, ownerId: draft.ownerId, name, kind: draft.kind, memo: draft.memo.trim(), ...dated }
  const done = (asset: Asset | Loan): Validation =>
    Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, asset }

  if (draft.category === 'loan') {
    const balance = read('amount', MAN, false)
    const rate = read('rate', 1, false)
    return done({ ...base, balance, rate, ...(draft.assetId ? { assetId: draft.assetId } : {}) })
  }

  // 입력 칸은 부동산에만 있지만, 다른 종류에 저장돼 있던 지역도 버리지 않는다.
  const region = draft.region.trim()
  const placed = region ? { region } : {}

  if (draft.category === 'stock') {
    const market = marketOf(draft.kind)
    if (!market) errors.kind = '구분을 골라 주세요'
    const ticker = market ? normalizeTicker(market, cleanTickerInput(draft.ticker).ticker) : null
    if (!draft.ticker.trim()) errors.ticker = market === 'OVERSEAS' ? '티커를 입력해 주세요' : '종목코드를 입력해 주세요'
    else if (ticker === null) errors.ticker = market === 'OVERSEAS' ? '티커를 확인해 주세요' : '종목코드 6자리를 확인해 주세요'
    const quantity = read('quantity', 1, true)
    const avgPrice = read('avgPrice', 1, true)
    return done({
      ...base,
      ...placed,
      category: 'stock',
      market: market ?? 'KOSPI',
      ticker: ticker ?? '',
      quantity,
      avgPrice,
      ...optional('manualPrice', 1, true),
    })
  }

  const amount = read('amount', MAN, false)
  const common = { ...base, ...placed, category: draft.category, amount, ...optional('rate', 1) }
  if (!isHousing(draft.category)) return done({ ...common, ...optional('principal', MAN) })

  const presale = draft.deal === 'presale'
  const lease = draft.category === 'jeonse'
  const home: HomeInfo = {}
  const housing = draft.housing.trim()
  if (lease && housing) home.housing = housing
  if (draft.deal === 'monthly' && draft.monthly.trim()) home.monthly = read('monthly', MAN, false)
  if (presale) {
    const price = read('price', MAN, true)
    home.presale = { price, ...(draft.expected.trim() ? { expected: read('expected', MAN, true) } : {}) }
  } else if (draft.signed.trim()) {
    if (monthNumberOfDate(draft.signed.trim()) === null) errors.signed = '날짜를 확인해 주세요'
    else home.signed = draft.signed.trim()
  }
  const apartment = (lease ? housing : draft.kind) === '아파트'
  return done({
    ...common,
    // 분양은 낸 돈이 평가액이라 원금을 두면 수익률이 틀리게 나온다.
    ...(presale ? {} : optional('principal', MAN)),
    ...(Object.keys(home).length > 0 ? { home } : {}),
    ...(apartment && draft.trade ? { trade: draft.trade } : {}),
  })
}

/** 일정 입력 창의 값 */
export interface ScheduleDraft {
  id: string
  title: string
  /** YYYY-MM-DD */
  date: string
  ownerId: string
  memo: string
  /** 쉼표로 구분한 확인할 것 */
  todo: string
  /** 자산·대출 id */
  refIds: string[]
}

export type ScheduleErrors = Partial<Record<'title' | 'date' | 'ownerId', string>>

export type ScheduleValidation = { ok: true; schedule: Schedule } | { ok: false; errors: ScheduleErrors }

export const emptySchedule = (id: string, ownerId: string): ScheduleDraft => ({
  id,
  title: '',
  date: '',
  ownerId,
  memo: '',
  todo: '',
  refIds: [],
})

export const scheduleDraftOf = (s: Schedule): ScheduleDraft => ({ ...s, todo: s.todo.join(', '), refIds: [...s.refIds] })

const splitTodo = (text: string) =>
  text
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

/**
 * 저장할 일정을 만든다. 시트에서 다시 읽을 때 버려지는 값은 오류로 돌려준다.
 * 확인할 것을 고치지 않았으면 before의 목록을 그대로 둔다(쉼표가 든 문구가 나뉘면 체크가 지워진다).
 */
export function validateSchedule(draft: ScheduleDraft, before?: Schedule): ScheduleValidation {
  const errors: ScheduleErrors = {}
  const title = draft.title.trim()
  const date = draft.date.trim()
  if (!title) errors.title = '일정 이름을 입력해 주세요'
  if (!date) errors.date = '날짜를 입력해 주세요'
  else if (monthNumberOfDate(date) === null) errors.date = '날짜를 확인해 주세요'
  if (!draft.ownerId) errors.ownerId = '명의를 골라 주세요'
  if (Object.keys(errors).length > 0) return { ok: false, errors }

  const todo = before && before.todo.join(', ') === draft.todo ? [...before.todo] : splitTodo(draft.todo)
  const { id, ownerId, refIds } = draft
  return { ok: true, schedule: { id, date, title, ownerId, memo: draft.memo.trim(), todo, refIds: [...refIds] } }
}

/** 월 생활비(만원 입력)를 원으로 바꾼다. 0보다 큰 금액이 아니면 null. */
export function parseExpense(input: string): number | null {
  const parsed = parseAmount(input, MAN)
  const won = parsed === null ? 0 : Math.round(parsed)
  return won > 0 ? won : null
}

export const expenseInput = (won: number): string => (won > 0 ? toMan(won) : '')

/** 목표 입력 창의 값. 방식에 없는 값도 들고 있어 방식을 바꿨다 돌아와도 남는다. */
export interface GoalDraft {
  id: string
  type: GoalType
  name: string
  /** 만원. 대출 상환은 갚을 총액 */
  target: string
  scope: Scope
  category: Category
  /** 연결한 자산·대출 id */
  refId: string
  /** 만원. 직접 입력의 현재 모은 금액 */
  current: string
  /** YYYY-MM */
  targetMonth: string
  memo: string
}

export type GoalErrors = Partial<Record<'name' | 'target' | 'scope' | 'refId' | 'current' | 'targetMonth', string>>

export type GoalValidation = { ok: true; goal: Goal } | { ok: false; errors: GoalErrors }

export const emptyGoal = (id: string, scope: Scope): GoalDraft => ({
  id,
  type: 'net',
  name: '',
  target: '',
  scope,
  category: 'stock',
  refId: '',
  current: '',
  targetMonth: '',
  memo: '',
})

export const goalDraftOf = (g: Goal): GoalDraft => ({
  ...emptyGoal(g.id, g.scope),
  type: g.type,
  name: g.name,
  target: toMan(g.target),
  ...(g.category ? { category: g.category } : {}),
  refId: g.refId ?? '',
  current: toMan(g.current),
  targetMonth: g.targetMonth ?? '',
  memo: g.memo,
})

/** 저장할 목표를 만든다. 방식에 쓰는 값만 담고, 시트에서 다시 읽을 때 버려지는 값은 오류로 돌려준다. */
export function validateGoal(draft: GoalDraft): GoalValidation {
  const errors: GoalErrors = {}
  const { id, type, scope, category, refId } = draft
  const won = (input: string) => {
    const parsed = parseAmount(input, MAN)
    return parsed === null ? null : Math.round(parsed)
  }

  const name = draft.name.trim()
  if (!name) errors.name = '목표 이름을 입력해 주세요'
  const target = won(draft.target) ?? 0
  if (target <= 0) errors.target = POSITIVE
  if (!scope) errors.scope = '범위를 골라 주세요'

  const linked = type === 'asset' || type === 'loan'
  if (linked && !refId) errors.refId = '연결할 항목을 골라 주세요'

  const current = type === 'manual' && draft.current.trim() ? won(draft.current) : 0
  if (current === null) errors.current = NOT_NEGATIVE

  const targetMonth = draft.targetMonth.trim()
  if (targetMonth && monthNumber(targetMonth) === null) errors.targetMonth = '목표 시점을 2028-12처럼 입력해 주세요'

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return {
    ok: true,
    goal: {
      id,
      type,
      name,
      target,
      scope,
      memo: draft.memo.trim(),
      ...(type === 'category' ? { category } : {}),
      ...(linked ? { refId } : {}),
      ...(type === 'manual' ? { current: current ?? 0 } : {}),
      ...(targetMonth ? { targetMonth } : {}),
    },
  }
}
