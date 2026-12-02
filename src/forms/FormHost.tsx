import { useCallback, useState, type ReactNode } from 'react'
import type { MetricId } from '../domain/metrics'
import type { Market } from '../domain/types'
import { FormContext, type FormRequest } from '../state/forms'
import { useStore, type Route } from '../state/store'
import { AssetForm } from './AssetForm'
import { GoalForm } from './GoalForm'
import { OwnerEditor } from './OwnerEditor'
import { ScheduleForm } from './ScheduleForm'
import { SettingsForm } from './SettingsForm'
import {
  draftOf,
  emptyDraft,
  emptyGoal,
  emptySchedule,
  goalDraftOf,
  scheduleDraftOf,
  type AssetDraft,
  type FormKind,
  type GoalDraft,
  type ScheduleDraft,
} from './validate'

type Preset = { category: FormKind; market?: Market }

/** 지표 상세의 + 버튼이 미리 고르는 종류 */
const METRIC_PRESET: Record<MetricId, Preset> = {
  debt: { category: 'loan' },
  interest: { category: 'loan' },
  invest: { category: 'stock' },
  abroad: { category: 'stock', market: 'OVERSEAS' },
  pension: { category: 'pension' },
  emergency: { category: 'cash' },
}

function presetFor(nav: Route): Preset {
  if (nav.name === 'category') return { category: nav.category }
  if (nav.name === 'metric') return METRIC_PRESET[nav.id]
  return { category: 'stock' }
}

type OpenForm =
  | { kind: 'asset'; initial: AssetDraft; editing: boolean }
  | { kind: 'schedule'; initial: ScheduleDraft; editing: boolean }
  | { kind: 'goal'; initial: GoalDraft; editing: boolean }
  | { kind: 'owners' }
  | { kind: 'expense' }

/** 입력 창을 열고 닫는다. StoreProvider 안에서 화면을 감싼다. */
export function FormHost({ children }: { children: ReactNode }) {
  const { data, role, nav, scope } = useStore()
  const [form, setForm] = useState<OpenForm | null>(null)
  const close = useCallback(() => setForm(null), [])

  const open = (request: FormRequest) => {
    if (role !== 'editor') return
    const ownerId = scope === 'all' ? (data.owners[0]?.id ?? '') : scope
    switch (request.kind) {
      case 'owners':
      case 'expense':
        return setForm({ kind: request.kind })
      case 'goal': {
        if (!request.id) return setForm({ kind: 'goal', initial: emptyGoal(crypto.randomUUID(), scope), editing: false })
        const goal = data.goals.find((g) => g.id === request.id)
        if (goal) setForm({ kind: 'goal', initial: goalDraftOf(goal), editing: true })
        return
      }
      case 'schedule': {
        const schedule = data.schedules.find((s) => s.id === request.id)
        if (schedule) setForm({ kind: 'schedule', initial: scheduleDraftOf(schedule), editing: true })
        return
      }
      case 'edit': {
        const items = request.target === 'loan' ? data.loans : data.assets
        const item = items.find((x) => x.id === request.id)
        if (item) setForm({ kind: 'asset', initial: draftOf(item), editing: true })
        return
      }
      case 'add': {
        // 일정 탭의 + 는 일정 추가다.
        if (!request.category && (nav.name === 'plan' || nav.name === 'event')) {
          return setForm({ kind: 'schedule', initial: emptySchedule(crypto.randomUUID(), ownerId), editing: false })
        }
        const { category, market } = request.category ? { category: request.category, market: request.market } : presetFor(nav)
        return setForm({ kind: 'asset', initial: emptyDraft(crypto.randomUUID(), category, ownerId, market), editing: false })
      }
    }
  }

  return (
    <FormContext.Provider value={open}>
      {children}
      {form?.kind === 'asset' && (
        <AssetForm key={form.initial.id} initial={form.initial} editing={form.editing} onClose={close} />
      )}
      {form?.kind === 'schedule' && (
        <ScheduleForm key={form.initial.id} initial={form.initial} editing={form.editing} onClose={close} />
      )}
      {form?.kind === 'goal' && (
        <GoalForm key={form.initial.id} initial={form.initial} editing={form.editing} onClose={close} />
      )}
      {form?.kind === 'expense' && <SettingsForm onClose={close} />}
      {form?.kind === 'owners' && <OwnerEditor onClose={close} />}
    </FormContext.Provider>
  )
}
