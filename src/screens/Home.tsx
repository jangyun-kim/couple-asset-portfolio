import { useState } from 'react'
import { dLabel, events, type PlanEvent } from '../domain/events'
import { goalProgress, visibleGoals } from '../domain/goals'
import { monthChange, trend } from '../domain/trend'
import type { Category, Goal } from '../domain/types'
import { byCategory, inScope, summarize, valueOf } from '../domain/valuation'
import { useOpenForm } from '../state/forms'
import { errorMessage, useStore } from '../state/store'
import { Donut } from '../ui/Donut'
import { List, Row, RowIcon } from '../ui/List'
import { LoadingButton } from '../ui/LoadingButton'
import { SearchBar } from '../ui/SearchBar'
import { Segmented } from '../ui/Segmented'
import { Switch } from '../ui/Switch'
import { useToast } from '../ui/Toast'
import { TrendChart } from '../ui/TrendChart'
import { dotDate, META, percent, type Kind } from './meta'
import { HideButton } from './parts'

const TOP_ITEMS = 3
const HOUSING_SWITCH = '주거 자산(전세·부동산) 빼고 보기'

function asOf(fetchedAt: string): string {
  const date = new Date(fetchedAt)
  return Number.isNaN(date.getTime()) ? '' : `${date.getMonth() + 1}월 ${date.getDate()}일 기준`
}

export function Home() {
  const { data, scope } = useStore()
  const [query, setQuery] = useState('')
  const searching = query.trim() !== ''

  return (
    <>
      <div className="nav">
        <span className="mu">{asOf(data.fetchedAt)}</span>
        <HideButton />
      </div>
      <h1>우리 자산</h1>
      <SearchBar value={query} onChange={setQuery} />
      {searching ? (
        <SearchResults query={query} />
      ) : (
        <>
          <Owners />
          <NetCard />
          <Assets />
          <Debts />
          {scope === 'all' && <Trend />}
          <Goals />
          <NextEvent />
          <Refresh />
        </>
      )}
    </>
  )
}

/** 이름, 명의, 종류로 모든 자산과 대출을 찾는다. */
function SearchResults({ query }: { query: string }) {
  const { data, role, money } = useStore()
  const openForm = useOpenForm()
  const ownerName = (id: string) => data.owners.find((o) => o.id === id)?.name ?? ''
  const needle = query.trim().toLowerCase()

  const all = [
    ...data.assets.map((a) => {
      const value = valueOf(a, data)
      const kind: Kind = a.category
      return { target: 'asset' as const, item: a, kind, amount: value === null ? '시세 없음' : money(value) }
    }),
    ...data.loans.map((l) => {
      const kind: Kind = 'loan'
      return { target: 'loan' as const, item: l, kind, amount: money(-l.balance) }
    }),
  ]
  const found = all.filter(({ item, kind }) =>
    `${item.name} ${ownerName(item.ownerId)} ${META[kind].label}`.toLowerCase().includes(needle),
  )

  return (
    <section aria-label="검색 결과">
      <List className="soft">
        {found.map(({ target, item, kind, amount }) => (
          <Row
            key={item.id}
            lead={<RowIcon color={META[kind].color}>{META[kind].icon}</RowIcon>}
            title={item.name}
            sub={`${META[kind].label} · ${ownerName(item.ownerId)}`}
            value={amount}
            onClick={role === 'editor' ? () => openForm({ kind: 'edit', target, id: item.id }) : undefined}
          />
        ))}
        {found.length === 0 && <div className="r mu">검색 결과가 없습니다</div>}
      </List>
    </section>
  )
}

function Owners() {
  const { data, scope, setScope, role } = useStore()
  const openForm = useOpenForm()
  return (
    <>
      <Segmented
        value={scope}
        options={[['all', '전체'], ...data.owners.map((o) => [o.id, o.name] as const)]}
        onChange={setScope}
      />
      {role === 'editor' && (
        <div className="ownedit">
          <button type="button" className="link" onClick={() => openForm({ kind: 'owners' })}>
            명의 편집
          </button>
        </div>
      )}
    </>
  )
}

function NetCard() {
  const { data, scope, today, money } = useStore()
  const { total, debt, net, unpriced } = summarize(data, scope)
  const change = scope === 'all' ? monthChange(data, today) : null
  const direction = !change || change.amount === 0 ? 'mu' : change.amount > 0 ? 'up' : 'dn'

  return (
    <div className="card">
      <div className="mu">순자산</div>
      <div className="big">{money(net)}</div>
      {change && (
        <div className={`change ${direction}`}>
          {direction === 'up' ? '▲ ' : direction === 'dn' ? '▼ ' : ''}
          {money(Math.abs(change.amount))} ({Math.abs(change.rate * 100).toFixed(1)}%) 지난달보다
        </div>
      )}
      <div className="split2">
        <div>
          <div className="mu">총자산</div>
          {money(total)}
        </div>
        <div>
          <div className="mu">대출</div>
          {money(-debt)}
        </div>
      </div>
      {unpriced.length > 0 && <div className="mu notice">시세 없는 종목 {unpriced.length}개는 합계에서 뺐습니다</div>}
    </div>
  )
}

/** 자산 도넛과 종류별 목록. 대출은 넣지 않는다. */
function Assets() {
  const { data, scope, money, excludeHousing, setExcludeHousing, go } = useStore()
  const groups = byCategory(data, scope, { excludeHousing })
  const total = groups.reduce((sum, g) => sum + g.value, 0)

  return (
    <>
      <div className="card dc">
        <Donut
          segments={groups.map((g) => ({
            id: g.category,
            label: META[g.category].label,
            value: g.value,
            color: META[g.category].color,
          }))}
          center={[excludeHousing ? '주거 제외 자산' : '총자산', money(total)]}
          renderDetail={(id) => <CategoryDetail category={id as Category} />}
        />
        <div className="sw">
          <span>{HOUSING_SWITCH}</span>
          <Switch label={HOUSING_SWITCH} checked={excludeHousing} onChange={setExcludeHousing} />
        </div>
      </div>
      <h2 className="hd">자산</h2>
      <List>
        {groups.map((g) => (
          <Row
            key={g.category}
            lead={<RowIcon color={META[g.category].color}>{META[g.category].icon}</RowIcon>}
            title={META[g.category].label}
            sub={`${g.count}개 항목`}
            value={money(g.value)}
            valueSub={percent(g.value, total)}
            onClick={() => go({ name: 'category', category: g.category })}
          />
        ))}
        {groups.length === 0 && <div className="r mu">해당 자산이 없습니다</div>}
      </List>
    </>
  )
}

/** 도넛에서 고른 종류의 금액과 큰 항목 */
function CategoryDetail({ category }: { category: Category }) {
  const { data, scope, money, go } = useStore()
  const items = inScope(data.assets, scope)
    .filter((a) => a.category === category)
    .flatMap((a) => {
      const value = valueOf(a, data)
      return value === null ? [] : [{ asset: a, value }]
    })
    .sort((a, b) => b.value - a.value)

  return (
    <>
      <div className="amount">{money(items.reduce((sum, x) => sum + x.value, 0))}</div>
      {items.slice(0, TOP_ITEMS).map(({ asset, value }) => (
        <div className="ln item" key={asset.id}>
          <span>
            {asset.name} <span className="mu">{data.owners.find((o) => o.id === asset.ownerId)?.name}</span>
          </span>
          <span>{money(value)}</span>
        </div>
      ))}
      {items.length > TOP_ITEMS && <div className="mu more">외 {items.length - TOP_ITEMS}개</div>}
      <button type="button" onClick={() => go({ name: 'category', category })}>
        자세히 보기 ›
      </button>
    </>
  )
}

function Debts() {
  const { data, scope, money, go } = useStore()
  const count = inScope(data.loans, scope).length
  if (count === 0) return null
  const { total, debt } = summarize(data, scope)

  return (
    <>
      <h2 className="hd">부채</h2>
      <List>
        <Row
          lead={<RowIcon color={META.loan.color}>−</RowIcon>}
          title="대출"
          sub={`${count}건`}
          value={money(-debt)}
          valueSub={total > 0 ? `총자산의 ${percent(debt, total)}` : undefined}
          onClick={() => go({ name: 'category', category: 'loan' })}
        />
      </List>
    </>
  )
}

function Trend() {
  const { data, today, trendRange, setTrendRange } = useStore()
  return (
    <>
      <h2 className="hd">순자산 추이</h2>
      <div className="card">
        <Segmented
          value={trendRange}
          options={[
            [3, '3개월'],
            [6, '6개월'],
            [12, '1년'],
          ]}
          onChange={setTrendRange}
        />
        <TrendChart points={trend(data, today, trendRange)} />
      </div>
    </>
  )
}

function Goals() {
  const { data, scope, role } = useStore()
  const openForm = useOpenForm()
  const goals = visibleGoals(data, scope)

  return (
    <>
      <h2 className="hd">목표</h2>
      <List>
        {goals.map((g) => (
          <GoalRow key={g.id} goal={g} />
        ))}
        {goals.length === 0 && <div className="r mu">아직 목표가 없습니다</div>}
      </List>
      {role === 'editor' && (
        <button type="button" className="del blue" onClick={() => openForm({ kind: 'goal' })}>
          + 목표 추가
        </button>
      )}
    </>
  )
}

function GoalRow({ goal }: { goal: Goal }) {
  const { data, today, money, go } = useStore()
  const { status, rate, left } = goalProgress(data, goal, today)
  const missing = status === 'missingRef'
  // 달성 전에 반올림으로 100%가 되지 않게 버린다.
  const shown = Math.floor(rate * 100)
  const when = goal.targetMonth ? `${dotDate(goal.targetMonth)}까지` : '기한 없음'
  const summary = missing
    ? '연결 항목 없음'
    : status === 'done'
      ? '목표를 달성했습니다 · 달성'
      : `남은 금액 ${money(left)} · ${status === 'overdue' ? '기한 지남' : when}`

  return (
    <button type="button" className="r" onClick={() => go({ name: 'goal', id: goal.id })}>
      <span className="g">
        <span className="between">
          <b>{goal.name}</b>
          {!missing && <b>{shown}%</b>}
        </span>
        {!missing && (
          <span className="pr" aria-hidden="true">
            <i className={status === 'done' ? 'done' : undefined} style={{ width: `${shown}%` }} />
          </span>
        )}
        <span className="mu">{summary}</span>
      </span>
      <span className="chev" aria-hidden="true">
        ›
      </span>
    </button>
  )
}

/** 가장 가까운 일정 한 건. 지난 일정이 있으면 먼저 보여준다. */
function NextEvent() {
  const { data, scope, today } = useStore()
  const next = events(data, scope, today)[0]
  if (!next) return null
  return (
    <>
      <h2 className="hd">다가오는 일정</h2>
      <List>
        <EventRow event={next} />
      </List>
    </>
  )
}

function EventRow({ event }: { event: PlanEvent }) {
  const { data, go } = useStore()
  const custom = event.kind === 'custom'
  const owner = data.owners.find((o) => o.id === event.ownerId)?.name
  return (
    <Row
      lead={<RowIcon color={custom ? '#ff2d55' : '#af52de'}>D</RowIcon>}
      title={event.title}
      sub={[dotDate(event.date), owner, custom ? '직접 추가' : ''].filter(Boolean).join(' · ')}
      value={dLabel(event.daysLeft)}
      onClick={() => {
        // 일정 탭의 상세로 가서, 뒤로 가면 일정 목록이 나온다.
        go({ name: 'plan' })
        go({ name: 'event', id: event.id })
      }}
    />
  )
}

function Refresh() {
  const { refresh, status } = useStore()
  const toast = useToast()
  return (
    <LoadingButton
      className="del blue"
      loadingLabel="불러오는 중"
      disabled={status === 'saving'}
      onPress={async () => {
        try {
          await refresh()
          toast('시세를 새로 불러왔습니다')
        } catch (error) {
          toast(errorMessage(error, '불러오지 못했습니다'))
        }
      }}
    >
      시세 새로고침
    </LoadingButton>
  )
}
