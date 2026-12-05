import { daysUntil, dLabel } from '../domain/events'
import { DEAL_LABEL, dealOf, housingOf } from '../domain/home'
import { jeonseComposition } from '../domain/metrics'
import type { AmountAsset } from '../domain/types'
import { displayName, positive } from '../domain/valuation'
import { useOpenForm } from '../state/forms'
import { errorMessage, useStore } from '../state/store'
import { useTrades } from '../state/trade'
import { useToast } from '../ui/Toast'
import { Diff, Line } from './homeLines'
import { dotDate } from './meta'
import { TradePrices, type Basis } from './TradeCard'

/** 전세·월세·분양·매매 한 건의 계약 내용과 연결한 단지의 실거래가 */
export function HomeCard({ asset }: { asset: AmountAsset }) {
  const { data, today, money, role, status, mutate } = useStore()
  const trades = useTrades()
  const openForm = useOpenForm()
  const toast = useToast()
  const deal = dealOf(asset)
  if (!deal) return null

  const editor = role === 'editor'
  const { home } = asset
  const name = displayName(asset, data)
  const borrowed = data.loans.filter((l) => l.assetId === asset.id).reduce((sum, l) => sum + (Number.isFinite(l.balance) ? l.balance : 0), 0)

  const dated = (label: string) => {
    if (!asset.maturity) return null
    const left = daysUntil(asset.maturity, today)
    return <Line label={label} value={[dotDate(asset.maturity), left === null ? '' : dLabel(left)].filter(Boolean).join(' · ')} />
  }

  const basisOf = (label: string, value: number | undefined): Basis | undefined => (positive(value) ? { label, value } : undefined)
  const basis =
    deal === 'jeonse'
      ? basisOf('보증금', asset.amount)
      : deal === 'presale'
        ? basisOf('분양가', home?.presale?.price)
        : deal === 'sale'
          ? basisOf('매입가', asset.principal)
          : undefined

  const takeAverage = async (average: number) => {
    try {
      await mutate({ type: 'saveAsset', asset: { ...asset, amount: average }, existing: true })
    } catch (error) {
      toast(errorMessage(error, '저장하지 못했습니다'))
      return
    }
    toast('평가액에 반영했어요')
  }

  const contract = () => {
    if (deal === 'jeonse' || deal === 'monthly') {
      const { own } = jeonseComposition(data, asset.id)
      return (
        <>
          <Line label="보증금" value={money(asset.amount)}>
            {borrowed > 0 && `내 돈 ${money(own)} · 대출 ${money(borrowed)}`}
          </Line>
          {deal === 'monthly' && home?.monthly !== undefined && <Line label="월세" value={money(home.monthly)} />}
          {home?.signed && <Line label="계약일" value={dotDate(home.signed)} />}
          {dated('계약 만료')}
        </>
      )
    }
    if (deal === 'presale') {
      const { price, expected } = home!.presale!
      return (
        <>
          <Line label="분양가" value={money(price)} />
          <Line label="지금까지 낸 돈" value={money(asset.amount)} />
          <Line label="남은 돈" value={money(Math.max(0, price - asset.amount))} />
          {borrowed > 0 && <Line label="연결 대출" value={money(borrowed)} />}
          {dated('입주 예정')}
          {expected !== undefined && (
            <Line label="예상 시세" value={money(expected)}>
              <Diff value={expected} basis={basis!} colored />
            </Line>
          )}
        </>
      )
    }
    return (
      <>
        {positive(asset.principal) && <Line label="매입가" value={money(asset.principal)} />}
        {home?.signed && <Line label="매입일" value={dotDate(home.signed)} />}
        {borrowed > 0 && <Line label="연결 대출" value={money(borrowed)} />}
        <Line label="현재 평가액" value={money(asset.amount)}>
          {basis && <Diff value={asset.amount} basis={basis} colored />}
        </Line>
      </>
    )
  }

  return (
    <section className="card home" aria-label={`${name} 계약`}>
      <h2>
        {name} · {DEAL_LABEL[deal]}
      </h2>
      {contract()}
      {trades && asset.trade && housingOf(asset) === '아파트' && (
        <TradePrices
          source={trades}
          link={asset.trade}
          type={deal === 'jeonse' || deal === 'monthly' ? deal : 'sale'}
          basis={basis}
          colored={deal === 'sale' || deal === 'presale'}
          action={
            deal === 'sale' && editor
              ? (average) => (
                  <button type="button" className="del blue" disabled={status === 'saving'} onClick={() => void takeAverage(average)}>
                    3개월 평균을 평가액에 반영
                  </button>
                )
              : undefined
          }
        />
      )}
      {deal === 'presale' && editor && (
        <button type="button" className="del blue" onClick={() => openForm({ kind: 'movein', id: asset.id })}>
          입주했어요
        </button>
      )}
    </section>
  )
}
