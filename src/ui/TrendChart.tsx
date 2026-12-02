export type TrendChartProps = {
  /** 오래된 달부터. month는 YYYY-MM */
  points: readonly { month: string; net: number }[]
}

const LEFT = 6
const RIGHT = 314
const TOP = 10
/** 가장 낮은 달도 아래에 면이 보이도록 바닥(105)보다 위에 둔다. */
const BOTTOM = 90

const monthLabel = (month: string) => `${Number(month.slice(5))}월`

/** 순자산 추이 선 그래프. 금액 숫자는 그리지 않는다. */
export function TrendChart({ points }: TrendChartProps) {
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last) return null

  const several = points.length > 1
  const values = points.map((p) => p.net)
  const low = Math.min(...values)
  const range = Math.max(...values) - low
  const xy = points.map((p, i): [number, number] => [
    several ? LEFT + (i * (RIGHT - LEFT)) / (points.length - 1) : RIGHT,
    range > 0 ? BOTTOM - ((p.net - low) / range) * (BOTTOM - TOP) : (TOP + BOTTOM) / 2,
  ])
  const line = xy.map((p) => p.join(',')).join(' ')
  const [endX, endY] = xy[xy.length - 1]!

  return (
    <>
      <svg
        className="trend"
        viewBox="0 0 320 120"
        role="img"
        aria-label={`순자산 추이 ${monthLabel(first.month)}부터 ${monthLabel(last.month)}까지`}
      >
        {several && (
          <>
            <polygon points={`${LEFT},105 ${line} ${RIGHT},105`} fill="var(--blue)" opacity=".12" />
            <polyline points={line} fill="none" stroke="var(--blue)" strokeWidth="2.5" strokeLinejoin="round" />
            <text x={LEFT} y="118" fontSize="10" fill="var(--mu)">
              {monthLabel(first.month)}
            </text>
          </>
        )}
        <circle cx={endX} cy={endY} r="4" fill="var(--blue)" />
        <text x={RIGHT} y="118" fontSize="10" fill="var(--mu)" textAnchor="end">
          {monthLabel(last.month)}
        </text>
      </svg>
      {!several && <div className="mu">월별 기록이 쌓이면 추이가 보입니다</div>}
    </>
  )
}
