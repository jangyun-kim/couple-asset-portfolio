import { useStore } from '../state/store'
import { BackNav, routeTitle } from './parts'

/** 아직 만들지 않은 화면 */
export function Placeholder() {
  const { nav } = useStore()
  return (
    <>
      <BackNav />
      <h1>{routeTitle(nav)}</h1>
      <div className="card mu">이 화면은 준비 중입니다</div>
    </>
  )
}
