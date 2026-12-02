import { useEffect } from 'react'
import { goalItemIds, goalScope, goalUnpriced } from '../domain/goals'
import { CATEGORY_LABEL, GOAL_TYPE_LABEL, type Goal, type Portfolio } from '../domain/types'
import { displayName } from '../domain/valuation'
import { useOpenForm } from '../state/forms'
import { useStore } from '../state/store'
import { useGoalView } from './GoalList'
import { dotDate } from './meta'
import { BackNav, ItemList } from './parts'

export function GoalDetail({ id }: { id: string }) {
  const { data, back } = useStore()
  // 명의 선택과 관계없이 찾는다.
  const goal = data.goals.find((g) => g.id === id)
  const missing = !goal

  // 목표가 삭제되면 앞 화면으로 돌아간다.
  useEffect(() => {
    if (missing) back()
  }, [missing, back])

  return goal ? <Detail goal={goal} /> : null
}

/** 방식과, 연결한 종류나 항목 */
function method(p: Portfolio, g: Goal): string {
  const label = GOAL_TYPE_LABEL[g.type]
  if (g.type === 'category') return g.category ? `${label} · ${CATEGORY_LABEL[g.category]}` : label
  if (g.type !== 'asset' && g.type !== 'loan') return label
  const item = (g.type === 'asset' ? p.assets : p.loans).find((x) => x.id === g.refId)
  return `${label} · ${item ? displayName(item, p) : '연결 항목 없음'}`
}

function Detail({ goal }: { goal: Goal }) {
  const { data, role, money } = useStore()
  const openForm = useOpenForm()
  const view = useGoalView(goal)
  const { status, current, left, monthsLeft, perMonth, missing, unpriced, percent } = view
  const loan = goal.type === 'loan'
  const scope = goalScope(data, goal)
  const items = goalItemIds(data, goal)
  const excluded = unpriced ? 0 : goalUnpriced(data, goal)
  const overdue = status === 'overdue'
  const state = missing ? '연결 항목 없음' : overdue ? '기한 지남' : status === 'done' ? '달성' : unpriced ? '시세 없음' : ''
  const remaining = !overdue && monthsLeft !== null && monthsLeft > 0 ? monthsLeft : null

  const rows: [string, string][] = [
    ['방식', method(data, goal)],
    ['범위', scope === 'all' ? '전체' : (data.owners.find((o) => o.id === scope)?.name ?? '')],
  ]
  if (!missing) rows.push([loan ? '갚은 금액' : '현재 금액', unpriced ? '시세 없음' : money(current)])
  rows.push([loan ? '갚을 총액' : '목표 금액', money(goal.target)])
  if (!missing && !unpriced) rows.push(['남은 금액', money(left)])
  if (goal.targetMonth) {
    rows.push(['목표 시점', [dotDate(goal.targetMonth), remaining && `${remaining}개월 남음`].filter(Boolean).join(' · ')])
  }
  if (percent !== null && status === 'active' && remaining && perMonth !== null) {
    rows.push([loan ? '매월 갚아야 할 금액' : '매월 모아야 할 금액', money(perMonth)])
  }

  return (
    <>
      <BackNav />
      <h1 className="long">{goal.name}</h1>
      <div className="card goal">
        {state && <div className={overdue ? 'state up' : 'state mu'}>{state}</div>}
        <Ring percent={percent} done={status === 'done'} />
      </div>
      <div className="card calc">
        {rows.map(([label, value]) => (
          <div className="kv" key={label}>
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {excluded > 0 && <p className="mu hint">시세 없는 종목 {excluded}개는 현재 금액에서 뺐습니다</p>}
      {items.length > 0 && (
        <>
          <h2 className="hd">연결된 항목</h2>
          <ItemList ids={items} />
        </>
      )}
      {goal.memo && <div className="card memo">{goal.memo}</div>}
      {role === 'editor' && (
        <button type="button" className="del blue" onClick={() => openForm({ kind: 'goal', id: goal.id })}>
          목표 수정
        </button>
      )}
    </>
  )
}

const RADIUS = 80
const LENGTH = 2 * Math.PI * RADIUS

/** 달성률 도넛. 달성률을 알 수 없으면 빈 고리만 그린다. */
function Ring({ percent, done }: { percent: number | null; done: boolean }) {
  const label = percent === null ? undefined : `달성률 ${percent}%`
  return (
    <svg className="donut" viewBox="0 0 200 200" role={label && 'img'} aria-label={label} aria-hidden={label ? undefined : true}>
      <circle cx="100" cy="100" r={RADIUS} fill="none" stroke="var(--sep)" strokeWidth="18" />
      {percent !== null && percent > 0 && (
        <circle
          cx="100"
          cy="100"
          r={RADIUS}
          fill="none"
          stroke={done ? '#34c759' : 'var(--blue)'}
          strokeWidth="18"
          strokeLinecap="round"
          strokeDasharray={`${(percent / 100) * LENGTH} ${LENGTH}`}
          transform="rotate(-90 100 100)"
        />
      )}
      {percent !== null && (
        <text x="100" y="110" textAnchor="middle" fontSize="30" fontWeight="700" fill="var(--tx)">
          {percent}%
        </text>
      )}
    </svg>
  )
}
