import { useCallback, useState, type ReactNode } from 'react'
import type { MetricId } from '../domain/metrics'
import type { Market } from '../domain/types'
import { FormContext, type FormRequest } from '../state/forms'
import { useStore, type Route } from '../state/store'
import { useToast } from '../ui/Toast'
import { AssetForm } from './AssetForm'
import { OwnerEditor } from './OwnerEditor'
import { draftOf, emptyDraft, type AssetDraft, type FormKind } from './validate'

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

type OpenForm = { kind: 'asset'; initial: AssetDraft; editing: boolean } | { kind: 'owners' }

/** 입력 창을 열고 닫는다. StoreProvider 안에서 화면을 감싼다. */
export function FormHost({ children }: { children: ReactNode }) {
  const { data, role, nav, scope } = useStore()
  const toast = useToast()
  const [form, setForm] = useState<OpenForm | null>(null)
  const close = useCallback(() => setForm(null), [])

  const open = (request: FormRequest) => {
    if (role !== 'editor') return
    const pending = () => toast('입력 기능은 준비 중입니다')
    switch (request.kind) {
      case 'owners':
        return setForm({ kind: 'owners' })
      case 'goal':
        return pending()
      case 'edit': {
        const items = request.target === 'loan' ? data.loans : data.assets
        const item = items.find((x) => x.id === request.id)
        if (item) setForm({ kind: 'asset', initial: draftOf(item), editing: true })
        return
      }
      case 'add': {
        // 일정 탭의 + 는 일정 추가다.
        if (!request.category && (nav.name === 'plan' || nav.name === 'event')) return pending()
        const { category, market } = request.category ? { category: request.category, market: request.market } : presetFor(nav)
        const ownerId = scope === 'all' ? (data.owners[0]?.id ?? '') : scope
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
      {form?.kind === 'owners' && <OwnerEditor onClose={close} />}
    </FormContext.Provider>
  )
}
