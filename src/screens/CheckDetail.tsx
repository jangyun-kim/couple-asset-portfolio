import { useEffect } from 'react'
import { metrics, type MetricId } from '../domain/metrics'
import { useOpenForm } from '../state/forms'
import { useStore } from '../state/store'
import { useMetricView } from './metricView'
import { BackNav, ItemList, MetricBar, OwnerBar, UnpricedNotice } from './parts'

export function CheckDetail({ id }: { id: MetricId }) {
  const { data, scope, role, back } = useStore()
  const openForm = useOpenForm()
  const describe = useMetricView()
  const metric = metrics(data, scope).find((m) => m.id === id)
  const missing = !metric

  // 비상자금은 전체 보기에만 있다. 명의를 고르면 목록으로 돌아간다.
  useEffect(() => {
    if (missing) back()
  }, [missing, back])

  if (!metric) return null
  const view = describe(metric)

  return (
    <>
      <BackNav />
      <h1>{view.name}</h1>
      <OwnerBar />
      <UnpricedNotice className="mu hint" />
      <div className="card">
        <div className="big">{view.value}</div>
        <div className="mu">{view.sub}</div>
        <MetricBar width={view.width} color={view.color} />
      </div>
      <h2 className="hd">계산</h2>
      <div className="card calc">
        {view.rows.map(([label, value], i) => (
          <div className="kv" key={i}>
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {id === 'emergency' && role === 'editor' && (
        <button type="button" className="del blue" onClick={() => openForm({ kind: 'expense' })}>
          월 생활비 수정
        </button>
      )}
      <h2 className="hd">포함된 항목</h2>
      <ItemList ids={metric.itemIds} empty="해당 항목이 없습니다" />
      <p className="mu hint">{view.note}</p>
    </>
  )
}
