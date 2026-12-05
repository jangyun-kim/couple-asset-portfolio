/** 전세·월세·분양·매매. 저장 분류는 전세·월세가 jeonse, 분양·매매가 realestate다. */
import { monthNumberOfDate } from './events'
import type { Asset } from './types'

export interface HomeInfo {
  /** 전세·월세의 주택 유형. 분양·매매는 구분(kind)이 주택 유형이다. */
  housing?: string
  /** 월세(원) */
  monthly?: number
  /** 계약일. 매매는 매입일 */
  signed?: string
  /** 분양이면 있다. 금액은 원 */
  presale?: { price: number; expected?: number }
}

export type DealType = 'jeonse' | 'monthly' | 'presale' | 'sale'

export const DEAL_LABEL: Record<DealType, string> = { jeonse: '전세', monthly: '월세', presale: '분양', sale: '매매' }

export const JEONSE_KIND = '전세보증금'
export const MONTHLY_KIND = '월세보증금'

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const only = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k))

const atLeast = (v: unknown, min: number) => typeof v === 'number' && Number.isFinite(v) && v >= min

const above = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0

/**
 * 저장했던 값이 모두 올바르면 그 값, 아니면 undefined. 모르는 키도 거절한다
 * (일부만 읽고 다시 쓰면 나머지가 시트에서 지워진다).
 */
export function homeInfo(v: unknown): HomeInfo | undefined {
  if (!isObject(v) || !only(v, ['housing', 'monthly', 'signed', 'presale']) || Object.keys(v).length === 0) return undefined
  const { housing, monthly, signed, presale } = v
  if (housing !== undefined && !(typeof housing === 'string' && housing.trim())) return undefined
  if (monthly !== undefined && !atLeast(monthly, 0)) return undefined
  if (signed !== undefined && !(typeof signed === 'string' && monthNumberOfDate(signed) !== null)) return undefined
  if (presale !== undefined) {
    if (!isObject(presale) || !only(presale, ['price', 'expected']) || !above(presale.price)) return undefined
    if (presale.expected !== undefined && !above(presale.expected)) return undefined
  }
  return v as HomeInfo
}

export function dealOf(a: Asset): DealType | undefined {
  if (a.category === 'jeonse') return a.kind === MONTHLY_KIND ? 'monthly' : 'jeonse'
  if (a.category === 'realestate') return a.home?.presale ? 'presale' : 'sale'
  return undefined
}

export const housingOf = (a: Asset): string => (a.category === 'realestate' ? a.kind : (a.home?.housing ?? ''))
