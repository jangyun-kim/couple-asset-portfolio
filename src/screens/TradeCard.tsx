import type { TradeSource } from '../data/molit'
import { recentMonths, summarizeRents, summarizeTrades, AVERAGE_MONTHS, type TradeLink } from '../domain/trade'
import { useStore } from '../state/store'
import { useLoad } from '../state/useLoad'
import { Diff, Line } from './homeLines'

export const SEARCH_MONTHS = 12

export const tradeName = (link: TradeLink) => `${link.apt} · 전용 ${link.area}㎡`

/** 올해가 아니면 연도를 붙인다. */
function day(date: string, today: string): string {
  const [year, month, d] = date.split('-').map(Number)
  const text = `${month}월 ${d}일`
  return date.slice(0, 4) === today.slice(0, 4) ? text : `${year}년 ${text}`
}

const dealLine = (today: string, date: string, floor: number | null, mark: string) =>
  [day(date, today), floor === null ? '' : `${floor}층`, mark].filter(Boolean).join(' · ')

const CONTRACT = { new: '신규', renewal: '갱신', '': '' } as const

/** 실거래가와 견줄 계약 금액(원). 없으면 차이를 내지 않는다. */
export interface Basis {
  label: string
  value: number
}

type Props = {
  source: TradeSource
  link: TradeLink
  type: 'sale' | 'jeonse' | 'monthly'
  basis?: Basis
  /** 상승을 빨강, 하락을 파랑으로 보인다. */
  colored?: boolean
  /** 3개월 평균이 있으면 부를 수 있는 일 */
  action?(average: number): React.ReactNode
}

/** 연결한 단지의 최근 실거래와 3개월 평균. */
export function TradePrices({ source, link, type, basis, colored = false, action }: Props) {
  const { today, money } = useStore()
  const thisMonth = today.slice(0, 4) + today.slice(5, 7)

  const [result, retry] = useLoad(`${JSON.stringify(link)}${type}${today}`, async () => {
    const read = async (count: number) => {
      const months = recentMonths(today, count)
      if (type === 'sale') {
        const answer = await source.months(link.sgg, months, thisMonth)
        return { type, ...summarizeTrades(answer.deals, link, today), fetchedAt: answer.fetchedAt }
      }
      const answer = await source.rents(link.sgg, months, thisMonth)
      return { type, ...summarizeRents(answer.deals, link, today, type), fetchedAt: answer.fetchedAt }
    }
    // 평균에 필요한 달을 먼저 읽고, 거래가 없을 때만 더 거슬러 간다.
    const recent = await read(AVERAGE_MONTHS + 1)
    return recent.latest ? recent : read(SEARCH_MONTHS)
  })

  const compared = (value: number) => basis && <Diff value={value} basis={basis} colored={colored} />

  const average = (label: string, found: { price: number; count: number } | null, note: string) => (
    <Line label={label} value={found ? money(found.price) : '거래 없음'}>
      {found && (
        <>
          {found.count}건{note}
          {basis && <> · {compared(found.price)}</>}
        </>
      )}
    </Line>
  )

  const body = () => {
    if (result.state === 'loading') return <p className="mu">실거래가를 불러오는 중이에요.</p>
    if (result.state === 'failed') {
      return (
        <>
          <p className="mu">{result.message}</p>
          <button type="button" className="link" onClick={retry}>
            다시 시도
          </button>
        </>
      )
    }
    const found = result.value
    const asked = new Date(found.fetchedAt)
    const prices = () => {
      if (!found.latest) return <p className="mu">최근 {SEARCH_MONTHS}개월 거래가 없어요.</p>
      if (found.type === 'sale') {
        const { latest, average: mean } = found as ReturnType<typeof summarizeTrades>
        const deal = latest!
        return (
          <>
            <Line label="최근 실거래" value={money(deal.price)}>
              {dealLine(today, deal.date, deal.floor, deal.direct ? '직거래' : '')}
            </Line>
            {basis && <div className="mu">{compared(deal.price)}</div>}
            {average('3개월 평균', mean, ' · 직거래 제외')}
            {mean && action?.(mean.price)}
          </>
        )
      }
      const { latest, fresh, renewal, unmarked } = found as ReturnType<typeof summarizeRents>
      const deal = latest!
      const monthly = found.type === 'monthly'
      return (
        <>
          <Line
            label={monthly ? '최근 월세' : '최근 전세'}
            value={monthly ? `보증금 ${money(deal.deposit)} / 월 ${money(deal.monthly)}` : money(deal.deposit)}
          >
            {dealLine(today, deal.date, deal.floor, CONTRACT[deal.contract])}
          </Line>
          {!monthly && (
            <>
              {average('신규 3개월 평균', fresh, '')}
              {average('갱신 3개월 평균', renewal, '')}
              {unmarked > 0 && <div className="mu">신규·갱신 표시가 없는 {unmarked}건은 평균에서 뺐어요.</div>}
            </>
          )}
        </>
      )
    }
    return (
      <>
        {prices()}
        <div className="mu">
          국토교통부 실거래가 · {asked.getMonth() + 1}월 {asked.getDate()}일 조회
        </div>
      </>
    )
  }

  return (
    <section className="trade" aria-label={tradeName(link)}>
      <h3>{tradeName(link)}</h3>
      {body()}
    </section>
  )
}
