import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { MetricId } from '../domain/metrics'
import type { Market } from '../domain/types'
import { FormContext, type FormRequest } from '../state/forms'
import { nameLater } from '../state/me'
import { useStore, type Route } from '../state/store'
import { AssetForm } from './AssetForm'
import { GoalForm } from './GoalForm'
import { MenuSheet } from './MenuSheet'
import { NameSheet } from './NameSheet'
import { OwnerEditor } from './OwnerEditor'
import { ScheduleForm } from './ScheduleForm'
import { SettingsForm } from './SettingsForm'
import {
  draftOf,
  emptyDraft,
  emptyGoal,
  emptySchedule,
  goalDraftOf,
  moveIn,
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
  | { kind: 'asset'; initial: AssetDraft; start?: AssetDraft; editing: boolean }
  | { kind: 'schedule'; initial: ScheduleDraft; editing: boolean }
  | { kind: 'goal'; initial: GoalDraft; editing: boolean }
  | { kind: 'owners' }
  | { kind: 'expense' }
  | { kind: 'menu' }
  | { kind: 'name' }

/** 입력 창을 열고 닫는다. StoreProvider 안에서 화면을 감싼다. */
export function FormHost({ children }: { children: ReactNode }) {
  const { data, today, role, nav, scope, account, email, myOwner, stale } = useStore()
  const [form, setForm] = useState<OpenForm | null>(null)
  const close = useCallback(() => setForm(null), [])

  /** 이름을 물을지 이미 정한 계정. 한 번 정하면 이 화면에서는 다시 띄우지 않는다. */
  const asked = useRef<string>(undefined)
  const mine = myOwner !== undefined

  // 새로 불러온 시트에 내 명의가 없으면 이름을 묻는다. 열린 창이 있으면 닫힐 때까지 기다린다.
  useEffect(() => {
    if (!account || !email || stale || asked.current === email) return
    if (!mine && !nameLater.read(account.sheetId)) {
      if (role !== 'editor' || form) return
      setForm({ kind: 'name' })
    }
    asked.current = email
  }, [account, email, stale, mine, role, form])

  const open = (request: FormRequest) => {
    if (request.kind === 'menu') return setForm({ kind: 'menu' })
    if (role !== 'editor') return
    const ownerId = scope === 'all' ? (data.owners[0]?.id ?? '') : scope
    switch (request.kind) {
      case 'owners':
      case 'expense':
      case 'name':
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
      case 'movein': {
        const asset = data.assets.find((a) => a.id === request.id)
        if (!asset) return
        const initial = draftOf(asset)
        setForm({ kind: 'asset', initial, start: moveIn(initial, today), editing: true })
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
        <AssetForm key={form.initial.id} initial={form.initial} start={form.start} editing={form.editing} onClose={close} />
      )}
      {form?.kind === 'schedule' && (
        <ScheduleForm key={form.initial.id} initial={form.initial} editing={form.editing} onClose={close} />
      )}
      {form?.kind === 'goal' && (
        <GoalForm key={form.initial.id} initial={form.initial} editing={form.editing} onClose={close} />
      )}
      {form?.kind === 'expense' && <SettingsForm onClose={close} />}
      {form?.kind === 'owners' && <OwnerEditor onClose={close} />}
      {form?.kind === 'menu' && <MenuSheet onClose={close} />}
      {form?.kind === 'name' && <NameSheet onClose={close} />}
    </FormContext.Provider>
  )
}
