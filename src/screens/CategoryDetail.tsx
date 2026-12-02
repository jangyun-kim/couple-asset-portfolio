import { useState } from 'react'
import { jeonseComposition, metrics } from '../domain/metrics'
import type { AmountAsset, Asset, Category, Loan, StockAsset } from '../domain/types'
import { displayName, inScope, positive, returnRate, stockSummary, summarize, unitPrice, valueOf } from '../domain/valuation'
import { useOpenForm } from '../state/forms'
import { useStore } from '../state/store'
import { Donut, type DonutSegment } from '../ui/Donut'
import { List, Row, RowIcon } from '../ui/List'
import { Segmented } from '../ui/Segmented'
import { dotDate, META, percent, type Kind } from './meta'
import { BackNav, ItemSwipe, OwnerBar, Rate, tone, TopItems } from './parts'

export function CategoryDetail({ category }: { category: Kind }) {
  return (
    <>
      <BackNav />
      <h1>{META[category].label}</h1>
      <OwnerBar />
      {category === 'loan' ? <Loans /> : category === 'stock' ? <Stocks /> : <Amounts category={category} />}
    </>
  )
}

const number = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 10 })

const Empty = () => (
  <List>
    <div className="r mu">해당 자산이 없습니다</div>
  </List>
)

/** 명의, 구분, 금리, 만기, 메모 */
function useDescribe() {
  const { data } = useStore()
  return (item: AmountAsset | Loan) => {
    const lease = 'category' in item && item.category === 'jeonse'
    return [
      data.owners.find((o) => o.id === item.ownerId)?.name,
      item.kind,
      item.rate === undefined ? '' : `연 ${item.rate}%`,
      item.maturity ? `${dotDate(item.maturity)} ${lease ? '계약 만료' : '만기'}` : '',
      item.memo,
    ]
      .filter(Boolean)
      .join(' · ')
  }
}

/** 편집할 수 있으면 행을 눌러 수정한다. */
function useEdit() {
  const { role } = useStore()
  const openForm = useOpenForm()
  return (target: 'asset' | 'loan', id: string) =>
    role === 'editor' ? () => openForm({ kind: 'edit', target, id }) : undefined
}

function Loans() {
  const { data, scope, money } = useStore()
  const describe = useDescribe()
  const edit = useEdit()
  const loans = inScope(data.loans, scope)
  const interest = metrics(data, scope).find((m) => m.id === 'interest')?.value ?? 0

  return (
    <>
      <div className="card">
        <div className="mu">남은 대출</div>
        <div className="big">{money(summarize(data, scope).debt)}</div>
        <div className="mu">예상 월 이자 약 {money(interest)}</div>
      </div>
      {loans.length === 0 && <Empty />}
      {loans.length > 0 && (
        <List>
          {loans.map((l) => (
            <ItemSwipe key={l.id} target="loan" id={l.id}>
              <Row
                lead={<RowIcon color={META.loan.color}>%</RowIcon>}
                title={displayName(l, data)}
                sub={describe(l)}
                value={money(l.balance)}
                onClick={edit('loan', l.id)}
              />
            </ItemSwipe>
          ))}
        </List>
      )}
    </>
  )
}

function Amounts({ category }: { category: Exclude<Category, 'stock'> }) {
  const { data, scope, money } = useStore()
  const describe = useDescribe()
  const edit = useEdit()
  const items = inScope(data.assets, scope).filter((a): a is AmountAsset => a.category === category)
  const total = items.reduce((sum, a) => sum + (valueOf(a, data) ?? 0), 0)
  const { color, icon } = META[category]

  return (
    <>
      <div className="card">
        <div className="mu">합계</div>
        <div className="big">{money(total)}</div>
      </div>
      {items.length === 0 && <Empty />}
      {items.length > 0 && (
        <List>
          {items.map((a) => {
            const rate = returnRate(a, data)
            return (
              <ItemSwipe key={a.id} target="asset" id={a.id}>
                <Row
                  lead={<RowIcon color={color}>{icon}</RowIcon>}
                  title={displayName(a, data)}
                  sub={describe(a)}
                  value={money(a.amount)}
                  valueSub={rate === null ? percent(a.amount, total) : <Rate value={rate} />}
                  onClick={edit('asset', a.id)}
                />
              </ItemSwipe>
            )
          })}
        </List>
      )}
      {category === 'jeonse' && items.length > 0 && <Composition items={items} />}
      {category === 'realestate' &&
        items.map((a) => (
          <a
            key={a.id}
            className="del"
            target="_blank"
            rel="noopener noreferrer"
            href={`https://search.naver.com/search.naver?query=${encodeURIComponent(`${displayName(a, data)} 시세`)}`}
          >
            {displayName(a, data)} 시세 검색 ›
          </a>
        ))}
    </>
  )
}

/** 보증금을 내 돈과 빌린 돈(연결한 대출)으로 나눠 보여준다. */
function Composition({ items }: { items: AmountAsset[] }) {
  const { data, money } = useStore()
  const parts = items.map((a) => jeonseComposition(data, a.id))
  const own = parts.reduce((sum, x) => sum + x.own, 0)
  const borrowed = parts.reduce((sum, x) => sum + x.borrowed, 0)
  const whole = own + borrowed
  if (whole <= 0) return null
  const share = Math.round((own / whole) * 100)

  return (
    <>
      <h2 className="hd">보증금 구성</h2>
      <div className="card">
        <div className="between">
          <span>
            내 돈 <b>{money(own)}</b>
          </span>
          <span>
            빌린 돈 <b>{money(borrowed)}</b>
          </span>
        </div>
        <div className="pr compose" aria-hidden="true">
          <i style={{ width: `${share}%` }} />
        </div>
        <div className="mu">
          내 돈 {share}% · 대출 {100 - share}%
        </div>
      </div>
    </>
  )
}

type Filter = 'all' | 'domestic' | 'overseas'
type Side = Exclude<Filter, 'all'>

const SIDES: readonly Side[] = ['domestic', 'overseas']
const SIDE: Record<Side, { label: string; color: string }> = {
  domestic: { label: '국내', color: '#007aff' },
  overseas: { label: '해외', color: '#5856d6' },
}
const FILTERS = [['all', '전체'], ['domestic', '국내'], ['overseas', '해외']] as const
const PALETTE = ['#007aff', '#5856d6', '#32ade6', '#ffcc00', '#34c759', '#ff9500', '#ff2d55', '#a2845e']

const sideOf = (a: StockAsset): Side => (a.market === 'OVERSEAS' ? 'overseas' : 'domestic')

function Stocks() {
  const { data, scope, money, hidden } = useStore()
  const [filter, setFilter] = useState<Filter>('all')
  const stocks = inScope(data.assets, scope).filter((a): a is StockAsset => a.category === 'stock')
  const shown = stocks.filter((a) => filter === 'all' || sideOf(a) === filter)
  const summary = stockSummary(data, scope, filter)
  const priced = (items: Asset[]) =>
    items.flatMap((asset) => {
      const value = valueOf(asset, data)
      return value === null ? [] : [{ asset, value }]
    })

  const sides: DonutSegment[] = SIDES.map((side) => ({
    id: side,
    ...SIDE[side],
    value: stockSummary(data, scope, side).value,
  }))
  const segments: DonutSegment[] =
    filter === 'all'
      ? sides
      : priced(shown).map(({ asset, value }, i) => ({
          id: asset.id,
          label: displayName(asset, data),
          value,
          color: PALETTE[i % PALETTE.length]!,
        }))

  const detail = (id: string) => {
    if (filter === 'all') {
      const side = id as Side
      return (
        <>
          <TopItems items={priced(stocks.filter((a) => sideOf(a) === side))} />
          <button type="button" onClick={() => setFilter(side)}>
            자세히 보기 ›
          </button>
        </>
      )
    }
    const stock = stocks.find((a) => a.id === id)
    if (!stock) return null
    const rate = returnRate(stock, data)
    return (
      <>
        <div className="amount">{money(valueOf(stock, data) ?? 0)}</div>
        <div className="ln">
          <span className="mu">
            {data.owners.find((o) => o.id === stock.ownerId)?.name} · {number(stock.quantity)}주
          </span>
          {rate !== null && <Rate value={rate} />}
        </div>
      </>
    )
  }

  const label = FILTERS.find(([v]) => v === filter)![1]
  const sign = summary.gain > 0 && !hidden ? '+' : ''

  return (
    <>
      <Segmented value={filter} options={FILTERS} onChange={setFilter} />
      <div className="card dc">
        {/* 전환하면 고른 조각을 새로 시작한다. */}
        <Donut key={filter} segments={segments} center={[`${label} 평가금액`, money(summary.value)]} renderDetail={detail} />
        {summary.rate !== null && (
          <div className={`gain ${tone(summary.gain)}`}>
            {sign}
            {money(summary.gain)} ({summary.rate > 0 ? '+' : ''}
            {(summary.rate * 100).toFixed(1)}%)
          </div>
        )}
      </div>
      {filter === 'all' && summary.value > 0 && (
        <List>
          {sides
            .filter((s) => s.value > 0)
            .map((s) => (
              <Row
                key={s.id}
                lead={<RowIcon color={s.color}>{s.label[0]}</RowIcon>}
                title={s.label}
                value={money(s.value)}
                valueSub={percent(s.value, summary.value)}
                onClick={() => setFilter(s.id as Side)}
              />
            ))}
        </List>
      )}
      {shown.length === 0 && <Empty />}
      {SIDES.map((side) => {
        const items = shown.filter((a) => sideOf(a) === side)
        if (items.length === 0) return null
        return (
          <section key={side}>
            <h2 className="hd">{SIDE[side].label} 종목</h2>
            <List>
              {items.map((a) => (
                <StockRow key={a.id} stock={a} />
              ))}
            </List>
          </section>
        )
      })}
      <p className="mu hint">
        시세는 지연 시세 ·{' '}
        {positive(data.fx) ? `원/달러 ${number(data.fx)}원 적용` : '원/달러 환율을 불러오지 못했습니다'}
      </p>
    </>
  )
}

function StockRow({ stock }: { stock: StockAsset }) {
  const { data, role, money, hidden } = useStore()
  const edit = useEdit()
  const name = displayName(stock, data)
  const value = valueOf(stock, data)
  const price = unitPrice(stock, data)
  const rate = returnRate(stock, data)

  const priceText = () => {
    if (price === null) return role === 'editor' ? '시세 없음 · 현재가 입력' : '시세 없음'
    const amount = hidden ? money(price) : stock.market === 'OVERSEAS' ? `$${number(price)}` : `${number(price)}원`
    const manual = positive(data.quotes[stock.id]) ? '' : ' (직접 입력)'
    // 가격은 있는데 평가금액이 없으면 환율이 없는 것이다.
    return `${amount}${manual}${value === null ? ' · 환율 없음' : ''}`
  }

  return (
    <ItemSwipe target="asset" id={stock.id}>
      <Row
        lead={<RowIcon color={META.stock.color}>{name.slice(0, 1)}</RowIcon>}
        title={name}
        sub={[data.owners.find((o) => o.id === stock.ownerId)?.name, `${number(stock.quantity)}주`, priceText()]
          .filter(Boolean)
          .join(' · ')}
        value={value === null ? undefined : money(value)}
        valueSub={rate === null ? undefined : <Rate value={rate} />}
        onClick={edit('asset', stock.id)}
      />
    </ItemSwipe>
  )
}
