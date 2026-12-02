import { useEffect, useRef } from 'react'

const HIDE_MS = 800

const px = (value: string) => parseFloat(value) || 0

/** 앱 루트에 하나 둔다. 세로로 스크롤하는 동안만 얇은 막대를 보여준다. */
export function ScrollIndicator() {
  const bar = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = bar.current!
    let timer: ReturnType<typeof setTimeout>
    const hide = () => el.classList.remove('show')

    const onScroll = (e: Event) => {
      const page = e.target === document
      const area = page ? document.scrollingElement : e.target
      if (!(area instanceof Element)) return
      const range = area.scrollHeight - area.clientHeight
      if (range < 4) return

      const rect = page ? { top: 0, right: window.innerWidth } : area.getBoundingClientRect()
      // 전체 화면은 안쪽 여백(안전 영역, 탭 바)을 피해서 그린다.
      const main = page || area.classList.contains('screen')
      const style = getComputedStyle(area)
      const top = main ? Math.max(14, px(style.paddingTop) + 4) : 14
      const bottom = main ? Math.max(14, px(style.paddingBottom) - 16) : 14
      const track = Math.max(0, area.clientHeight - top - bottom)
      const height = Math.min(track, Math.max(28, (track * area.clientHeight) / area.scrollHeight))
      const position = Math.min(1, Math.max(0, area.scrollTop / range))

      el.style.height = `${height}px`
      el.style.top = `${rect.top + top + (track - height) * position}px`
      el.style.left = `${rect.right - (main ? 6 : 7)}px`
      el.classList.add('show')
      clearTimeout(timer)
      timer = setTimeout(hide, HIDE_MS)
    }

    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('click', hide, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('click', hide, true)
    }
  }, [])

  return <div className="sbar" ref={bar} aria-hidden="true" />
}
