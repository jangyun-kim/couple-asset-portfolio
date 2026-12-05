import { createContext, useContext } from 'react'
import type { Category, Market } from '../domain/types'

/**
 * 화면이 여는 입력 창.
 * `add`는 category를 주면 그 종류(주식은 market까지)를 미리 고른 자산 추가이고,
 * 없으면 + 버튼처럼 지금 화면(useStore().nav)에 맞는 창을 연다.
 * 홈이나 종류 화면에서 자산을 추가해 저장하면 그 종류의 화면으로 가고, 그 밖에서는 보던 화면에 머문다.
 * `goal`은 id가 있으면 그 목표 수정, 없으면 목표 추가다.
 * `movein`은 id의 분양을 매매 값으로 채운 수정 창이다.
 * `schedule`은 id의 일정 수정이고, `expense`는 월 생활비 수정이다.
 * `menu`는 설정 창(보기 전용도 연다), `name`은 로그인한 계정의 이름 정하기다.
 */
export type FormRequest =
  | { kind: 'add'; category?: Category | 'loan'; market?: Market }
  | { kind: 'edit'; target: 'asset' | 'loan'; id: string }
  | { kind: 'movein'; id: string }
  | { kind: 'schedule'; id: string }
  | { kind: 'expense' }
  | { kind: 'goal'; id?: string }
  | { kind: 'owners' }
  | { kind: 'menu' }
  | { kind: 'name' }

export const FormContext = createContext<((request: FormRequest) => void) | null>(null)

export function useOpenForm(): (request: FormRequest) => void {
  const open = useContext(FormContext)
  if (!open) throw new Error('FormHost가 필요합니다')
  return open
}
