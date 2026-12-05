import type { HomeInfo } from './home'
import type { TradeLink } from './trade'

export type Category = 'stock' | 'invest' | 'savings' | 'pension' | 'jeonse' | 'realestate' | 'cash' | 'etc'
export type Market = 'KOSPI' | 'KOSDAQ' | 'OVERSEAS'
/** 'all' 또는 명의 id */
export type Scope = 'all' | string

export interface Owner {
  id: string
  name: string
  email?: string
}

export interface BaseAsset {
  id: string
  ownerId: string
  name: string
  memo: string
  kind: string
  /** YYYY-MM-DD */
  maturity?: string
  /** 부동산의 지역 */
  region?: string
  /** 실거래가를 볼 아파트 단지와 면적 */
  trade?: TradeLink
  /** 전세·월세·분양·매매의 계약 내용 */
  home?: HomeInfo
}

export interface StockAsset extends BaseAsset {
  category: 'stock'
  market: Market
  ticker: string
  quantity: number
  /** 현지 통화. 국내는 원, 해외는 달러 */
  avgPrice: number
  /** 시세가 조회되지 않을 때 직접 입력하는 현재가(현지 통화) */
  manualPrice?: number
}

export interface AmountAsset extends BaseAsset {
  category: Exclude<Category, 'stock'>
  /** 원 */
  amount: number
  principal?: number
  /** 연 % */
  rate?: number
}

export type Asset = StockAsset | AmountAsset

export interface Loan {
  id: string
  ownerId: string
  name: string
  kind: string
  memo: string
  balance: number
  /** 연 % */
  rate: number
  /** YYYY-MM-DD */
  maturity?: string
  assetId?: string
}

export type GoalType = 'net' | 'category' | 'asset' | 'loan' | 'manual'

export const GOAL_TYPE_LABEL: Record<GoalType, string> = {
  net: '순자산',
  category: '자산 종류',
  asset: '특정 항목',
  loan: '대출 상환',
  manual: '직접 입력',
}

export interface Goal {
  id: string
  type: GoalType
  name: string
  target: number
  scope: Scope
  refId?: string
  category?: Category
  current?: number
  /** YYYY-MM */
  targetMonth?: string
  memo: string
}

export interface Schedule {
  id: string
  /** YYYY-MM-DD */
  date: string
  title: string
  ownerId: string
  memo: string
  todo: string[]
  /** 자산·대출 id */
  refIds: string[]
}

export interface Portfolio {
  owners: Owner[]
  assets: Asset[]
  loans: Loan[]
  goals: Goal[]
  schedules: Schedule[]
  checks: Record<string, boolean>
  settings: { monthlyExpense: number }
  snapshots: { month: string; net: number }[]
  /** 자산 id별 현재가(현지 통화) */
  quotes: Record<string, number>
  /** 자산 id별 조회된 종목명 */
  quoteNames: Record<string, string>
  /** 원/달러 환율. 조회되지 않으면 null */
  fx: number | null
  fetchedAt: string
}

export const KINDS: Record<Category | 'loan', string[]> = {
  stock: ['코스피', '코스닥', '해외'],
  invest: ['펀드', '채권', '금', '코인'],
  savings: ['예금', '적금', '청약통장'],
  pension: ['연금저축', 'IRP', '퇴직연금'],
  jeonse: ['전세보증금', '월세보증금'],
  realestate: ['아파트', '오피스텔', '원룸', '빌라', '상가', '토지', '기타'],
  cash: ['입출금', '보유 현금', '외화'],
  etc: ['자동차', '보험 환급금', '빌려준 돈', '기타'],
  loan: ['전세대출', '주택담보', '신용', '마이너스통장', '자동차', '학자금', '카드·기타'],
}

export const CATEGORY_LABEL: Record<Category, string> = {
  stock: '주식',
  invest: '투자',
  savings: '예/적금',
  pension: '연금',
  jeonse: '전세자금',
  realestate: '부동산',
  cash: '현금',
  etc: '기타',
}
