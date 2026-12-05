import { useRef, useState } from 'react'
import { editMark } from '../domain/mutations'
import { CATEGORY_LABEL, GOAL_TYPE_LABEL, type Category, type GoalType } from '../domain/types'
import { displayName } from '../domain/valuation'
import { errorMessage, useStore } from '../state/store'
import { Dropdown } from '../ui/Dropdown'
import { Field, type FieldProps } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/Toast'
import { validateGoal, type GoalDraft, type GoalErrors } from './validate'

const entries = <K extends string>(labels: Record<K, string>) => Object.entries(labels) as [K, string][]

const TYPE_OPTIONS = entries<GoalType>(GOAL_TYPE_LABEL)
const CATEGORY_OPTIONS = entries<Category>(CATEGORY_LABEL)

export type GoalFormProps = {
  /** 창을 열 때의 값. 새 목표의 id도 여기서 정해져 다시 저장해도 늘어나지 않는다. */
  initial: GoalDraft
  editing: boolean
  onClose(): void
}

export function GoalForm({ initial, editing, onClose }: GoalFormProps) {
  const { data, mutate, remove, status } = useStore()
  const toast = useToast()
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<GoalErrors>({})
  const { type } = draft
  const linked = type === 'asset' || type === 'loan'
  const dirty = (Object.keys(initial) as (keyof GoalDraft)[]).some((key) => draft[key] !== initial[key])

  const set = (key: keyof GoalDraft) => (value: string) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const itemsOf = (t: GoalType) => (t === 'asset' ? data.assets : t === 'loan' ? data.loans : [])

  /** 방식마다 마지막으로 고른 연결 항목 */
  const picked = useRef<Partial<Record<GoalType, string>>>({ [initial.type]: initial.refId })

  /** 연결 항목은 방식마다 다르다. 그 방식에서 고른 값이 아직 쓸 수 있으면 되살리고, 아니면 첫 항목을 고른다. */
  const changeType = (next: GoalType) => {
    // 드롭다운은 이미 고른 항목을 눌러도 알린다.
    if (next === type) return
    picked.current[type] = draft.refId
    const items = itemsOf(next)
    const kept = picked.current[next]
    // 처음 방식의 저장된 값은 항목이 없어졌어도 그대로 둔다.
    const usable =
      kept !== undefined && (items.some((x) => x.id === kept) || (next === initial.type && kept === initial.refId))
    const refId = usable ? kept : (items[0]?.id ?? '')
    setDraft((d) => ({ ...d, type: next, refId }))
    setErrors({})
  }

  const save = async () => {
    const result = validateGoal(draft)
    if (!result.ok) return setErrors(result.errors)
    try {
      await mutate({ type: 'saveGoal', goal: result.goal, ...editMark(editing) })
    } catch (error) {
      toast(errorMessage(error, '저장하지 못했습니다'))
      return
    }
    onClose()
    toast('저장했습니다')
  }

  const field = (key: keyof GoalErrors | 'memo', label: string, kind: FieldProps['type'] = 'text') => (
    <Field
      label={label}
      type={kind}
      value={draft[key]}
      onChange={set(key)}
      error={key === 'memo' ? undefined : errors[key]}
    />
  )

  const ownerName = (id: string) => data.owners.find((o) => o.id === id)?.name
  const scopes: (readonly [string, string])[] = [['all', '전체'], ...data.owners.map((o) => [o.id, o.name] as const)]
  const links: (readonly [string, string])[] = itemsOf(type).map(
    (x) => [x.id, [displayName(x, data), ownerName(x.ownerId)].filter(Boolean).join(' · ')] as const,
  )
  if (!links.some(([id]) => id === draft.refId)) links.push([draft.refId, '연결 항목 없음'])

  return (
    <Sheet title={editing ? '목표 수정' : '목표 추가'} onCancel={onClose} onSave={save} dirty={dirty}>
      <div className="list">
        <Dropdown label="목표 방식" value={type} options={TYPE_OPTIONS} onChange={changeType} />
        {field('name', '목표 이름')}
        {type === 'category' && (
          <Dropdown label="자산 종류" value={draft.category} options={CATEGORY_OPTIONS} onChange={set('category')} />
        )}
        {linked ? (
          <Dropdown label="연결 항목" value={draft.refId} options={links} onChange={set('refId')} />
        ) : (
          <Dropdown label="범위" value={draft.scope} options={scopes} onChange={set('scope')} />
        )}
        {field('target', type === 'loan' ? '갚을 총액(만원)' : '목표 금액(만원)', 'decimal')}
        {type === 'manual' && field('current', '현재 모은 금액(만원)', 'decimal')}
        {field('targetMonth', '목표 시점(선택)', 'month')}
        {field('memo', '메모(선택)')}
      </div>
      {(errors.refId || errors.scope) && <p className="mu up">{errors.refId ?? errors.scope}</p>}
      {linked && <p className="mu hint">범위는 연결한 항목의 명의를 따릅니다.</p>}
      {editing && (
        <button
          type="button"
          className="del"
          disabled={status === 'saving'}
          onClick={() => {
            onClose()
            void remove('goal', draft.id)
          }}
        >
          목표 삭제
        </button>
      )}
    </Sheet>
  )
}
