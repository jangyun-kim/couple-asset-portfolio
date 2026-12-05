import { useState } from 'react'
import { editMark } from '../domain/mutations'
import { displayName, valueOf } from '../domain/valuation'
import { META, type Kind } from '../screens/meta'
import { Tick } from '../screens/parts'
import { errorMessage, useStore } from '../state/store'
import { Dropdown } from '../ui/Dropdown'
import { Field } from '../ui/Field'
import { List } from '../ui/List'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/Toast'
import { validateSchedule, type ScheduleDraft, type ScheduleErrors } from './validate'

export type ScheduleFormProps = {
  /** 창을 열 때의 값. 새 일정의 id도 여기서 정해져 다시 저장해도 늘어나지 않는다. */
  initial: ScheduleDraft
  editing: boolean
  onClose(): void
}

const TEXT_KEYS = ['title', 'date', 'ownerId', 'memo', 'todo'] as const

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

export function ScheduleForm({ initial, editing, onClose }: ScheduleFormProps) {
  const { data, mutate, remove, status } = useStore()
  const toast = useToast()
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<ScheduleErrors>({})
  const dirty = TEXT_KEYS.some((key) => draft[key] !== initial[key]) || !sameSet(draft.refIds, initial.refIds)

  const set = (key: (typeof TEXT_KEYS)[number]) => (value: string) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const toggle = (id: string) =>
    setDraft((d) => ({ ...d, refIds: d.refIds.includes(id) ? d.refIds.filter((x) => x !== id) : [...d.refIds, id] }))

  const save = async () => {
    const result = validateSchedule(draft, data.schedules.find((s) => s.id === draft.id))
    if (!result.ok) return setErrors(result.errors)
    try {
      await mutate({ type: 'saveSchedule', schedule: result.schedule, ...editMark(editing) })
    } catch (error) {
      toast(errorMessage(error, '저장하지 못했습니다'))
      return
    }
    onClose()
    toast('저장했습니다')
  }

  const owners = data.owners.map((o) => [o.id, o.name] as const)

  return (
    <Sheet title={editing ? '일정 수정' : '일정 추가'} onCancel={onClose} onSave={save} dirty={dirty}>
      <div className="list">
        <Field label="일정 이름" value={draft.title} onChange={set('title')} error={errors.title} />
        <Field label="날짜" type="date" value={draft.date} onChange={set('date')} error={errors.date} />
        <Dropdown label="명의" value={draft.ownerId} options={owners} onChange={set('ownerId')} />
        <Field label="메모(선택)" value={draft.memo} onChange={set('memo')} />
        <Field label="확인할 것(쉼표로 구분, 선택)" value={draft.todo} onChange={set('todo')} />
      </div>
      {errors.ownerId && <p className="mu up">{errors.ownerId}</p>}
      <h2 className="hd">관련 항목 (선택)</h2>
      <Picker selected={draft.refIds} onToggle={toggle} />
      {editing && (
        <button
          type="button"
          className="del"
          disabled={status === 'saving'}
          onClick={() => {
            onClose()
            void remove('schedule', draft.id)
          }}
        >
          일정 삭제
        </button>
      )}
    </Sheet>
  )
}

/** 자산과 대출을 여러 개 고른다. */
function Picker({ selected, onToggle }: { selected: string[]; onToggle(id: string): void }) {
  const { data, money } = useStore()
  const items = [
    ...data.assets.map((a) => {
      const value = valueOf(a, data)
      const kind: Kind = a.category
      return { item: a, kind, amount: value === null ? '시세 없음' : money(value) }
    }),
    ...data.loans.map((l) => {
      const kind: Kind = 'loan'
      return { item: l, kind, amount: money(l.balance) }
    }),
  ]

  return (
    <List className="picks">
      {items.map(({ item, kind, amount }) => {
        const on = selected.includes(item.id)
        return (
          <button type="button" className="r" role="checkbox" aria-checked={on} key={item.id} onClick={() => onToggle(item.id)}>
            <Tick on={on} />
            <span className="g">
              <span>{displayName(item, data)}</span>
              <span className="mu">
                {META[kind].label} · {data.owners.find((o) => o.id === item.ownerId)?.name}
              </span>
            </span>
            <span className="e">{amount}</span>
          </button>
        )
      })}
      {items.length === 0 && <div className="r mu">등록된 자산이 없습니다</div>}
    </List>
  )
}
