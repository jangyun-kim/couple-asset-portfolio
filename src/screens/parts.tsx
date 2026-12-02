import { useStore, type Route } from '../state/store'
import { META } from './meta'

export function HideButton() {
  const { hidden, toggleHidden } = useStore()
  return (
    <button type="button" className="link" onClick={toggleHidden}>
      {hidden ? '금액 보기' : '금액 숨기기'}
    </button>
  )
}

export function routeTitle(r: Route): string {
  switch (r.name) {
    case 'home':
      return '우리 자산'
    case 'check':
      return '재무 점검'
    case 'plan':
    case 'event':
      return '일정'
    case 'category':
      return META[r.category].label
    case 'metric':
      return '지표'
    case 'goal':
      return '목표'
  }
}
