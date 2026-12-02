import { useEffect, useRef } from 'react'

/** 이보다 많이 가려지면 화면 키보드가 열린 것으로 본다. */
const KEYBOARD = 80
const GAP = 8

/**
 * 아이폰은 키보드가 열려도 화면 높이를 줄이지 않는다. 반환한 ref를 붙인 겹침 층을 보이는 영역에 맞추고,
 * 입력 중인 칸이 그 안의 `.body`에서 보이게 스크롤한다. visualViewport가 없으면 아무것도 하지 않는다.
 */
export function useKeyboardFit() {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const viewport = window.visualViewport
    const layer = ref.current
    if (!viewport || !layer) return

    const reveal = () => {
      const body = layer.querySelector<HTMLElement>('.body')
      const field = document.activeElement
      if (!body || !field || !body.contains(field)) return
      const area = body.getBoundingClientRect()
      const rect = field.getBoundingClientRect()
      if (rect.bottom > area.bottom - GAP) body.scrollTop += rect.bottom - area.bottom + GAP
      else if (rect.top < area.top + GAP) body.scrollTop -= area.top - rect.top + GAP
    }
    const place = () => {
      const covered = window.innerHeight - viewport.height > KEYBOARD
      layer.style.top = covered ? `${viewport.offsetTop}px` : ''
      layer.style.height = covered ? `${viewport.height}px` : ''
      layer.style.bottom = covered ? 'auto' : ''
    }
    const resize = () => {
      place()
      reveal()
    }

    place()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', place)
    layer.addEventListener('focusin', reveal)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', place)
      layer.removeEventListener('focusin', reveal)
    }
  }, [])

  return ref
}
