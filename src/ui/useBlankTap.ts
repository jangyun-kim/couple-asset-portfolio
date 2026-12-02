import { useCallback, useEffect, useRef, type MouseEvent } from 'react'

const CONTENT =
  '.card,.list,.seg,.hd,.nav,.search,.mu,.swipe,.r,.tab,.plus,h1,h2,h3,p,button,a,input,select,textarea,label,svg,[data-no-blank]'

/** 카드·목록·버튼·링크·입력·글자가 아닌 빈 공간인지 판단한다. */
export function isBlank(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || target.closest(CONTENT)) return false
  return !Array.from(target.childNodes).some(
    (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
  )
}

// 열린 메뉴, 도넛 상세 카드, 빈 검색창은 `data-overlay`를 붙인다. 첫 터치는 그것만 닫는다.
const overlayOpen = () => document.querySelector('[data-overlay]') !== null

/** 반환한 함수를 화면 컨테이너의 onClick에 연결한다. 빈 공간 터치에서만 onBlank를 부른다. */
export function useBlankTap(onBlank: () => void): (e: MouseEvent<Element>) => void {
  const openAtTouch = useRef(false)

  useEffect(() => {
    // 터치가 닿는 순간을 기록한다. click 전에 닫히는 겹침 요소도 놓치지 않는다.
    const record = () => {
      openAtTouch.current = overlayOpen()
    }
    window.addEventListener('pointerdown', record, true)
    return () => window.removeEventListener('pointerdown', record, true)
  }, [])

  return useCallback(
    (e: MouseEvent<Element>) => {
      const wasOpen = openAtTouch.current || overlayOpen()
      openAtTouch.current = false
      // 포털(입력 창, 메뉴)에서 올라온 이벤트는 이 화면의 터치가 아니다.
      if (wasOpen || !(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return
      if (isBlank(e.target)) onBlank()
    },
    [onBlank],
  )
}
