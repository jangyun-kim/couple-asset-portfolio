import { useEffect } from 'react'

const PRESSABLE = 'button, a.del, [data-press]'

/**
 * 누르고 있는 동안 대상에 `data-pressed`를 붙인다. 앱 루트에서 한 번만 부른다.
 * 버튼은 자동으로 대상이 되고, 그 밖의 요소는 `data-press`를 붙인다.
 * 스크롤이 시작되면 브라우저가 pointercancel을 보내 누름 상태가 풀린다.
 */
export function usePress(): void {
  useEffect(() => {
    let held: Element | null = null
    const release = () => {
      held?.removeAttribute('data-pressed')
      held = null
    }
    const press = (e: PointerEvent) => {
      release()
      const target = e.target instanceof Element ? e.target.closest(PRESSABLE) : null
      if (!target || target.matches(':disabled')) return
      held = target
      target.setAttribute('data-pressed', '')
    }
    document.addEventListener('pointerdown', press, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    return () => {
      release()
      document.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
    }
  }, [])
}
