import type { Metric, MetricId } from '../domain/metrics'
import { positive } from '../domain/valuation'
import { useStore } from '../state/store'
import { decimal } from './meta'

const INFO: Record<MetricId, { name: string; color: string; note: string }> = {
  debt: { name: '부채 비율', color: '#ff3b30', note: '비율이 높을수록 금리 변화와 만기의 영향을 크게 받습니다.' },
  invest: { name: '투자 비중', color: '#007aff', note: '비중이 높을수록 시세에 따라 자산이 크게 오르내립니다.' },
  abroad: { name: '해외 주식 비중', color: '#5856d6', note: '해외 주식의 원화 금액은 환율에 따라 달라집니다.' },
  pension: { name: '연금 자산', color: '#32ade6', note: '연금은 중간에 꺼내 쓰면 불이익이 있을 수 있어 따로 보는 것이 좋습니다.' },
  emergency: { name: '비상자금', color: '#34c759', note: '수입이 끊겨도 현금으로 버틸 수 있는 개월 수입니다.' },
  interest: { name: '월 이자', color: '#ff9500', note: '원금 상환액은 포함하지 않은 이자만의 추정치입니다.' },
}

/** 비상자금 막대가 가득 차는 개월 수 */
const FULL_MONTHS = 6

const NONE = '—'

const asPercent = (ratio: number | null) => (ratio === null ? NONE : `${(ratio * 100).toFixed(1)}%`)

export interface MetricView {
  name: string
  color: string
  note: string
  value: string
  sub: string
  /** 막대 길이(0~100) */
  width: number
  rows: [label: string, value: string][]
}

/** 지표를 화면에 보일 글자로 바꾼다. */
export function useMetricView(): (metric: Metric) => MetricView {
  const { data, money } = useStore()

  return (metric) => {
    const { id, value } = metric
    const rows = metric.rows.map(([label, amount]): [string, string] => [label, money(amount)])
    const view = (text: string | null, sub: string, share: number): MetricView => ({
      ...INFO[id],
      value: text ?? NONE,
      sub,
      width: Math.min(100, Math.max(0, share * 100)),
      rows,
    })

    switch (id) {
      case 'debt':
        return view(asPercent(value), '총자산 중 빌린 돈의 비율', value ?? 0)
      case 'invest':
        return view(asPercent(value), '금융자산 중 주식·투자', value ?? 0)
      case 'abroad':
        rows.push(['적용 환율', positive(data.fx) ? `${decimal(data.fx)}원` : NONE])
        return view(asPercent(value), '주식 중 해외 종목', value ?? 0)
      case 'pension': {
        const financial = metric.rows[1]?.[1] ?? 0
        const share = value !== null && financial > 0 ? value / financial : null
        rows.push(['금융자산 대비', asPercent(share)])
        return view(value === null ? null : money(value), `금융자산의 ${asPercent(share)}`, share ?? 0)
      }
      case 'emergency':
        return view(
          value === null ? null : `${value.toFixed(1)}개월`,
          `현금 ÷ 월 생활비 ${money(data.settings.monthlyExpense)}`,
          (value ?? 0) / FULL_MONTHS,
        )
      case 'interest':
        return view(value === null ? null : money(value), '대출 잔액과 금리로 계산한 추정치', value ? 0.6 : 0)
    }
  }
}
