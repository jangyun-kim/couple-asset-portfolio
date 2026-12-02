import { metrics } from '../domain/metrics'
import { useStore } from '../state/store'
import { useMetricView } from './metricView'
import { MetricBar, OwnerBar, UnpricedNotice } from './parts'

export function Check() {
  const { data, scope, go } = useStore()
  const describe = useMetricView()

  return (
    <>
      <div className="nav" />
      <h1>재무 점검</h1>
      <OwnerBar />
      <UnpricedNotice className="mu hint" />
      {metrics(data, scope).map((metric) => {
        const view = describe(metric)
        return (
          <button type="button" className="card metric" key={metric.id} onClick={() => go({ name: 'metric', id: metric.id })}>
            <span className="between">
              <b>{view.name}</b>
              <b>
                {view.value}{' '}
                <span className="chev" aria-hidden="true">
                  ›
                </span>
              </b>
            </span>
            <MetricBar width={view.width} color={view.color} />
            <span className="mu">{view.sub}</span>
          </button>
        )
      })}
    </>
  )
}
