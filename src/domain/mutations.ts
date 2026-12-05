import { sameEmail } from './email'
import { goalScope } from './goals'
import type { TradeLink } from './trade'
import type { Asset, Goal, Loan, Owner, Portfolio, Schedule } from './types'

/**
 * 있던 항목을 고치거나 지우는 저장. 그 id가 없으면(다른 사람이 지웠으면) 아무것도 바꾸지 않고 RuleError라서,
 * 지운 항목을 되살리거나 지우지 않은 삭제의 실행 취소를 만들지 않는다. 새 항목과 삭제 실행 취소에는 붙이지 않는다.
 */
type Edit = { existing?: true }

/** 입력 창의 저장에 펼쳐 넣는 표시. 수정 창이면 있던 항목을 고치는 저장이다. */
export const editMark = (editing: boolean): Edit => (editing ? { existing: true } : {})

export type Mutation =
  | ({ type: 'saveAsset'; asset: Asset } & Edit)
  | ({ type: 'saveLoan'; loan: Loan } & Edit)
  /** 매매 아파트의 평가액만 바꾼다. trade는 amount를 계산한 단지다. */
  | { type: 'revalue'; id: string; trade: TradeLink; amount: number }
  /** at은 새로 넣을 자리. 삭제한 목표를 제자리에 되살릴 때 쓴다. */
  | ({ type: 'saveGoal'; goal: Goal; at?: number } & Edit)
  | ({ type: 'saveOwner'; owner: Owner } & Edit)
  | ({ type: 'saveSchedule'; schedule: Schedule } & Edit)
  /** email 계정을 이 명의에 연결하고 이름을 정한다. 없는 id면 새 명의를 더한다. */
  | { type: 'claimOwner'; ownerId: string; name: string; email: string }
  /** 명의의 계정 연결을 푼다. 이름과 자산은 남는다. */
  | { type: 'releaseOwner'; ownerId: string }
  | ({ type: 'delete'; target: 'asset' | 'loan' | 'goal' | 'owner' | 'schedule'; id: string } & Edit)
  | { type: 'check'; key: string; value: boolean }
  | { type: 'settings'; monthlyExpense: number }

/** 변경 규칙 위반. message는 화면에 그대로 보여준다. */
export class RuleError extends Error {
  override name = 'RuleError'
}

const RESERVED_OWNER_NAME = '전체'

/** 여럿의 것인 명의. 한 계정에 연결하지 않는다. */
export const JOINT_OWNER_ID = 'owner-joint'

/** 있는 항목은 제자리에서 바꾸고, 새 항목은 at(없으면 끝)에 넣는다. */
function upsert<T extends { id: string }>(items: T[], item: T, at = items.length): T[] {
  return items.some((x) => x.id === item.id)
    ? items.map((x) => (x.id === item.id ? item : x))
    : [...items.slice(0, at), item, ...items.slice(at)]
}

const without = <T extends { id: string }>(items: T[], id: string) => items.filter((x) => x.id !== id)

/** 항목에 연결한 목표의 범위를 그 항목의 명의에 맞춘다. */
function followOwner(p: Portfolio, goal: Goal): Goal {
  const scope = goalScope(p, goal)
  return scope === goal.scope ? goal : { ...goal, scope }
}

const syncGoals = (p: Portfolio): Portfolio => ({ ...p, goals: p.goals.map((g) => followOwner(p, g)) })

/** 앞뒤 공백을 지운 명의 이름. 쓸 수 없으면 RuleError. */
function ownerName(p: Portfolio, id: string, value: string): string {
  const name = value.trim()
  if (!name) throw new RuleError('명의 이름을 입력해 주세요.')
  if (name === RESERVED_OWNER_NAME) throw new RuleError(`"${RESERVED_OWNER_NAME}"는 명의 이름으로 쓸 수 없어요.`)
  if (p.owners.some((o) => o.id !== id && o.name.trim() === name)) throw new RuleError('이미 있는 명의 이름이에요.')
  return name
}

const unlinked = ({ email: _email, ...owner }: Owner): Owner => owner

/**
 * 계정 연결은 claimOwner와 releaseOwner만 바꾼다. 있는 명의의 연결은 그대로 두고,
 * 되살리는 명의의 연결은 그 계정이 그사이 다른 명의를 고르지 않았을 때만 되살린다.
 */
function saveOwner(p: Portfolio, owner: Owner): Portfolio {
  const name = ownerName(p, owner.id, owner.name)
  const before = p.owners.find((o) => o.id === owner.id)
  const email = before ? before.email : p.owners.some((o) => sameEmail(o.email, owner.email)) ? undefined : owner.email
  return { ...p, owners: upsert(p.owners, { ...unlinked(owner), name, ...(email ? { email } : {}) }) }
}

/** 한 계정은 한 명의에만 연결한다. 두 번 해도 같다. */
function claimOwner(p: Portfolio, ownerId: string, value: string, email: string): Portfolio {
  if (ownerId === JOINT_OWNER_ID) throw new RuleError('공동 명의는 고를 수 없어요.')
  const account = email.trim()
  if (!account) throw new RuleError('로그인한 계정을 확인하지 못했어요.')
  const before = p.owners.find((o) => o.id === ownerId)
  if (before?.email && !sameEmail(before.email, account)) throw new RuleError('이미 다른 사람이 고른 명의예요.')
  const name = ownerName(p, ownerId, value)
  const others = p.owners.map((o) => (o.id !== ownerId && sameEmail(o.email, account) ? unlinked(o) : o))
  return { ...p, owners: upsert(others, { id: ownerId, name, email: account }) }
}

const releaseOwner = (p: Portfolio, id: string): Portfolio => ({
  ...p,
  owners: p.owners.map((o) => (o.id === id ? unlinked(o) : o)),
})

function deleteOwner(p: Portfolio, id: string): Portfolio {
  if (!p.owners.some((o) => o.id === id)) return p
  const used =
    [...p.assets, ...p.loans, ...p.schedules].some((x) => x.ownerId === id) || p.goals.some((g) => g.scope === id)
  if (used) throw new RuleError('사용 중인 명의는 삭제할 수 없어요.')
  if (p.owners.length === 1) throw new RuleError('마지막 명의는 삭제할 수 없어요.')
  return { ...p, owners: without(p.owners, id) }
}

/** 체크 키는 `${일정 id}:${순번}` */
function withoutChecks(checks: Record<string, boolean>, scheduleId: string): Record<string, boolean> {
  return Object.fromEntries(Object.entries(checks).filter(([key]) => !key.startsWith(`${scheduleId}:`)))
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** 확인할 것이 바뀌면 순번이 어긋나므로 그 일정의 체크를 지운다. */
function saveSchedule(p: Portfolio, schedule: Schedule): Portfolio {
  const before = p.schedules.find((s) => s.id === schedule.id)
  const changed = before !== undefined && !sameList(before.todo, schedule.todo)
  return {
    ...p,
    schedules: upsert(p.schedules, schedule),
    checks: changed ? withoutChecks(p.checks, schedule.id) : p.checks,
  }
}

const omit = <T,>(record: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))

/** 종목이 바뀌면 앞 종목의 시세와 종목명은 버린다. */
function saveAsset(p: Portfolio, asset: Asset): Portfolio {
  const before = p.assets.find((a) => a.id === asset.id)
  const replaced =
    before?.category === 'stock' &&
    asset.category === 'stock' &&
    (before.ticker !== asset.ticker || before.market !== asset.market)
  return {
    ...p,
    assets: upsert(p.assets, asset),
    ...(replaced ? { quotes: omit(p.quotes, asset.id), quoteNames: omit(p.quoteNames, asset.id) } : {}),
  }
}

const CHANGED_ELSEWHERE = '다른 곳에서 바뀐 항목이에요. 확인한 뒤 다시 눌러 주세요.'

/** 화면이 오래됐어도 지금의 항목에서 평가액만 바꾼다. 그사이 거래 형태나 단지가 바뀌었으면 바꾸지 않는다. */
function revalue(p: Portfolio, m: Extract<Mutation, { type: 'revalue' }>): Portfolio {
  const asset = p.assets.find((a) => a.id === m.id)
  const same =
    asset?.category === 'realestate' &&
    !asset.home?.presale &&
    asset.kind === '아파트' &&
    (['sgg', 'dong', 'apt', 'area'] as const).every((key) => asset.trade?.[key] === m.trade[key])
  if (!same || !Number.isFinite(m.amount) || m.amount <= 0) throw new RuleError(CHANGED_ELSEWHERE)
  return saveAsset(p, { ...asset, amount: m.amount })
}

/** 삭제한 자산·대출을 가리키는 목표·일정·대출의 연결은 그대로 둔다. */
function remove(p: Portfolio, target: Extract<Mutation, { type: 'delete' }>['target'], id: string): Portfolio {
  switch (target) {
    case 'asset':
      return { ...p, assets: without(p.assets, id) }
    case 'loan':
      return { ...p, loans: without(p.loans, id) }
    case 'goal':
      return { ...p, goals: without(p.goals, id) }
    case 'owner':
      return deleteOwner(p, id)
    case 'schedule':
      return { ...p, schedules: without(p.schedules, id), checks: withoutChecks(p.checks, id) }
  }
}

/** 고치거나 지우려는 항목이 아직 있는가 */
function stillThere(p: Portfolio, m: Mutation): boolean {
  const has = (items: { id: string }[], id: string) => items.some((x) => x.id === id)
  switch (m.type) {
    case 'saveAsset':
      return !m.existing || has(p.assets, m.asset.id)
    case 'saveLoan':
      return !m.existing || has(p.loans, m.loan.id)
    case 'saveGoal':
      return !m.existing || has(p.goals, m.goal.id)
    case 'saveOwner':
      return !m.existing || has(p.owners, m.owner.id)
    case 'saveSchedule':
      return !m.existing || has(p.schedules, m.schedule.id)
    case 'delete': {
      const lists = { asset: p.assets, loan: p.loans, goal: p.goals, owner: p.owners, schedule: p.schedules }
      return !m.existing || has(lists[m.target], m.id)
    }
    default:
      return true
  }
}

/** 입력을 바꾸지 않고 새 Portfolio를 돌려준다. 규칙에 어긋나면 RuleError. */
export function applyMutation(p: Portfolio, m: Mutation): Portfolio {
  if (!stillThere(p, m)) throw new RuleError('다른 곳에서 삭제한 항목이에요. 창을 닫고 확인해 주세요.')
  switch (m.type) {
    case 'saveAsset':
      return syncGoals(saveAsset(p, m.asset))
    case 'saveLoan':
      return syncGoals({ ...p, loans: upsert(p.loans, m.loan) })
    case 'revalue':
      return revalue(p, m)
    case 'saveGoal':
      return { ...p, goals: upsert(p.goals, followOwner(p, m.goal), m.at) }
    case 'saveOwner':
      return saveOwner(p, m.owner)
    case 'saveSchedule':
      return saveSchedule(p, m.schedule)
    case 'claimOwner':
      return claimOwner(p, m.ownerId, m.name, m.email)
    case 'releaseOwner':
      return releaseOwner(p, m.ownerId)
    case 'delete':
      return remove(p, m.target, m.id)
    case 'check':
      return { ...p, checks: { ...p.checks, [m.key]: m.value } }
    case 'settings':
      if (!Number.isFinite(m.monthlyExpense) || m.monthlyExpense < 0) {
        throw new RuleError('월 생활비는 0 이상의 숫자로 입력해 주세요.')
      }
      return { ...p, settings: { ...p.settings, monthlyExpense: m.monthlyExpense } }
  }
}
