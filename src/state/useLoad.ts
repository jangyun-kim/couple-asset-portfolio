import { useEffect, useState } from 'react'
import { TRADE_FAILED, TradeError } from '../data/molit'

export type Loaded<T> = { state: 'loading' } | { state: 'done'; value: T } | { state: 'failed'; message: string }

/** key가 바뀌거나 다시 시도할 때마다 읽는다. 앞선 요청의 늦은 답은 버린다. */
export function useLoad<T>(key: string, load: () => Promise<T>): [Loaded<T>, retry: () => void] {
  const [attempt, setAttempt] = useState(0)
  const id = `${key}#${attempt}`
  const [answer, setAnswer] = useState<{ id: string; result: Loaded<T> } | null>(null)

  useEffect(() => {
    let stale = false
    const finish = (result: Loaded<T>) => !stale && setAnswer({ id, result })
    load().then(
      (value) => finish({ state: 'done', value }),
      (error: unknown) => finish({ state: 'failed', message: error instanceof TradeError ? error.message : TRADE_FAILED }),
    )
    return () => void (stale = true)
    // load는 key가 같으면 같은 것을 읽는다.
  }, [id])

  return [answer?.id === id ? answer.result : { state: 'loading' }, () => setAttempt((n) => n + 1)]
}
