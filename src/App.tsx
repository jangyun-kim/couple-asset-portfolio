import { useLayoutEffect, useRef, useState } from 'react'
import { DEMO } from './data/demoData'
import { createDemoRepository } from './data/demoRepository'
import type { Repository } from './data/repository'
import { FormHost } from './forms/FormHost'
import { CategoryDetail } from './screens/CategoryDetail'
import { Check } from './screens/Check'
import { CheckDetail } from './screens/CheckDetail'
import { EventDetail } from './screens/EventDetail'
import { GoalDetail } from './screens/GoalDetail'
import { Home } from './screens/Home'
import { Plan } from './screens/Plan'
import { Welcome } from './screens/Welcome'
import { useOpenForm } from './state/forms'
import { routeKey, StoreProvider, useStore, type Route } from './state/store'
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
  const { nav, previous, motion, back, scope, hidden, excludeHousing, trendRange } = useStore()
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

export default function App({ today }: { today?: string }) {
  const [repository, setRepository] = useState<Repository | null>(null)
  usePress()

  return (
    <ToastProvider>
      {repository ? (
        <StoreProvider repository={repository} today={today}>
          <FormHost>
            <Shell />
          </FormHost>
        </StoreProvider>
      ) : (
        <Welcome onDemo={() => setRepository(createDemoRepository(DEMO, today))} />
      )}
      <ScrollIndicator />
    </ToastProvider>
  )
}
