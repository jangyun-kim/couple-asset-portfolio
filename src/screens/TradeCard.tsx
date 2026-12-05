import type { TradeSource } from '../data/molit'
import { recentMonths, summarizeTrades, AVERAGE_MONTHS, type TradeLink } from '../domain/trade'
import { useStore } from '../state/store'
import { useLoad } from '../state/useLoad'

export const SEARCH_MONTHS = 12

export const tradeName = (link: TradeLink) => `${link.apt} · 전용 ${link.area}㎡`

/** 올해가 아니면 연도를 붙인다. */
function day(date: string, today: string): string {
  const [year, month, d] = date.split('-').map(Number)
  const text = `${month}월 ${d}일`
  return date.slice(0, 4) === today.slice(0, 4) ? text : `${year}년 ${text}`
}

/** 연결한 단지의 최근 실거래와 3개월 평균. 보여주기만 한다. */
export function TradeCard({ source, link }: { source: TradeSource; link: TradeLink }) {
  const { today, money } = useStore()
  const thisMonth = today.slice(0, 4) + today.slice(5, 7)

  const [result, retry] = useLoad(`${JSON.stringify(link)}${today}`, async () => {
    const read = async (count: number) => {
      const answer = await source.months(link.sgg, recentMonths(today, count), thisMonth)
      return { ...summarizeTrades(answer.deals, link, today), fetchedAt: answer.fetchedAt }
    }
    // 평균에 필요한 달을 먼저 읽고, 거래가 없을 때만 더 거슬러 간다.
    const recent = await read(AVERAGE_MONTHS + 1)
    return recent.latest ? recent : read(SEARCH_MONTHS)
  })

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
    const { latest, average, fetchedAt } = result.value
    const asked = new Date(fetchedAt)
    return (
      <>
        {latest ? (
          <>
            <div className="between">
              <span>최근 실거래</span>
              <b>{money(latest.price)}</b>
            </div>
            <div className="mu">
              {[day(latest.date, today), latest.floor === null ? '' : `${latest.floor}층`, latest.direct ? '직거래' : ''].filter(Boolean).join(' · ')}
            </div>
            <div className="between">
              <span>3개월 평균</span>
              <b>{average ? money(average.price) : '거래 없음'}</b>
            </div>
            {average && <div className="mu">{average.count}건 · 직거래 제외</div>}
          </>
        ) : (
          <p className="mu">최근 {SEARCH_MONTHS}개월 거래가 없어요.</p>
        )}
        <div className="mu">
          국토교통부 실거래가 · {asked.getMonth() + 1}월 {asked.getDate()}일 조회
        </div>
      </>
    )
  }

  return (
    <section className="card trade" aria-label={tradeName(link)}>
      <h2>{tradeName(link)}</h2>
      {body()}
    </section>
  )
}
