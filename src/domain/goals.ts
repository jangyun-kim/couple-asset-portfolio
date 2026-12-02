import { monthNumber, monthNumberOfDate } from './events'
import type { Goal, Portfolio, Scope } from './types'
import { finiteOrNull, inScope, positive, summarize, valueOf } from './valuation'

export interface GoalProgress {
  status: 'active' | 'done' | 'overdue' | 'missingRef'
  /** 원. 대출 상환 목표는 잔액이 갚을 총액보다 크면 음수 */
  current: number
  /** 0~1 */
  rate: number
  left: number
  /** 목표 시점까지 남은 개월(지났으면 0). 시점이 없거나 날짜가 틀리면 null */
  monthsLeft: number | null
  perMonth: number | null
}

/** 연결한 자산·대출. 연결이 필요 없는 방식이거나 항목이 없으면 undefined. */
function linkedItem(p: Portfolio, g: Goal) {
  if (g.type === 'asset') return p.assets.find((a) => a.id === g.refId)
  if (g.type === 'loan') return p.loans.find((l) => l.id === g.refId)
  return undefined
}

/** 항목에 연결한 목표는 그 항목의 명의를 따른다. */
export const goalScope = (p: Portfolio, g: Goal): Scope => linkedItem(p, g)?.ownerId ?? g.scope

export const visibleGoals = (p: Portfolio, scope: Scope): Goal[] =>
  scope === 'all' ? p.goals : p.goals.filter((g) => goalScope(p, g) === scope)

/** 현재 금액을 이루는 자산·대출의 id. 순자산과 직접 입력 목표는 비어 있다. */
export function goalItemIds(p: Portfolio, g: Goal): string[] {
  if (g.type === 'category') return inScope(p.assets, g.scope).filter((a) => a.category === g.category).map((a) => a.id)
  const item = linkedItem(p, g)
  return item ? [item.id] : []
}

/** 시세를 알 수 없어 현재 금액에서 빠진 종목 수 */
export function goalUnpriced(p: Portfolio, g: Goal): number {
  if (g.type === 'net') return summarize(p, g.scope).unpriced.length
  const ids = goalItemIds(p, g)
  return p.assets.filter((a) => ids.includes(a.id) && valueOf(a, p) === null).length
}

/** 현재 금액(원). 연결한 항목이 없으면 null. 평가할 수 없는 금액은 0. */
function currentAmount(p: Portfolio, g: Goal): number | null {
  switch (g.type) {
    case 'net':
      return finiteOrNull(summarize(p, g.scope).net) ?? 0
    case 'category':
      return finiteOrNull(
        inScope(p.assets, g.scope)
          .filter((a) => a.category === g.category)
          .reduce((total, a) => total + (valueOf(a, p) ?? 0), 0),
      ) ?? 0
    case 'asset': {
      const asset = p.assets.find((a) => a.id === g.refId)
      return asset ? (valueOf(asset, p) ?? 0) : null
    }
    case 'loan': {
      const loan = p.loans.find((l) => l.id === g.refId)
      return loan ? (finiteOrNull(g.target - loan.balance) ?? 0) : null
    }
    case 'manual':
      return finiteOrNull(g.current ?? 0) ?? 0
  }
}

function monthsUntil(targetMonth: string | undefined, today: string): number | null {
  const target = monthNumber(targetMonth ?? '')
  const now = monthNumberOfDate(today)
  return target === null || now === null ? null : target - now
}

export function goalProgress(p: Portfolio, g: Goal, today: string): GoalProgress {
  const found = currentAmount(p, g)
  const current = found ?? 0
  const target = positive(g.target) ? g.target : 0
  const rate = found !== null && target > 0 ? Math.min(1, Math.max(0, current / target)) : 0
  const left = finiteOrNull(Math.max(0, target - current)) ?? 0
  const diff = monthsUntil(g.targetMonth, today)
  const monthsLeft = diff === null ? null : Math.max(0, diff)

  let status: GoalProgress['status'] = 'active'
  if (found === null) status = 'missingRef'
  else if (rate >= 1) status = 'done'
  else if (diff !== null && diff < 0) status = 'overdue'

  const perMonth = found === null || monthsLeft === null ? null : left / Math.max(1, monthsLeft)
  return { status, current, rate, left, monthsLeft, perMonth }
}
