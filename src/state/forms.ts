import { useCallback } from 'react'
import { useToast } from '../ui/Toast'

/** 화면이 여는 입력 창. `add`는 + 버튼이며 지금 화면(useStore().nav)에 맞는 창을 연다. */
export type FormRequest =
  | { kind: 'add' }
  | { kind: 'edit'; target: 'asset' | 'loan'; id: string }
  | { kind: 'goal' }
  | { kind: 'owners' }

/** 입력 창이 만들어지기 전의 자리 */
export function useOpenForm(): (request: FormRequest) => void {
  const toast = useToast()
  return useCallback(() => toast('입력 기능은 준비 중입니다'), [toast])
}
