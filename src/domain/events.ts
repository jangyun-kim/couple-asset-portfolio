import type { Asset, Portfolio, Scope } from './types'

export type EventKind = 'deposit' | 'installment' | 'lease' | 'movein' | 'loan' | 'custom'

export interface PlanEvent {
  /** 자동 일정은 `date:refIds[0]`, 직접 추가 일정은 Schedule.id */
  id: string
  /** YYYY-MM-DD */
  date: string
  /** 지난 일정은 음수 */
  daysLeft: number
  kind: EventKind
  title: string
  ownerId: string
  /** 자산·대출 id */
  refIds: string[]
  todo: string[]
  /** 목록에서 뺀 문구가 있을 때, 각 문구의 원래 순번 */
  todoSlots?: number[]
}

/** 확인할 것 i번째의 체크 키. 문구를 빼도 남은 문구의 키는 그대로다. */
export const checkKey = (event: Pick<PlanEvent, 'id' | 'todoSlots'>, i: number): string =>
  `${event.id}:${event.todoSlots?.[i] ?? i}`

const LOAN_RENEWAL = '대출 연장 조건 확인하기'

const DEFAULT_TODO: Record<Exclude<EventKind, 'custom'>, string[]> = {
  deposit: ['재예치할지, 다른 곳에 쓸지 정하기', '새 예금 금리 비교하기'],
  installment: ['적립금 사용처 정하기'],
  lease: ['계약 갱신 의사 확인하기', LOAN_RENEWAL, '이사 여부 정하기'],
  loan: ['상환할지 연장할지 정하기', '연장 시 금리 확인하기'],
  movein: ['잔금 마련 확인하기', '잔금대출 신청 확인하기', '이사 일정 정하기'],
}

const DAY_MS = 86_400_000

/** YYYY-MM-DD를 UTC 기준 일 번호로 바꾼다. 달력에 없는 날짜는 null. */
function dayNumber(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const time = Date.parse(`${date}T00:00:00Z`)
  if (Number.isNaN(time) || !new Date(time).toISOString().startsWith(date)) return null
  return time / DAY_MS
}

/** YYYY-MM을 이어지는 달 번호로 바꾼다. 형식이 틀리면 null. */
export function monthNumber(month: string): number | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
  return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : null
}

/** YYYY-MM-DD가 속한 달 번호. 달력에 없는 날짜는 null. */
export function monthNumberOfDate(date: string): number | null {
  return dayNumber(date) === null ? null : monthNumber(date.slice(0, 7))
}

function assetKind(a: Asset): 'deposit' | 'installment' | 'lease' | 'movein' {
  if (a.category === 'jeonse') return 'lease'
  if (a.category === 'realestate' && a.home?.presale) return 'movein'
  return a.category === 'savings' && a.kind === '적금' ? 'installment' : 'deposit'
}

type Draft = Omit<PlanEvent, 'daysLeft'> & { ownerIds: string[] }

function automatic(date: string, kind: Exclude<EventKind, 'custom'>, title: string, ownerId: string, refId: string): Draft {
  return { id: `${date}:${refId}`, date, kind, title, ownerId, ownerIds: [ownerId], refIds: [refId], todo: [...DEFAULT_TODO[kind]] }
}

/** 만기일에서 만든 일정. 같은 날짜의 전세와 연결 대출은 하나로 합친다. */
function fromMaturities(p: Portfolio): Draft[] {
  const drafts: Draft[] = []
  const leases = new Map<string, Draft>()
  for (const a of p.assets) {
    if (!a.maturity) continue
    const kind = assetKind(a)
    const title = kind === 'lease' ? `${a.name} 계약 만료` : kind === 'movein' ? `${a.name} 입주 예정` : `${a.name} 만기`
    const draft = automatic(a.maturity, kind, title, a.ownerId, a.id)
    if (kind === 'lease') leases.set(a.id, draft)
    drafts.push(draft)
  }
  for (const l of p.loans) {
    if (!l.maturity) continue
    const lease = l.assetId === undefined ? undefined : leases.get(l.assetId)
    if (lease && lease.date === l.maturity) {
      lease.title = '전세 계약·대출 만기'
      lease.refIds.push(l.id)
      lease.ownerIds.push(l.ownerId)
    } else {
      drafts.push(automatic(l.maturity, 'loan', `${l.name} 만기`, l.ownerId, l.id))
    }
  }
  for (const lease of leases.values()) {
    if (lease.refIds.length === 1) dropTodo(lease, LOAN_RENEWAL)
  }
  return drafts
}

function dropTodo(draft: Draft, text: string): void {
  const slots = draft.todo.flatMap((t, i) => (t === text ? [] : [i]))
  draft.todo = slots.map((i) => draft.todo[i]!)
  draft.todoSlots = slots
}

function fromSchedules(p: Portfolio): Draft[] {
  const known = new Set([...p.assets, ...p.loans].map((x) => x.id))
  return p.schedules.map((s) => ({
    id: s.id,
    date: s.date,
    kind: 'custom',
    title: s.title,
    ownerId: s.ownerId,
    ownerIds: [s.ownerId],
    refIds: s.refIds.filter((id) => known.has(id)),
    todo: [...s.todo],
  }))
}

/** today부터 date까지의 날 수. 지났으면 음수, 날짜가 아니면 null. */
export function daysUntil(date: string, today: string): number | null {
  const from = dayNumber(today)
  const to = dayNumber(date)
  return from === null || to === null ? null : to - from
}

/** 날짜 오름차순이라 지난 일정이 앞에 온다. 날짜가 올바르지 않은 항목은 뺀다. */
export function events(p: Portfolio, scope: Scope, today: string): PlanEvent[] {
  const base = dayNumber(today)
  if (base === null) return []
  return [...fromMaturities(p), ...fromSchedules(p)]
    .filter((d) => scope === 'all' || d.ownerIds.includes(scope))
    .flatMap(({ ownerIds: _, ...event }) => {
      const day = dayNumber(event.date)
      return day === null ? [] : [{ ...event, daysLeft: day - base }]
    })
    .sort((a, b) => a.date.localeCompare(b.date))
}

export function dLabel(daysLeft: number): string {
  if (daysLeft > 0) return `D-${daysLeft}`
  return daysLeft === 0 ? 'D-DAY' : `${-daysLeft}일 지남`
}
