import { CATEGORY_LABEL, type Category } from '../domain/types'

export type Kind = Category | 'loan'

/** 종류별 이름, 색, 아이콘 글자 */
export const META: Record<Kind, { label: string; color: string; icon: string }> = {
  stock: { label: CATEGORY_LABEL.stock, color: '#007aff', icon: '주' },
  invest: { label: CATEGORY_LABEL.invest, color: '#32ade6', icon: '투' },
  savings: { label: CATEGORY_LABEL.savings, color: '#34c759', icon: '예' },
  pension: { label: CATEGORY_LABEL.pension, color: '#5856d6', icon: '연' },
  jeonse: { label: CATEGORY_LABEL.jeonse, color: '#ff9500', icon: '전' },
  realestate: { label: CATEGORY_LABEL.realestate, color: '#a2845e', icon: '부' },
  cash: { label: CATEGORY_LABEL.cash, color: '#8e8e93', icon: '₩' },
  etc: { label: CATEGORY_LABEL.etc, color: '#ff2d55', icon: '기' },
  loan: { label: '대출', color: '#ff3b30', icon: '대' },
}

export const percent = (part: number, whole: number) => `${(whole > 0 ? (part / whole) * 100 : 0).toFixed(1)}%`

export const dotDate = (date: string) => date.replaceAll('-', '.')

export const decimal = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 10 })
