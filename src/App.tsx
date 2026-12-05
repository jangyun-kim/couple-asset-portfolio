import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cache } from './data/cache'
import { DEMO } from './data/demoData'
import { createDemoRepository } from './data/demoRepository'
import { createTokenProvider, login, type TokenProvider } from './data/google/auth'
import { connection, type Connection } from './data/google/connection'
import { createPicker, type SheetPicker } from './data/google/picker'
import {
  createPortfolioSheet,
  findPortfolioSheets,
  invite,
  inviteLink,
  isPortfolioSheet,
  sheetIdFromUrl,
  type FoundSheet,
} from './data/google/setup'
import { createSheetsRepository } from './data/google/sheetsRepository'
import { clearTrades, createTradeSource } from './data/molit'
import type { Repository } from './data/repository'
import { RuleError } from './domain/mutations'
import { FormHost } from './forms/FormHost'
import { CategoryDetail } from './screens/CategoryDetail'
import { Check } from './screens/Check'
import { CheckDetail } from './screens/CheckDetail'
import { EventDetail } from './screens/EventDetail'
import { GoalDetail } from './screens/GoalDetail'
import { ConnectionNotice } from './screens/ConnectionNotice'
import { Home } from './screens/Home'
import { InstallGuide, isStandalone } from './screens/InstallGuide'
import { LockGate } from './screens/LockGate'
import { Plan } from './screens/Plan'
import { ChooseSheet, StartChoice, SwitchSheet, Welcome } from './screens/Welcome'
import type { Account } from './state/account'
import { useOpenForm } from './state/forms'
import { routeKey, StoreProvider, useStore, type Route } from './state/store'
import { TradeContext } from './state/trade'
import { ProgressBar } from './ui/ProgressBar'
import { ScrollIndicator } from './ui/ScrollIndicator'
import { TabBar } from './ui/TabBar'
import { ToastProvider } from './ui/Toast'
import { useBlankTap } from './ui/useBlankTap'
import { usePress } from './ui/usePress'

function content(nav: Route) {
  switch (nav.name) {
    case 'home':
      return <Home />
    case 'check':
      return <Check />
    case 'plan':
      return <Plan />
    case 'category':
      return <CategoryDetail category={nav.category} />
    case 'metric':
      return <CheckDetail id={nav.id} />
    case 'event':
      return <EventDetail id={nav.id} />
    case 'goal':
      return <GoalDetail id={nav.id} />
  }
}

/** 지금 화면. 화면마다 새 컨테이너를 써서 스크롤과 전환이 처음부터 시작한다. */
function Screen() {
  const store = useStore()
  const { nav, previous, motion, back, scope, hidden, excludeHousing, trendRange } = store
  const onBlank = useBlankTap(back)
  const main = useRef<HTMLElement>(null)
  const route = routeKey(nav)
  const view = `${scope}|${hidden}|${excludeHousing}|${trendRange}`
  const shown = useRef({ route, view })

  // 같은 화면에서 보기 조건만 바뀌면 부드럽게 갱신한다.
  useLayoutEffect(() => {
    const before = shown.current
    shown.current = { route, view }
    const el = main.current
    if (!el || before.route !== route || before.view === view) return
    el.classList.remove('push', 'pop', 'soft')
    void el.offsetWidth
    el.classList.add('soft')
  }, [route, view])

  return (
    <main key={route} ref={main} className={`screen ${motion}`} onClick={previous ? onBlank : undefined}>
      <ConnectionNotice {...store} fetchedAt={store.data.fetchedAt} />
      {content(nav)}
    </main>
  )
}

/** 화면과, 화면 위에 항상 떠 있는 하단 탭·+ 버튼 */
export function Shell() {
  const { nav, tab, role, status, go } = useStore()
  const openForm = useOpenForm()
  const canAdd = role === 'editor' && nav.name !== 'event' && nav.name !== 'goal'

  return (
    <>
      <Screen />
      <div className="top" />
      <TabBar value={tab} onChange={(name) => go({ name })} />
      {canAdd && (
        <button
          type="button"
          className="plus"
          aria-label={nav.name === 'plan' ? '일정 추가' : '자산 추가'}
          onClick={() => openForm({ kind: 'add' })}
        >
          +
        </button>
      )}
      <ProgressBar active={status !== 'idle'} />
    </>
  )
}

type Session =
  /** sheetId가 있으면 로그인한 뒤 열 시트 */
  | { kind: 'welcome'; sheetId?: string }
  | { kind: 'switch'; linked: string; current: Connection }
  /** 내 시트가 없을 때. 초대받은 시트를 열지 새로 만들지 묻는다. */
  | { kind: 'start' }
  /** 전에 만든 시트가 여럿일 때 */
  | { kind: 'choose'; sheets: FoundSheet[] }
  | { kind: 'demo'; repository: Repository }
  | { kind: 'sheet'; sheetId: string; repository: Repository; account: Account; guide: boolean }

/** 바깥 서비스. 테스트에서 바꿔 끼운다. */
export interface Env {
  clientId?: string
  apiKey?: string
  /** 국토교통부 실거래가 인증키 */
  molitKey?: string
  tokens?: TokenProvider
  fetchFn?: typeof fetch
  picker?: SheetPicker
}

function createServices(env: Env) {
  const clientId = env.clientId ?? (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? ''
  const apiKey = env.apiKey ?? (import.meta.env.VITE_GOOGLE_API_KEY as string | undefined) ?? ''
  const molitKey = env.molitKey ?? (import.meta.env.VITE_MOLIT_KEY as string | undefined) ?? ''
  return {
    trades: createTradeSource({ key: molitKey, fetchFn: env.fetchFn }),
    configured: clientId !== '',
    // 만들면 로그인 스크립트를 불러오기 시작한다.
    tokens: env.tokens ?? createTokenProvider({ clientId }),
    fetchFn: env.fetchFn ?? ((...args: Parameters<typeof fetch>) => fetch(...args)),
    picker: env.picker ?? createPicker({ clientId, apiKey }),
  }
}

type Services = ReturnType<typeof createServices>

/** 홈 화면에 추가해도 연결이 따라가게 주소에 시트를 남긴다. null이면 지운다. */
function setAddress(sheetId: string | null) {
  const base = location.pathname + location.search
  history.replaceState(null, '', sheetId ? `${base}#s=${sheetId}` : base)
}

const NOT_APP_SHEET = '이 앱의 시트가 아니에요. 초대한 사람의 "우리 자산" 시트를 골라 주세요.'

/** 시트 화면에서 앱의 화면을 바꾸는 일 */
interface Actions {
  logout(): void
  /**
   * 공유받은 시트를 골라 연결한다. guide는 연결한 뒤 홈 화면 추가를 안내할지. 탭 안에서 부른다.
   * 이미 연결한 시트를 골랐으면 아무것도 바꾸지 않고 true.
   */
  openShared(guide: boolean): Promise<boolean>
}

/**
 * 시트를 연결하고 그 화면을 만든다. own은 방금 만들었거나 내 파일에서 찾은 시트다.
 * replaced는 이 연결로 바꾸는 이전 시트다. 그 시트의 주소(홈 화면 아이콘)로 다시 열어도 묻지 않게 기억한다.
 */
function openSheet(
  { tokens, fetchFn, picker }: Services,
  sheetId: string,
  guide: boolean,
  actions: Actions,
  own = false,
  replaced?: string,
): Session {
  const current = connection.read()
  const known = current?.sheetId === sheetId ? current : null
  const role = own ? 'editor' : (known?.role ?? 'viewer')
  const dismissed = replaced && replaced !== sheetId ? { dismissed: replaced } : {}
  connection.save(known ? { ...known, role } : { sheetId, role, ...dismissed })
  setAddress(sheetId)
  const account: Account = {
    sheetId,
    tokens,
    cached: cache.read(sheetId),
    role,
    invited: !own,
    rememberRole: (next) => connection.setRole(sheetId, next),
    picker: { prepare: () => picker.prepare(), pick: (token) => picker.pick(sheetId, token) },
    invite: (email) => invite(sheetId, email, tokens, fetchFn),
    link: () => inviteLink(location.href, sheetId),
    openShared: () => actions.openShared(false),
    logout: actions.logout,
  }
  const repository = createSheetsRepository(sheetId, tokens, fetchFn)
  return { kind: 'sheet', sheetId, repository, account, guide: guide && !isStandalone() }
}

/** 로그인 없이 보여줄 것이 있으면 시트를, 아니면 로그인부터 받는 첫 화면을 보여준다. */
function enter(services: Services, sheetId: string, actions: Actions): Session {
  const ready = services.tokens.peek() !== null || cache.read(sheetId) !== null
  return ready ? openSheet(services, sheetId, false, actions) : { kind: 'welcome', sheetId }
}

/** 주소의 링크와 이 기기의 연결로 처음 화면을 정한다. */
function boot(services: Services, actions: Actions): Session {
  const linked = sheetIdFromUrl(location.href)
  const current = connection.read()
  if (linked && current && linked !== current.sheetId && linked !== current.dismissed) {
    return { kind: 'switch', linked, current }
  }
  const sheetId = current?.sheetId ?? linked
  return sheetId ? enter(services, sheetId, actions) : { kind: 'welcome' }
}

export default function App({ today, env = {} }: { today?: string; env?: Env }) {
  const [services] = useState(() => createServices(env))
  const { tokens } = services

  const logout = useCallback(() => {
    tokens.signOut()
    cache.clear()
    clearTrades()
    connection.clear()
    setAddress(null)
    setSession({ kind: 'welcome' })
  }, [tokens])

  const openShared = useCallback(
    async (guide: boolean) => {
      const from = shown.current
      // 로그인 창은 탭 안에서 기다림 없이 연다.
      const signedIn = tokens.peek() ?? login(tokens)
      const sheetId = await services.picker.pickShared(await signedIn)
      if (sheetId === null) return false
      // 지금 열린 시트를 다시 골랐으면 보관본도 연결도 그대로 둔다.
      if (from.kind === 'sheet' && from.sheetId === sheetId) return true
      if (!(await isPortfolioSheet(sheetId, tokens, services.fetchFn))) throw new RuleError(NOT_APP_SHEET)
      // 확인하는 사이에 취소하거나 로그아웃했으면 연결하지 않는다.
      if (shown.current !== from) return false
      const replaced = from.kind === 'sheet' ? from.sheetId : undefined
      cache.clear()
      setSession(openSheet(services, sheetId, guide, { logout, openShared }, false, replaced))
      return false
    },
    [services, tokens, logout],
  )
  const actions = useMemo<Actions>(() => ({ logout, openShared }), [logout, openShared])

  const [session, setSession] = useState<Session>(() => boot(services, actions))
  const shown = useRef(session)
  useLayoutEffect(() => {
    shown.current = session
  }, [session])
  usePress()

  // 열려 있는 화면의 주소에 초대 링크를 넣어도 새로고침되지 않는다.
  const openId = session.kind === 'sheet' ? session.sheetId : null
  useEffect(() => {
    const follow = () => {
      const linked = sheetIdFromUrl(location.href)
      if (linked && linked !== openId) setSession(boot(services, actions))
    }
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [services, actions, openId])

  const openOwn = (sheetId: string) => setSession(openSheet(services, sheetId, true, actions, true))
  const createNew = async () => openOwn(await createPortfolioSheet(tokens, services.fetchFn))

  /** 전에 만든 시트가 있으면 그것을 열고, 없으면 묻는다. 확인하지 못하면 실패하며 아무것도 만들지 않는다. */
  const start = async () => {
    const found = await findPortfolioSheets(tokens, services.fetchFn)
    if (found.length > 1) return setSession({ kind: 'choose', sheets: found })
    if (found[0]) return openOwn(found[0].id)
    setSession({ kind: 'start' })
  }

  function view() {
    switch (session.kind) {
      case 'welcome': {
        const { sheetId } = session
        return (
          <Welcome
            key={sheetId ?? 'new'}
            configured={services.configured}
            tokens={tokens}
            invited={sheetId !== undefined}
            onSignedIn={async () => {
              if (sheetId) return setSession(openSheet(services, sheetId, true, actions))
              await start()
            }}
            onDemo={() => setSession({ kind: 'demo', repository: createDemoRepository(DEMO, today) })}
            onDisconnect={logout}
          />
        )
      }
      case 'start':
        return (
          <StartChoice
            tokens={tokens}
            prepare={() => services.picker.prepare()}
            onOpenShared={async () => void (await openShared(true))}
            onCreate={createNew}
            onCancel={() => setSession({ kind: 'welcome' })}
          />
        )
      case 'choose':
        return (
          <ChooseSheet
            sheets={session.sheets}
            tokens={tokens}
            onOpen={openOwn}
            onCreate={createNew}
            onCancel={() => setSession({ kind: 'welcome' })}
          />
        )
      case 'switch': {
        const { linked, current } = session
        return (
          <SwitchSheet
            onSwitch={() => {
              cache.clear()
              // 이전 시트의 주소(홈 화면 아이콘)로 다시 열어도 되돌아가자고 묻지 않는다.
              connection.save({ sheetId: linked, role: 'viewer', dismissed: current.sheetId })
              setAddress(linked)
              setSession(enter(services, linked, actions))
            }}
            onKeep={() => {
              connection.save({ ...current, dismissed: linked })
              setAddress(current.sheetId)
              setSession(enter(services, current.sheetId, actions))
            }}
          />
        )
      }
      case 'demo':
        return (
          <StoreProvider key="demo" repository={session.repository} today={today} exit={() => setSession(boot(services, actions))}>
            <FormHost>
              <Shell />
            </FormHost>
          </StoreProvider>
        )
      case 'sheet':
        return (
          <StoreProvider key={session.sheetId} repository={session.repository} account={session.account} today={today}>
            {session.guide ? (
              <InstallGuide onDone={() => setSession({ ...session, guide: false })} />
            ) : (
              <FormHost>
                <Shell />
              </FormHost>
            )}
          </StoreProvider>
        )
    }
  }

  return (
    <ToastProvider>
      <TradeContext.Provider value={services.trades}>
        <LockGate onReset={logout}>{view()}</LockGate>
      </TradeContext.Provider>
      <ScrollIndicator />
    </ToastProvider>
  )
}
