import type { ReactNode } from 'react'
import { dLabel, type PlanEvent } from '../domain/events'
import type { Asset, Loan } from '../domain/types'
import { displayName, summarize, valueOf } from '../domain/valuation'
import { useOpenForm } from '../state/forms'
import { useStore, type Route } from '../state/store'
import { List, Row, RowIcon } from '../ui/List'
import { Segmented } from '../ui/Segmented'
import { useToast } from '../ui/Toast'
import { SwipeRow } from '../ui/SwipeRow'
import { decimal, dotDate, META, type Kind } from './meta'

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
  const { data, scope, setScope, role, myOwner } = useStore()
  const openForm = useOpenForm()
  return (
    <>
      <Segmented
        value={scope}
        options={[['all', '전체'], ...data.owners.map((o) => [o.id, o.id === myOwner?.id ? `${o.name}(나)` : o.name] as const)]}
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

/** 명의, 구분, 수량이나 금리, 만기, 메모 */
export function useDescribe() {
  const { data } = useStore()
  return (item: Asset | Loan) => {
    const lease = 'category' in item && item.category === 'jeonse'
    const presale = 'category' in item && item.home?.presale !== undefined
    return [
      data.owners.find((o) => o.id === item.ownerId)?.name,
      item.kind,
      presale ? '분양' : '',
      'quantity' in item ? `${decimal(item.quantity)}주` : '',
      !('rate' in item) || item.rate === undefined ? '' : `연 ${item.rate}%`,
      item.maturity ? `${dotDate(item.maturity)} ${lease ? '계약 만료' : presale ? '입주 예정' : '만기'}` : '',
      item.memo,
    ]
      .filter(Boolean)
      .join(' · ')
  }
}

/** 편집할 수 있으면 행을 눌러 수정한다. */
export function useEdit() {
  const { role } = useStore()
  const openForm = useOpenForm()
  return (target: 'asset' | 'loan', id: string) =>
    role === 'editor' ? () => openForm({ kind: 'edit', target, id }) : undefined
}

type Listed = { target: 'asset' | 'loan'; item: Asset | Loan; kind: Kind; amount: string }

/** id로 고른 자산·대출 목록. 없는 id는 건너뛴다. */
export function ItemList({ ids, empty }: { ids: string[]; empty?: string }) {
  const { data, money } = useStore()
  const describe = useDescribe()
  const edit = useEdit()
  const items = ids.flatMap((id): Listed[] => {
    const asset = data.assets.find((a) => a.id === id)
    if (asset) {
      const value = valueOf(asset, data)
      return [{ target: 'asset', item: asset, kind: asset.category, amount: value === null ? '시세 없음' : money(value) }]
    }
    const loan = data.loans.find((l) => l.id === id)
    return loan ? [{ target: 'loan', item: loan, kind: 'loan', amount: money(loan.balance) }] : []
  })

  return (
    <List>
      {items.map(({ target, item, kind, amount }) => (
        <ItemSwipe key={item.id} target={target} id={item.id}>
          <Row
            lead={<RowIcon color={META[kind].color}>{META[kind].icon}</RowIcon>}
            title={displayName(item, data)}
            sub={describe(item)}
            value={amount}
            onClick={edit(target, item.id)}
          />
        </ItemSwipe>
      ))}
      {items.length === 0 && empty && <div className="r mu">{empty}</div>}
    </List>
  )
}

/** 시세를 알 수 없어 합계에서 뺀 종목 알림 */
export function UnpricedNotice({ className }: { className: string }) {
  const { data, scope } = useStore()
  const count = summarize(data, scope).unpriced.length
  return count > 0 ? <div className={className}>시세 없는 종목 {count}개는 합계에서 뺐습니다</div> : null
}

/** 일정 한 줄. 누르면 일정 탭의 상세로 가고, 직접 추가한 일정은 밀어서 삭제한다. List 바로 아래에 둔다. */
export function EventRow({ event }: { event: PlanEvent }) {
  const { data, role, go, remove } = useStore()
  const custom = event.kind === 'custom'
  const owner = data.owners.find((o) => o.id === event.ownerId)?.name
  const row = (
    <Row
      lead={<RowIcon color={custom ? '#ff2d55' : '#af52de'}>D</RowIcon>}
      title={event.title}
      sub={[dotDate(event.date), owner, custom ? '직접 추가' : ''].filter(Boolean).join(' · ')}
      value={dLabel(event.daysLeft)}
      onClick={() => {
        // 일정 탭의 상세로 가서, 뒤로 가면 일정 목록이 나온다.
        go({ name: 'plan' })
        go({ name: 'event', id: event.id })
      }}
    />
  )
  return custom && role === 'editor' ? <SwipeRow onDelete={() => void remove('schedule', event.id)}>{row}</SwipeRow> : row
}

/** 선택 표시 동그라미. 선택 여부는 행이 알린다. */
export function Tick({ on }: { on: boolean }) {
  return (
    <span className={on ? 'ck on' : 'ck'} aria-hidden="true">
      {on ? '✓' : ''}
    </span>
  )
}

/** 지표의 크기를 보여주는 막대 */
export function MetricBar({ width, color }: { width: number; color: string }) {
  return (
    <span className="pr" aria-hidden="true">
      <i style={{ width: `${width}%`, background: color }} />
    </span>
  )
}

export function PrivacyLink({ className }: { className?: string }) {
  return (
    <a className={className} href="./privacy.html" target="_blank" rel="noopener">
      개인정보처리방침
    </a>
  )
}

/** 연결 링크와 복사, 공유 버튼 */
export function ShareLink({ link }: { link: string }) {
  const toast = useToast()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      toast('링크를 복사했어요')
    } catch {
      toast('복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.')
    }
  }

  const share = async () => {
    try {
      await navigator.share({ title: '우리 자산', url: link })
    } catch (error) {
      // 공유 창을 닫은 것은 알리지 않는다.
      if (!(error instanceof DOMException && error.name === 'AbortError')) toast('공유하지 못했어요. 링크를 복사해 주세요.')
    }
  }

  return (
    <>
      <p className="card linktext">{link}</p>
      <button type="button" className="del blue" onClick={() => void copy()}>
        링크 복사
      </button>
      {typeof navigator.share === 'function' && (
        <button type="button" className="del blue" onClick={() => void share()}>
          공유하기
        </button>
      )}
    </>
  )
}
