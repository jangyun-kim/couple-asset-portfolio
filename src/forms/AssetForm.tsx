import { useState } from 'react'
import { cleanTickerInput, findTicker, type TickerEntry } from '../data/tickers'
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
  kindOfMarket,
  marketOf,
  priced,
  repriced,
  validateAsset,
  type AssetDraft,
  type DraftErrors,
  type FormKind,
  type TextField,
} from './validate'

const KIND_OPTIONS = (Object.keys(META) as Kind[]).map((kind) => [kind, META[kind].label] as const)

const EVALUATED: readonly FormKind[] = ['invest', 'pension']

export type AssetFormProps = {
  /** 창을 열 때의 값. 새 항목의 id도 여기서 정해져 다시 저장해도 늘어나지 않는다. */
  initial: AssetDraft
  editing: boolean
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

export function AssetForm({ initial, editing, onClose }: AssetFormProps) {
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
  const dirty = draft.trade !== initial.trade || (Object.keys(initial) as (keyof AssetDraft)[]).some((key) => draft[key] !== initial[key])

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
    // 드롭다운은 이미 고른 항목을 눌러도 알린다.
    if (next === category) return
    const { kind, region, principal, rate, maturity, assetId } = initial
    const own =
      next === initial.category
        ? { kind, region, principal, rate, maturity, assetId }
        : { kind: KINDS[next][0]!, region: '', principal: '', rate: '', maturity: '', assetId: '' }
    change((d) => ({ ...d, ...own, category: next }))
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
    if (!editing && browsing) {
      go({ name: 'home' })
      go({ name: 'category', category })
    }
  }

  const field = (key: TextField, label: string, type: FieldProps['type'] = 'text') => (
    <Field label={label} type={type} value={draft[key]} onChange={set(key)} error={errors[key]} />
  )

  // 목록에 없는 구분(예전의 `주택` 등)으로 저장한 항목은 다른 것을 골랐다가도 되돌릴 수 있다.
  const stored = category === initial.category ? [initial.kind, draft.kind] : [draft.kind]
  const kinds = [...new Set([...stored.filter((kind) => !KINDS[category].includes(kind)), ...KINDS[category]])]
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
      title={editing ? `${META[category].label} 수정` : '자산 추가'}
      onCancel={onClose}
      onSave={save}
      dirty={dirty}
    >
      <div className="list">
        {!editing && <Dropdown label="종류" value={category} options={KIND_OPTIONS} onChange={changeCategory} />}
        <Dropdown label="구분" value={draft.kind} options={kinds} onChange={set('kind')} />
        {stock && <TickerSearch onPick={pickTicker} />}
        {category === 'realestate' && field('region', '지역(선택)')}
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
        ) : (
          <>
            {field(
              'amount',
              EVALUATED.includes(category) ? '현재 평가금액(만원)' : category === 'realestate' ? '현재 추정 금액(만원)' : '금액(만원)',
              'decimal',
            )}
            {EVALUATED.includes(category) && field('principal', '원금(만원, 선택)', 'decimal')}
            {category === 'savings' && (
              <>
                {field('rate', '금리(%, 선택)', 'decimal')}
                {field('maturity', '만기일(선택)', 'date')}
              </>
            )}
            {category === 'jeonse' && field('maturity', '계약 만료일', 'date')}
          </>
        )}
        {field('memo', '메모(선택)')}
      </div>
      {(errors.ownerId || errors.kind) && <p className="mu up">{errors.ownerId ?? errors.kind}</p>}
      {category === 'realestate' && draft.kind === '아파트' && trades && (
        <TradePicker source={trades} value={draft.trade} onChange={(trade) => change((d) => ({ ...d, trade }))} />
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
