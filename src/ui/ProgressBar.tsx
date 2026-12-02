import { useState } from 'react'
import { createPortal } from 'react-dom'

/** 화면 맨 위의 진행 막대. 진행 중에는 늘어나고, 끝나면 가득 찬 뒤 사라진다. */
export function ProgressBar({ active }: { active: boolean }) {
  const [used, setUsed] = useState(active)
  if (active && !used) setUsed(true)
  if (!used) return null

  return createPortal(
    <div
      className={active ? 'prog run' : 'prog done'}
      role="progressbar"
      aria-label="진행 중"
      aria-hidden={!active}
    />,
    document.body,
  )
}
