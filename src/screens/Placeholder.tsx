import { useStore } from '../state/store'
import { HideButton, routeTitle } from './parts'

/** 아직 만들지 않은 화면 */
export function Placeholder() {
  const { nav, previous, back, go } = useStore()
  return (
    <>
      <div className="nav">
        <button type="button" className="link" onClick={previous ? back : () => go({ name: 'home' })}>
          ‹ {routeTitle(previous ?? { name: 'home' })}
        </button>
        <HideButton />
      </div>
      <h1>{routeTitle(nav)}</h1>
      <div className="card mu">이 화면은 준비 중입니다</div>
    </>
  )
}
