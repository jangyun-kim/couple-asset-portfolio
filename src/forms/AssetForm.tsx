import { useState } from 'react'
import { KINDS } from '../domain/types'
import { displayName } from '../domain/valuation'
import { META, type Kind } from '../screens/meta'
import { errorMessage, useStore } from '../state/store'
import { Dropdown } from '../ui/Dropdown'
import { Field, type FieldProps } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/Toast'
import { marketOf, validateAsset, type AssetDraft, type DraftErrors, type FormKind } from './validate'

const KIND_OPTIONS = (Object.keys(META) as Kind[]).map((kind) => [kind, META[kind].label] as const)

const EVALUATED: readonly FormKind[] = ['invest', 'pension']

export type AssetFormProps = {
  /** 창을 열 때의 값. 새 항목의 id도 여기서 정해져 다시 저장해도 늘어나지 않는다. */
  initial: AssetDraft
  editing: boolean
  onClose(): void
}

export function AssetForm({ initial, editing, onClose }: AssetFormProps) {
  const { data, mutate, remove, status, nav, go } = useStore()
  const toast = useToast()
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<DraftErrors>({})
  const { category } = draft
  const stock = category === 'stock'
  const loan = category === 'loan'
  const overseas = marketOf(draft.kind) === 'OVERSEAS'
  const currency = overseas ? '$' : '원'
  const dirty = (Object.keys(initial) as (keyof AssetDraft)[]).some((key) => draft[key] !== initial[key])

  const set = (key: keyof AssetDraft) => (value: string) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors(({ [key]: _, ...rest }) => rest)
  }

  /** 종류가 바뀌면 그 종류에만 있는 값은 비운다. 처음 종류로 돌아오면 처음 값을 되살린다. */
  const changeCategory = (next: FormKind) => {
    // 드롭다운은 이미 고른 항목을 눌러도 알린다.
    if (next === category) return
    const { kind, principal, rate, maturity, assetId } = initial
    const own =
      next === initial.category
        ? { kind, principal, rate, maturity, assetId }
        : { kind: KINDS[next][0]!, principal: '', rate: '', maturity: '', assetId: '' }
    setDraft((d) => ({ ...d, ...own, category: next }))
    setErrors({})
  }

  const save = async () => {
    const result = validateAsset(draft)
    if (!result.ok) return setErrors(result.errors)
    const item = result.asset
    try {
      await mutate('balance' in item ? { type: 'saveLoan', loan: item } : { type: 'saveAsset', asset: item })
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

  const field = (key: keyof AssetDraft, label: string, type: FieldProps['type'] = 'text') => (
    <Field label={label} type={type} value={draft[key]} onChange={set(key)} error={errors[key]} />
  )

  const kinds = KINDS[category].includes(draft.kind) ? KINDS[category] : [draft.kind, ...KINDS[category]]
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
      {stock && <p className="mu hint">현재가는 자동으로 조회합니다. 직접 입력한 현재가는 조회되지 않을 때만 씁니다.</p>}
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
