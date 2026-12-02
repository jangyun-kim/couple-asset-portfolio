import type { ReactNode } from 'react'
import type { Asset } from '../domain/types'
import { displayName } from '../domain/valuation'
import { useOpenForm } from '../state/forms'
import { useStore, type Route } from '../state/store'
import { Segmented } from '../ui/Segmented'
import { SwipeRow } from '../ui/SwipeRow'
import { META } from './meta'

const TOP_ITEMS = 3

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

/** 뒤로 버튼과 금액 숨기기. 뒤에 화면이 없으면 홈으로 간다. */
export function BackNav() {
  const { previous, back, go } = useStore()
  return (
    <div className="nav">
      <button type="button" className="link" onClick={previous ? back : () => go({ name: 'home' })}>
        ‹ {routeTitle(previous ?? { name: 'home' })}
      </button>
      <HideButton />
    </div>
  )
}

/** 명의 선택과 명의 편집 */
export function OwnerBar() {
  const { data, scope, setScope, role } = useStore()
  const openForm = useOpenForm()
  return (
    <>
      <Segmented
        value={scope}
        options={[['all', '전체'], ...data.owners.map((o) => [o.id, o.name] as const)]}
        onChange={setScope}
      />
      {role === 'editor' && (
        <div className="ownedit">
          <button type="button" className="link" onClick={() => openForm({ kind: 'owners' })}>
            명의 편집
          </button>
        </div>
      )}
    </>
  )
}

/** 편집할 수 있으면 밀어서 삭제하는 행. List 바로 아래에 둔다. */
export function ItemSwipe({ target, id, children }: { target: 'asset' | 'loan'; id: string; children: ReactNode }) {
  const { role, remove } = useStore()
  return role === 'editor' ? <SwipeRow onDelete={() => void remove(target, id)}>{children}</SwipeRow> : <>{children}</>
}

/** 도넛 상세 카드의 합계와 큰 항목 */
export function TopItems({ items }: { items: { asset: Asset; value: number }[] }) {
  const { data, money } = useStore()
  const sorted = [...items].sort((a, b) => b.value - a.value)
  return (
    <>
      <div className="amount">{money(sorted.reduce((sum, x) => sum + x.value, 0))}</div>
      {sorted.slice(0, TOP_ITEMS).map(({ asset, value }) => (
        <div className="ln item" key={asset.id}>
          <span>
            {displayName(asset, data)} <span className="mu">{data.owners.find((o) => o.id === asset.ownerId)?.name}</span>
          </span>
          <span>{money(value)}</span>
        </div>
      ))}
      {sorted.length > TOP_ITEMS && <div className="mu more">외 {sorted.length - TOP_ITEMS}개</div>}
    </>
  )
}

/** 수익률(비율). 오르면 빨강, 내리면 파랑 */
export function Rate({ value }: { value: number }) {
  const rounded = Number((value * 100).toFixed(1))
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : ''
  return <span className={tone(rounded)}>{`${sign}${Math.abs(rounded).toFixed(1)}%`}</span>
}

export const tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'dn' : 'mu')
