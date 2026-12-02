import type { ReactNode } from 'react'

export function List({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className ? `list ${className}` : 'list'}>{children}</div>
}

/** 행 앞의 색 아이콘 */
export function RowIcon({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="ic" style={{ background: color }} aria-hidden="true">
      {children}
    </span>
  )
}

export type RowProps = {
  lead?: ReactNode
  title: ReactNode
  sub?: ReactNode
  value?: ReactNode
  valueSub?: ReactNode
  /** 기본값은 onClick이 있으면 표시 */
  chevron?: boolean
  /** 있으면 행 전체가 버튼이 된다. */
  onClick?: () => void
}

export function Row({ lead, title, sub, value, valueSub, onClick, chevron = !!onClick }: RowProps) {
  const content = (
    <>
      {lead}
      <span className="g">
        <span>{title}</span>
        {sub != null && <span className="mu">{sub}</span>}
      </span>
      {(value != null || valueSub != null) && (
        <span className="e">
          <span>{value}</span>
          {valueSub != null && <span className="mu">{valueSub}</span>}
        </span>
      )}
      {chevron && (
        <span className="chev" aria-hidden="true">
          ›
        </span>
      )}
    </>
  )
  return onClick ? (
    <button type="button" className="r" onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className="r">{content}</div>
  )
}
