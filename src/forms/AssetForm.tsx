import { useRef, useState } from 'react'
import { cleanTickerInput, findTicker, type TickerEntry } from '../data/tickers'
import { DEAL_LABEL, type DealType } from '../domain/home'
import { editMark, type Mutation } from '../domain/mutations'
import { KINDS } from '../domain/types'
import { displayName } from '../domain/valuation'
import { META, type Kind } from '../screens/meta'
import { errorMessage, useStore } from '../state/store'
import { useTrades } from '../state/trade'
import { Dropdown } from '../ui/Dropdown'
import { Field, type FieldProps } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/Toast'
import { QuoteCheck, TickerSearch } from './TickerSearch'
import { TradePicker } from './TradePicker'
import {
  emptyDraft,
  isHousing,
  kindOfMarket,
  marketOf,
  priced,
  repriced,
  switchDeal,
  validateAsset,
  type AssetDraft,
  type DraftErrors,
  type FormKind,
  type Shelf,
  type TextField,
} from './validate'

/** 전세자금과 부동산은 `부동산` 하나로 고르고, 거래 형태가 저장 분류를 정한다. */
const KIND_OPTIONS = (Object.keys(META) as Kind[])
  .filter((kind) => kind !== 'jeonse')
  .map((kind) => [kind, META[kind].label] as const)

const DEAL_OPTIONS = (Object.keys(DEAL_LABEL) as DealType[]).map((deal) => [deal, DEAL_LABEL[deal]] as const)

const EVALUATED: readonly FormKind[] = ['invest', 'pension']

export type AssetFormProps = {
  /** 창을 열 때의 값. 새 항목의 id도 여기서 정해져 다시 저장해도 늘어나지 않는다. */
  initial: AssetDraft
  editing: boolean
  /** 저장된 항목과 다른 값으로 채워 열었다. */
  changed?: boolean
  onClose(): void
}

/** 코드를 바꾸면 이전 코드의 목록 이름으로 채워진 종목명은 비운다. */
function withTicker(d: AssetDraft, raw: string): AssetDraft {
  const { ticker, market } = cleanTickerInput(raw)
  const before = marketOf(d.kind)
  const filled = before !== undefined && d.name !== '' && findTicker(before, d.ticker)?.name === d.name
  // 접두어가 없으면 입력한 그대로 둔다.
  const next = market ? { ticker, kind: kindOfMarket(market) } : { ticker: raw }
  return { ...d, ...next, name: filled && ticker !== d.ticker.trim().toUpperCase() ? '' : d.name }
}

export function AssetForm({ initial, editing, changed = false, onClose }: AssetFormProps) {
  const { data, mutate, remove, status, nav, go, lookupQuote } = useStore()
  const toast = useToast()
  const [state, setState] = useState(() => priced(initial))
  const { draft } = state
  /** 주식의 통화가 바뀌면 가격 칸도 함께 바뀐다. */
  const change = (next: (d: AssetDraft) => AssetDraft) => setState((s) => repriced(s, next(s.draft)))
  const [errors, setErrors] = useState<DraftErrors>({})
  const { category } = draft
  const stock = category === 'stock'
  const loan = category === 'loan'
  const market = marketOf(draft.kind)
  const overseas = market === 'OVERSEAS'
  const currency = overseas ? '$' : '원'
  const housing = isHousing(category)
  const lease = category === 'jeonse'
  /** 전세·월세의 주택 유형은 housing에, 분양·매매는 구분에 둔다. */
  const homeType = lease ? draft.housing : draft.kind
  const shelf = useRef<Shelf>({})
  const dirty =
    changed || draft.trade !== initial.trade || (Object.keys(initial) as (keyof AssetDraft)[]).some((key) => draft[key] !== initial[key])

  const trades = useTrades()

  const set = (key: TextField) => (value: string) => {
    change((d) => (key === 'ticker' ? withTicker(d, value) : { ...d, [key]: value }))
    setErrors(({ [key]: _, ...rest }) => rest)
  }

  const pickTicker = ({ market, ticker, name }: TickerEntry) => {
    change((d) => ({ ...d, kind: kindOfMarket(market), ticker, name }))
    setErrors({})
  }

  /** 종류가 바뀌면 그 종류에만 있는 값은 비운다. 처음 종류로 돌아오면 처음 값을 되살린다. */
  const changeCategory = (next: FormKind) => {
    // 드롭다운은 이미 고른 항목을 눌러도 알린다. 목록의 `부동산`은 전세자금도 가리킨다.
    if (next === category || (next === 'realestate' && housing)) return
    // `부동산`을 고르면 처음에 주거였으면 그 항목으로, 아니면 가장 흔한 전세로 시작한다.
    const target = next !== 'realestate' ? next : isHousing(initial.category) ? initial.category : 'jeonse'
    const source = target === initial.category ? initial : emptyDraft(initial.id, target, initial.ownerId)
    const { kind, region, principal, rate, maturity, assetId, deal, monthly, signed, price, expected } = source
    const own = { kind, region, principal, rate, maturity, assetId, deal, housing: source.housing, monthly, signed, price, expected }
    shelf.current = {}
    change((d) => ({ ...d, ...own, category: target }))
    setErrors({})
  }

  const changeDeal = (deal: DealType) => {
    if (deal === draft.deal) return
    const next = switchDeal(draft, initial, deal, shelf.current)
    shelf.current = next.shelf
    change(() => next.draft)
    setErrors({})
  }

  const save = async () => {
    const result = validateAsset(draft)
    if (!result.ok) return setErrors(result.errors)
    const item = result.asset
    try {
      const change: Mutation = 'balance' in item ? { type: 'saveLoan', loan: item } : { type: 'saveAsset', asset: item }
      await mutate({ ...change, ...editMark(editing) })
    } catch (error) {
      toast(errorMessage(error, '저장하지 못했습니다'))
      return
    }
    onClose()
    toast('저장했습니다')
    // 홈이나 다른 종류 화면에서 추가하면 그 종류의 화면을 보여준다. 그 밖에서는 보던 화면에 머문다.
    const browsing = nav.name === 'home' || (nav.name === 'category' && nav.category !== category)
    // 거래 형태를 바꿔 다른 분류로 옮긴 항목도 옮겨 간 화면에서 보여준다.
    const moved = editing && nav.name === 'category' && nav.category === initial.category && category !== initial.category
    if ((!editing && browsing) || moved) {
      go({ name: 'home' })
      go({ name: 'category', category })
    }
  }

  const field = (key: TextField, label: string, type: FieldProps['type'] = 'text') => (
    <Field label={label} type={type} value={draft[key]} onChange={set(key)} error={errors[key]} />
  )

  // 목록에 없는 구분(예전의 `주택` 등)으로 저장한 항목은 다른 것을 골랐다가도 되돌릴 수 있다.
  const list = KINDS[housing ? 'realestate' : category]
  const first = initial.category === 'jeonse' ? initial.housing : initial.kind
  const stored = (isHousing(initial.category) ? housing : category === initial.category) ? [first, homeType] : [homeType]
  const known = [...new Set([...stored.filter((kind) => kind && !list.includes(kind)), ...list])]
  const kinds = homeType ? known : [['', '고르기'] as const, ...known]
  const owners = data.owners.map((o) => [o.id, o.name] as const)
  const links: (readonly [string, string])[] = [
    ['', '없음'],
    ...data.assets.map((a) => {
      const owner = data.owners.find((o) => o.id === a.ownerId)?.name
      return [a.id, [displayName(a, data), owner].filter(Boolean).join(' · ')] as const
    }),
  ]
  if (!links.some(([id]) => id === draft.assetId)) links.push([draft.assetId, '연결 항목 없음'])

  return (
    <Sheet
      title={editing ? `${housing ? META.realestate.label : META[category].label} 수정` : '자산 추가'}
      onCancel={onClose}
      onSave={save}
      dirty={dirty}
    >
      <div className="list">
        {!editing && <Dropdown label="종류" value={lease ? 'realestate' : category} options={KIND_OPTIONS} onChange={changeCategory} />}
        {housing ? (
          <>
            <Dropdown label="거래 형태" value={draft.deal || 'jeonse'} options={DEAL_OPTIONS} onChange={changeDeal} />
            <Dropdown label="주택 유형" value={homeType} options={kinds} onChange={set(lease ? 'housing' : 'kind')} />
          </>
        ) : (
          <Dropdown label="구분" value={draft.kind} options={kinds} onChange={set('kind')} />
        )}
        {stock && <TickerSearch onPick={pickTicker} />}
        {housing && field('region', '지역(선택)')}
        {field('name', stock ? '종목명(선택)' : '이름')}
        <Dropdown label="명의" value={draft.ownerId} options={owners} onChange={set('ownerId')} />
        {stock ? (
          <>
            {field('ticker', overseas ? '티커' : '종목코드')}
            {field('quantity', '보유 수량', 'decimal')}
            {field('avgPrice', `평균 매수가(${currency})`, 'decimal')}
            {field('manualPrice', `현재가(${currency}, 선택)`, 'decimal')}
          </>
        ) : loan ? (
          <>
            {field('amount', '잔액(만원)', 'decimal')}
            {field('rate', '금리(%)', 'decimal')}
            {field('maturity', '만기일(선택)', 'date')}
            <Dropdown label="연결 자산(선택)" value={draft.assetId} options={links} onChange={set('assetId')} />
          </>
        ) : lease ? (
          <>
            {field('amount', '보증금(만원)', 'decimal')}
            {draft.deal === 'monthly' && field('monthly', '월세(만원, 선택)', 'decimal')}
            {field('signed', '계약일(선택)', 'date')}
            {field('maturity', '계약 만료일', 'date')}
          </>
        ) : draft.deal === 'presale' ? (
          <>
            {field('price', '분양가(만원)', 'decimal')}
            {field('amount', '지금까지 낸 돈(만원)', 'decimal')}
            {field('expected', '예상 시세(만원, 선택)', 'decimal')}
            {field('maturity', '입주 예정일(선택)', 'date')}
          </>
        ) : category === 'realestate' ? (
          <>
            {field('principal', '매입가(만원, 선택)', 'decimal')}
            {field('signed', '매입일(선택)', 'date')}
            {field('amount', '현재 평가액(만원)', 'decimal')}
          </>
        ) : (
          <>
            {field('amount', EVALUATED.includes(category) ? '현재 평가금액(만원)' : '금액(만원)', 'decimal')}
            {EVALUATED.includes(category) && field('principal', '원금(만원, 선택)', 'decimal')}
            {category === 'savings' && (
              <>
                {field('rate', '금리(%, 선택)', 'decimal')}
                {field('maturity', '만기일(선택)', 'date')}
              </>
            )}
          </>
        )}
        {field('memo', '메모(선택)')}
      </div>
      {(errors.ownerId || errors.kind) && <p className="mu up">{errors.ownerId ?? errors.kind}</p>}
      {housing && homeType === '아파트' && trades && (
        <TradePicker source={trades} rent={lease} value={draft.trade} onChange={(trade) => change((d) => ({ ...d, trade }))} />
      )}
      {stock && (
        <>
          {lookupQuote && market && (draft.ticker !== initial.ticker || draft.kind !== initial.kind) && (
            <QuoteCheck market={market} ticker={draft.ticker} lookup={lookupQuote} />
          )}
          <p className="mu hint">현재가는 자동으로 조회합니다. 직접 입력한 현재가는 조회되지 않을 때만 씁니다.</p>
          <p className="mu hint">
            검색에 없는 종목은 증권사 앱이나 포털에서 종목 이름을 찾으면 보이는 6자리 코드(해외는 AAPL 같은 영문 티커)를 입력해
            주세요.
          </p>
          <p className="mu hint">시세 없음은 자동 조회가 안 된다는 뜻이에요. 코드와 구분이 맞다면 현재가를 직접 입력해 주세요.</p>
        </>
      )}
      {category === 'cash' && <p className="mu hint">외화는 원화로 환산해 입력해 주세요.</p>}
      {editing && (
        <button
          type="button"
          className="del"
          disabled={status === 'saving'}
          onClick={() => {
            onClose()
            void remove(loan ? 'loan' : 'asset', draft.id)
          }}
        >
          삭제
        </button>
      )}
    </Sheet>
  )
}
