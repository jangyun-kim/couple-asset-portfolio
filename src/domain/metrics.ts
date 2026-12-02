import type { Asset, Category, Loan, Portfolio, Scope } from './types'
import { finiteOrNull, inScope, positive, summarize, valueOf } from './valuation'

export type MetricId = 'debt' | 'invest' | 'abroad' | 'pension' | 'emergency' | 'interest'

export interface Metric {
  id: MetricId
  /** 비율은 0~1, emergency는 개월, pension·interest는 원. 분모가 0이면 null */
  value: number | null
  /** 계산에 쓴 금액(원) */
  rows: [label: string, amount: number][]
  /** 포함된 자산·대출 id */
  itemIds: string[]
}

/** 금융자산에서 빼는 종류: 주거 자산과 기타 */
const NON_FINANCIAL: readonly Category[] = ['jeonse', 'realestate', 'etc']

const FINANCIAL_LABEL = '금융자산 (주거·기타 제외)'

const ratio = (part: number, whole: number): number | null => (positive(whole) ? finiteOrNull(part / whole) : null)

const sumValues = (assets: Asset[], p: Portfolio) => assets.reduce((total, a) => total + (valueOf(a, p) ?? 0), 0)

const balanceOf = (l: Loan) => finiteOrNull(l.balance) ?? 0

/** 예상 월 이자(원) */
const monthlyInterest = (l: Loan) => finiteOrNull((balanceOf(l) * l.rate) / 100 / 12) ?? 0

const ids = (items: { id: string }[]) => items.map((x) => x.id)

/** 점검 지표. 평가금액을 알 수 없는 항목은 금액에서 빠지지만 itemIds에는 남는다. */
export function metrics(p: Portfolio, scope: Scope): Metric[] {
  const assets = inScope(p.assets, scope)
  const loans = inScope(p.loans, scope)
  const of = (...categories: Category[]) => assets.filter((a) => categories.includes(a.category))

  const { total, debt } = summarize(p, scope)
  const financial = sumValues(assets.filter((a) => !NON_FINANCIAL.includes(a.category)), p)
  const investing = of('stock', 'invest')
  const stocks = of('stock')
  const overseas = stocks.filter((a) => a.category === 'stock' && a.market === 'OVERSEAS')
  const pensions = of('pension')
  const cash = of('cash')
  const investingValue = sumValues(investing, p)
  const stockValue = sumValues(stocks, p)
  const overseasValue = sumValues(overseas, p)
  const pensionValue = sumValues(pensions, p)
  const cashValue = sumValues(cash, p)
  const interest = loans.reduce((sum, l) => sum + monthlyInterest(l), 0)

  const list: Metric[] = [
    { id: 'debt', value: ratio(debt, total), rows: [['대출 합계', debt], ['총자산', total]], itemIds: ids(loans) },
    {
      id: 'invest',
      value: ratio(investingValue, financial),
      rows: [['주식 + 투자', investingValue], [FINANCIAL_LABEL, financial]],
      itemIds: ids(investing),
    },
    {
      id: 'abroad',
      value: ratio(overseasValue, stockValue),
      rows: [['해외 주식', overseasValue], ['주식 합계', stockValue]],
      itemIds: ids(overseas),
    },
    { id: 'pension', value: pensionValue, rows: [['연금 합계', pensionValue], [FINANCIAL_LABEL, financial]], itemIds: ids(pensions) },
  ]

  if (scope === 'all') {
    const expense = finiteOrNull(p.settings.monthlyExpense) ?? 0
    list.push({
      id: 'emergency',
      value: ratio(cashValue, expense),
      rows: [['현금 합계', cashValue], ['월 생활비 (직접 입력)', expense]],
      itemIds: ids(cash),
    })
  }

  list.push({
    id: 'interest',
    value: interest,
    rows: [...loans.map((l): [string, number] => [l.name, monthlyInterest(l)]), ['연간 합계', interest * 12]],
    itemIds: ids(loans),
  })
  return list
}

/** 보증금을 내 돈과 빌린 돈으로 나눈다. 연결된 대출은 명의와 관계없이 모두 센다. */
export function jeonseComposition(p: Portfolio, assetId: string): { own: number; borrowed: number } {
  const asset = p.assets.find((a) => a.id === assetId)
  const value = asset ? (valueOf(asset, p) ?? 0) : 0
  const borrowed = p.loans.filter((l) => l.assetId === assetId).reduce((sum, l) => sum + balanceOf(l), 0)
  return { own: Math.max(0, value - borrowed), borrowed }
}
