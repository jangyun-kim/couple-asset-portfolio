import { goalProgress, goalUnpriced, visibleGoals } from '../domain/goals'
import type { Goal } from '../domain/types'
import { useOpenForm } from '../state/forms'
import { useStore } from '../state/store'
import { List } from '../ui/List'
import { SwipeRow } from '../ui/SwipeRow'
import { dotDate } from './meta'

/** 화면에 보여줄 목표의 상태 */
export function useGoalView(goal: Goal) {
  const { data, today } = useStore()
  const progress = goalProgress(data, goal, today)
  const missing = progress.status === 'missingRef'
  // 연결한 종목의 시세가 없으면 현재 금액을 알 수 없다. 0원으로 보여주지 않는다.
  const unpriced = goal.type === 'asset' && goalUnpriced(data, goal) > 0
  return {
    ...progress,
    missing,
    unpriced,
    // 갚을 총액보다 잔액이 크면 갚은 금액은 0으로 보여준다.
    current: Math.max(0, progress.current),
    /**
     * 달성률(%). 계산할 수 없으면 null. 달성 전에 반올림으로 100%가 되지 않게 버린다.
     * 0.29 * 100이 28.999…가 되는 부동소수 오차는 버리기 전에 없앤다.
     */
    percent: missing || unpriced ? null : Math.floor(progress.rate * 100 + 1e-10),
  }
}

/** 홈의 목표 목록. 만든 순서로 보여준다. */
export function GoalList() {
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
  const { role, money, go, remove } = useStore()
  const { status, left, missing, unpriced, percent } = useGoalView(goal)
  const when = goal.targetMonth ? `${dotDate(goal.targetMonth)}까지` : '기한 없음'
  const rest = unpriced ? '시세 없음' : `남은 금액 ${money(left)}`
  const summary = missing
    ? '연결 항목 없음'
    : status === 'done'
      ? '목표를 달성했습니다 · 달성'
      : status === 'overdue'
        ? `기한 지남 · ${rest}`
        : `${rest} · ${when}`

  const row = (
    <button type="button" className="r" onClick={() => go({ name: 'goal', id: goal.id })}>
      <span className="g">
        <span className="between">
          <b>{goal.name}</b>
          {percent !== null && <b>{percent}%</b>}
        </span>
        {percent !== null && (
          <span className="pr" aria-hidden="true">
            <i className={status === 'done' ? 'done' : undefined} style={{ width: `${percent}%` }} />
          </span>
        )}
        <span className="mu">{summary}</span>
      </span>
      <span className="chev" aria-hidden="true">
        ›
      </span>
    </button>
  )
  return role === 'editor' ? <SwipeRow onDelete={() => void remove('goal', goal.id)}>{row}</SwipeRow> : row
}
