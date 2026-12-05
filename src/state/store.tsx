import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { login } from '../data/google/auth'
import { AuthRequiredError, BusyError, LoginError, SheetAccessError, type Repository } from '../data/repository'
import { sameEmail } from '../domain/email'
import { formatWon, localToday } from '../domain/format'
import type { MetricId } from '../domain/metrics'
import { RuleError, type Mutation } from '../domain/mutations'
import type { Category, Owner, Portfolio, Scope } from '../domain/types'
import { displayName } from '../domain/valuation'
import { ConnectionNotice, LoginPrompt, type Problem } from '../screens/ConnectionNotice'
import { ProgressBar } from '../ui/ProgressBar'
import type { TabId } from '../ui/TabBar'
import { useToast } from '../ui/Toast'
import type { Account, Role } from './account'
import { myOwner } from './me'

export type Route =
  | { name: 'home' | 'check' | 'plan' }
  | { name: 'category'; category: Category | 'loan' }
  | { name: 'metric'; id: MetricId }
  | { name: 'event'; id: string }
  | { name: 'goal'; id: string }

export type DeleteTarget = Extract<Mutation, { type: 'delete' }>['target']

export type Motion = 'push' | 'pop' | 'soft'

export type TrendRange = 3 | 6 | 12

export interface Store {
  data: Portfolio
  /** 오프라인이거나 불러오지 못해 보관본만 보여주는 동안에는 viewer */
  role: Role
  /** 이 시트의 소유자라고 확인됐다. 가족 초대는 소유자만 한다. */
  isOwner: boolean
  /** 로그인한 계정의 이메일. 새로 불러오며 확인하지 못했으면 null이고, 이름 기능은 보이지 않는다. */
  email: string | null
  /** 그 계정이 연결된 명의 */
  myOwner: Owner | undefined
  /** 실제 시트에 연결했을 때만 있다. */
  account: Account | undefined
  /** 체험 중일 때만 있다. 첫 화면으로 돌아간다. */
  exit: (() => void) | undefined
  /** 마지막 불러오기가 실패한 이유 */
  problem: Problem | null
  online: boolean
  /** 아직 새로 불러오지 못해 기기에 보관한 데이터를 보여주고 있다. */
  stale: boolean
  /** YYYY-MM-DD */
  today: string
  scope: Scope
  setScope(scope: Scope): void
  hidden: boolean
  toggleHidden(): void
  /** 홈 도넛에서 주거 자산 빼고 보기 */
  excludeHousing: boolean
  setExcludeHousing(value: boolean): void
  trendRange: TrendRange
  setTrendRange(value: TrendRange): void
  money(v: number): string
  status: 'idle' | 'loading' | 'saving'
  /** 저장이 새로 쓴 시세 식의 계산을 기다리며 곧 조용히 다시 읽는다. */
  quotesLoading: boolean
  needsAuth: boolean
  /** 로그인이 없으면 부른 탭 안에서 로그인 창을 연다. 실패하면 reject한다. 알림은 부른 쪽에서 한다. */
  refresh(): Promise<void>
  /** 앞선 저장이 끝난 뒤 실행한다. 실패하면 reject한다. 알림은 부른 쪽에서 한다. */
  mutate(m: Mutation): Promise<void>
  /** 저장 전에 종목의 현재가와 이름을 확인한다. 보기 전용이거나 조회할 수 없는 저장소면 없다. */
  lookupQuote: Repository['lookupQuote']
  /** 삭제하고 실행 취소 토스트를 띄운다. 실패도 토스트로 알리며 reject하지 않는다. */
  remove(target: DeleteTarget, id: string): Promise<void>
  nav: Route
  /** nav가 속한 하단 탭 */
  tab: TabId
  /** 뒤로 가면 보일 화면. 탭 첫 화면이면 undefined */
  previous: Route | undefined
  motion: Motion
  /** 탭 화면은 그 탭의 처음으로 가고, 세부 화면은 위에 쌓는다. */
  go(r: Route): void
  back(): void
}

const StoreContext = createContext<Store | null>(null)

export function useStore(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('StoreProvider가 필요합니다')
  return store
}

/** 로그인한 계정의 이메일을 확인하지 못해 명의를 연결하지 않았다. */
export const EMAIL_UNKNOWN = '로그인한 계정을 확인하지 못했어요. 잠시 후 다시 눌러 주세요.'

/** 이름을 고른 뒤 다른 계정으로 로그인해 명의를 연결하지 않았다. */
export const ACCOUNT_CHANGED = '로그인한 계정이 바뀌었어요. 명의를 다시 골라 주세요.'

/** 오류를 화면에 보여줄 문장으로 바꾼다. */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof AuthRequiredError) return '다시 로그인해 주세요'
  return error instanceof RuleError ? error.message : fallback
}

const isTab = (r: Route): r is { name: TabId } => r.name === 'home' || r.name === 'check' || r.name === 'plan'

export const routeKey = (r: Route): string =>
  r.name === 'category' ? `category:${r.category}` : 'id' in r ? `${r.name}:${r.id}` : r.name

/** 삭제 전의 항목을 되살리는 변경 목록. 항목이 없으면 null. */
function restoration(p: Portfolio, target: DeleteTarget, id: string): { name: string; steps: Mutation[] } | null {
  const find = <T extends { id: string }>(items: T[]) => items.find((x) => x.id === id)
  switch (target) {
    case 'asset': {
      const asset = find(p.assets)
      return asset ? { name: displayName(asset, p), steps: [{ type: 'saveAsset', asset }] } : null
    }
    case 'loan': {
      const loan = find(p.loans)
      return loan ? { name: loan.name, steps: [{ type: 'saveLoan', loan }] } : null
    }
    case 'goal': {
      const goal = find(p.goals)
      // 목표는 만든 순서로 보여주므로 있던 자리에 되살린다.
      return goal ? { name: goal.name, steps: [{ type: 'saveGoal', goal, at: p.goals.indexOf(goal) }] } : null
    }
    case 'owner': {
      const owner = find(p.owners)
      return owner ? { name: owner.name, steps: [{ type: 'saveOwner', owner }] } : null
    }
    case 'schedule': {
      const schedule = find(p.schedules)
      if (!schedule) return null
      // 일정을 지우면 체크도 지워지므로 함께 되살린다.
      const checks = Object.entries(p.checks)
        .filter(([key]) => key.startsWith(`${id}:`))
        .map(([key, value]): Mutation => ({ type: 'check', key, value }))
      return { name: schedule.title, steps: [{ type: 'saveSchedule', schedule }, ...checks] }
    }
  }
}

/**
 * 새 시세 식을 쓴 저장(또는 환율이 없는 불러오기) 뒤 조용히 다시 읽는 때(ms).
 * 두 번째는 첫 번째에도 시세가 다 채워지지 않았을 때만 읽는다.
 */
export const SETTLE_DELAYS = [2000, 5000] as const

const problemOf = (error: unknown): Problem => ({
  kind: error instanceof SheetAccessError ? 'access' : 'offline',
  message: errorMessage(error, '불러오지 못했습니다'),
})

const subscribeOnline = (changed: () => void) => {
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)
  return () => {
    window.removeEventListener('online', changed)
    window.removeEventListener('offline', changed)
  }
}

export type StoreProviderProps = {
  repository: Repository
  /** 실제 시트일 때. 화면이 살아 있는 동안 같은 객체여야 한다. */
  account?: Account
  /** 체험 끝내기 */
  exit?: () => void
  /** YYYY-MM-DD. 없으면 기기의 오늘 날짜 */
  today?: string
  children: ReactNode
}

export function StoreProvider({ repository, account, exit, today, children }: StoreProviderProps) {
  const toast = useToast()
  const tokens = account?.tokens
  const [data, setData] = useState<Portfolio | null>(account?.cached ?? null)
  const latest = useRef<Portfolio | null>(data)
  const [role, setRole] = useState<Role>(account?.cached ? account.role : 'viewer')
  const [isOwner, setOwner] = useState(false)
  const [email, setEmail] = useState<string | null>(null)
  const [fresh, setFresh] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  /** 저장 중에 로그인이 만료돼 다시 로그인하기를 기다린다. */
  const [relogin, setRelogin] = useState<{ resume(): void; cancel(): void } | null>(null)
  const requesting = useRef<Promise<unknown> | null>(null)
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine)
  const [selected, setScope] = useState<Scope>('all')
  const [hidden, setHidden] = useState(false)
  const [excludeHousing, setExcludeHousing] = useState(false)
  const [trendRange, setTrendRange] = useState<TrendRange>(6)
  const [pending, setPending] = useState({ loading: 0, saving: 0 })
  const [needsAuth, setNeedsAuth] = useState(false)
  const [failed, setFailed] = useState(false)
  const [history, setHistory] = useState<{ stack: Route[]; motion: Motion }>({
    stack: [{ name: 'home' }],
    motion: 'soft',
  })
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  /** 끝나지 않은 저장과 불러오기의 수 */
  const busy = useRef(0)
  const [quotesLoading, setQuotesLoading] = useState(false)
  const settling = useRef<{ generation: number; timers: ReturnType<typeof setTimeout>[] }>({ generation: 0, timers: [] })
  const alive = useRef(true)
  /** 마지막 불러오기나 저장으로 확인한 권한 */
  const confirmedRole = useRef<Role>('viewer')
  /** 확인한 이메일과 그때의 로그인(토큰). 같은 로그인 동안에는 다시 확인하지 못해도 유지한다. */
  const known = useRef<{ email: string | null; token: string | null }>({ email: null, token: null })
  /** 마지막으로 이메일을 확인해 본 로그인. 로그인이 바뀌면 다시 확인한다. */
  const checked = useRef<string | null | undefined>(undefined)

  /** 그 로그인에서 읽은 이메일을 반영한다. 읽지 못했고 로그인이 바뀌었으면 이전 사람의 이메일을 지운다. */
  const learnEmail = useCallback((address: string | null, token: string | null) => {
    checked.current = token
    if (address !== null) known.current = { email: address, token }
    else if (token !== known.current.token) known.current = { email: null, token: null }
    setEmail(known.current.email)
  }, [])

  /**
   * 로그인이 바뀌었으면(다시 로그인, 다른 계정) 이메일을 다시 읽는다. again이면 아직 모르는 이메일도 다시 읽어 본다.
   * 확인한 이메일을 돌려준다. 실제 시트가 아니면 하지 않는다.
   */
  const confirmEmail = useCallback(
    async (again = false): Promise<string | null> => {
      const token = tokens?.peek() ?? null
      if (!repository.me || token === null) return known.current.email
      if (token === checked.current && !(again && known.current.email === null)) return known.current.email
      learnEmail(await repository.me(), token)
      return known.current.email
    },
    [tokens, repository, learnEmail],
  )

  const commit = useCallback((next: Portfolio) => {
    latest.current = next
    setData(next)
  }, [])

  const stopSettling = useCallback(() => {
    settling.current.timers.forEach(clearTimeout)
    settling.current.timers = []
    setQuotesLoading(false)
  }, [])

  // 화면이 사라지면(로그아웃, 시트 바꾸기) 기다리던 다시 읽기를 하지 않는다.
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      settling.current.timers.forEach(clearTimeout)
      settling.current.timers = []
    }
  }, [])

  /**
   * 편집자이면 저장과 같은 차례 줄에서 이번 달 순자산을 조용히 기록한다. 로그인 창은 열지 않고,
   * 진행 표시나 알림 없이 실패를 넘긴다. 화면이 사라졌으면(로그아웃, 시트 바꾸기) 하지 않는다.
   */
  const recordLater = useCallback(() => {
    const allowed = () => alive.current && confirmedRole.current === 'editor' && (!tokens || !!tokens.peek())
    if (!repository.record || !allowed()) return
    queue.current = queue.current.then(async () => {
      if (!allowed()) return
      try {
        const next = await repository.record!()
        if (next && alive.current) commit(next)
      } catch {
        // 다음 불러오기나 저장 뒤에 다시 기록한다.
      }
    })
  }, [repository, tokens, commit])

  /**
   * 저장소가 새 시세 식의 계산을 기다리면 잠시 뒤 조용히 다시 읽는다. 저장과 같은 차례 줄에서 읽으므로
   * 그 뒤의 저장을 덮지 않는다. 실패해도 알리지 않고, 로그인이 만료됐으면 읽지 않는다(로그인 창은 탭에서만 연다).
   */
  const settleLater = useCallback(() => {
    if (!repository.settle || !repository.quotesPending?.()) return
    settling.current.timers.forEach(clearTimeout)
    const generation = settling.current.generation + 1
    const current = () => alive.current && settling.current.generation === generation
    setQuotesLoading(true)
    settling.current = {
      generation,
      timers: SETTLE_DELAYS.map((delay, i) =>
        setTimeout(() => {
          if (!current()) return
          if (tokens && !tokens.peek()) return stopSettling()
          const task = queue.current.then(async () => {
            if (!current()) return
            try {
              const next = await repository.settle!()
              if (next && alive.current) {
                commit(next)
                recordLater()
              }
            } catch {
              // 다음 불러오기나 새로고침이 다시 읽는다.
            }
            if (current() && (i === SETTLE_DELAYS.length - 1 || !repository.quotesPending?.())) stopSettling()
          })
          queue.current = task
        }, delay),
      ),
    }
  }, [repository, tokens, commit, stopSettling, recordLater])

  /**
   * 토큰이 없으면 로그인 창을 연다. 팝업이 막히지 않게 탭에서 부른 함수가 기다리기 전에 부른다.
   * 한 번의 탭에서 여러 번 불러도(실행 취소) 창은 하나다.
   */
  const signIn = useCallback((): Promise<unknown> => {
    if (!tokens || tokens.peek()) return Promise.resolve()
    if (!requesting.current) {
      const requested = login(tokens)
      requested.catch(() => {}) // 실패는 차례가 온 작업이 알린다.
      requesting.current = requested
      queueMicrotask(() => (requesting.current = null))
    }
    return requesting.current
  }, [tokens])

  /** 저장과 불러오기를 부른 순서대로 하나씩 실행한다. 앞의 실패는 뒤를 막지 않는다. */
  const enqueue = useCallback(<T,>(kind: 'loading' | 'saving', task: () => Promise<T>): Promise<T> => {
    const count = (step: number) => {
      busy.current += step
      setPending((p) => ({ ...p, [kind]: p[kind] + step }))
    }
    count(1)
    const result = queue.current.then(async () => {
      try {
        const value = await task()
        setNeedsAuth(false)
        return value
      } catch (error) {
        if (error instanceof AuthRequiredError || (error instanceof LoginError && !tokens?.peek())) setNeedsAuth(true)
        throw error
      } finally {
        count(-1)
      }
    })
    queue.current = result.catch(() => {})
    return result
  }, [tokens])

  /** 로그인 창을 열지 않고 불러온다. 탭이 아닌 곳에서도 부를 수 있다. quiet이면 실패를 화면에 알리지 않는다. */
  const reload = useCallback(
    (signedIn?: Promise<unknown>, quiet = false) =>
      enqueue('loading', async () => {
        await signedIn
        const token = tokens?.peek() ?? null
        try {
          const [nextRole, owned, address, next] = await Promise.all([
            repository.role(),
            repository.isOwner?.() ?? false,
            repository.me?.() ?? null,
            repository.load(),
          ])
          setRole(nextRole)
          confirmedRole.current = nextRole
          setOwner(owned)
          learnEmail(address, token)
          account?.rememberRole(nextRole)
          commit(next)
          setFresh(true)
          setProblem(null)
          settleLater()
          recordLater()
        } catch (error) {
          // 다른 로그인으로 바뀌었는데 확인하지 못했으면 이전 사람의 이메일을 보여주지 않는다.
          if (token !== null && token !== known.current.token) learnEmail(null, token)
          if (!quiet && !(error instanceof AuthRequiredError)) setProblem(problemOf(error))
          throw error
        }
      }),
    [repository, account, tokens, enqueue, commit, settleLater, recordLater, learnEmail],
  )

  const refresh = useCallback(() => reload(signIn()), [reload, signIn])

  /** 저장한다. 로그인이 만료됐으면 다시 로그인을 받아 같은 변경을 다시 저장한다. 모든 변경은 두 번 해도 같다. */
  const save = useCallback(
    async (m: Mutation) => {
      for (;;) {
        try {
          // 로그인이 바뀌었으면(저장 탭의 로그인, 다시 로그인) 보여줄 이메일을 다시 확인한다.
          const address = await confirmEmail(m.type === 'claimOwner')
          // 명의에는 지금 로그인한 계정의 이메일만 연결한다. 바뀌었거나 확인하지 못했으면 쓰지 않는다.
          if (tokens && m.type === 'claimOwner') {
            if (address === null) throw new RuleError(EMAIL_UNKNOWN)
            if (!sameEmail(address, m.email)) throw new RuleError(ACCOUNT_CHANGED)
          }
          commit(await repository.apply(m))
          setFresh(true)
          setProblem(null)
          settleLater()
          confirmedRole.current = 'editor'
          recordLater()
          return
        } catch (error) {
          if (error instanceof SheetAccessError) setProblem(problemOf(error))
          if (!(error instanceof AuthRequiredError) || !tokens) {
            // 다른 사람이 지운 항목이나 먼저 고른 명의가 화면에도 보이게 이 저장 뒤에 조용히 다시 읽는다. 여기서 기다리면 차례 줄이 멈춘다.
            const outdated = ('existing' in m && m.existing) || m.type === 'claimOwner'
            if (outdated && error instanceof RuleError && !(error instanceof BusyError)) {
              reload(undefined, true).catch(() => {})
            }
            throw error
          }
          setNeedsAuth(true)
          await new Promise<void>((resolve, reject) => {
            const close = (then: () => void) => () => {
              setRelogin(null)
              then()
            }
            setRelogin({ resume: close(resolve), cancel: close(() => reject(error)) })
          })
        }
      }
    },
    [repository, tokens, commit, settleLater, recordLater, reload, confirmEmail],
  )

  const mutate = useCallback(
    (m: Mutation) => {
      const signedIn = signIn()
      return enqueue('saving', async () => {
        await signedIn
        await save(m)
      })
    },
    [signIn, enqueue, save],
  )

  const lookupQuote = useMemo(() => repository.lookupQuote?.bind(repository), [repository])

  const remove = useCallback(
    async (target: DeleteTarget, id: string) => {
      try {
        // 앞선 저장이 반영된 내용을 되살릴 수 있게, 차례가 왔을 때 읽는다.
        const signedIn = signIn()
        const removed = await enqueue('saving', async () => {
          await signedIn
          const found = latest.current && restoration(latest.current, target, id)
          if (found) await save({ type: 'delete', target, id, existing: true })
          return found
        })
        if (!removed) return
        toast(`${removed.name} 삭제됨`, {
          label: '실행 취소',
          run: () => {
            Promise.all(removed.steps.map(mutate)).catch((error) => toast(errorMessage(error, '되돌리지 못했습니다')))
          },
        })
      } catch (error) {
        toast(errorMessage(error, '삭제하지 못했습니다'))
      }
    },
    [signIn, enqueue, save, mutate, toast],
  )

  const load = useCallback(() => {
    setFailed(false)
    reload().catch(() => setFailed(true))
  }, [reload])

  useEffect(load, [load])

  // 다시 연결되면 로그인이 남아 있을 때 새로 불러온다.
  useEffect(() => {
    const again = () => {
      if (tokens?.peek()) reload().catch(() => {})
    }
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [tokens, reload])

  // 화면으로 돌아오면 다른 사람의 변경이 보이게 조용히 다시 불러온다. 저장·불러오기 중이면 그것이 최신 데이터를 가져온다.
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState !== 'visible' || !tokens?.peek() || busy.current > 0) return
      reload(undefined, true).catch(() => {})
    }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [tokens, reload])

  const go = useCallback((r: Route) => {
    setHistory((h) => {
      const top = h.stack[h.stack.length - 1]!
      if (isTab(r)) {
        if (h.stack.length === 1 && top.name === r.name) return h
        return { stack: [r], motion: h.stack[0]!.name === r.name ? 'pop' : 'soft' }
      }
      return routeKey(top) === routeKey(r) ? h : { stack: [...h.stack, r], motion: 'push' }
    })
  }, [])

  const back = useCallback(() => {
    setHistory((h) => (h.stack.length > 1 ? { stack: h.stack.slice(0, -1), motion: 'pop' } : h))
  }, [])

  const link = { account, needsAuth, problem, online, stale: !!account && !fresh, refresh }

  if (!data) {
    return (
      <main className="screen">
        <ProgressBar active={!failed || pending.loading > 0} />
        {!failed ? (
          <p className="mu">불러오는 중</p>
        ) : account ? (
          <>
            <ConnectionNotice {...link} stale={false} />
            <button type="button" className="del" onClick={account.logout}>
              연결 해제
            </button>
          </>
        ) : (
          <div className="card">
            <p>{needsAuth ? '다시 로그인해 주세요' : (problem?.message ?? '불러오지 못했습니다')}</p>
            <button type="button" className="link" onClick={load}>
              다시 시도
            </button>
          </div>
        )}
      </main>
    )
  }

  // 고른 명의가 삭제되면 전체로 보여준다.
  const scope = data.owners.some((o) => o.id === selected) ? selected : 'all'
  const { stack, motion } = history

  const effectiveRole: Role = account && (problem || !online) ? 'viewer' : role

  const store: Store = {
    ...link,
    data,
    role: effectiveRole,
    isOwner,
    email,
    myOwner: myOwner(data, email),
    exit,
    today: today ?? localToday(),
    scope,
    setScope,
    hidden,
    toggleHidden: () => setHidden((h) => !h),
    excludeHousing,
    setExcludeHousing,
    trendRange,
    setTrendRange,
    money: (v) => formatWon(v, { hidden }),
    status: pending.saving > 0 ? 'saving' : pending.loading > 0 ? 'loading' : 'idle',
    quotesLoading,
    mutate,
    // 로그인이 없으면 조회가 모두 "시세 없음"이 되므로 확인을 보여주지 않는다.
    lookupQuote: effectiveRole === 'editor' && (!tokens || tokens.peek()) ? lookupQuote : undefined,
    remove,
    nav: stack[stack.length - 1]!,
    tab: stack[0]!.name as TabId,
    previous: stack[stack.length - 2],
    motion,
    go,
    back,
  }

  return (
    <StoreContext.Provider value={store}>
      {children}
      {relogin && <LoginPrompt signIn={signIn} onDone={relogin.resume} onCancel={relogin.cancel} />}
    </StoreContext.Provider>
  )
}
