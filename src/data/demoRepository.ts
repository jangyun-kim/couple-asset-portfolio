import { localToday } from '../domain/format'
import { applyMutation } from '../domain/mutations'
import type { Portfolio } from '../domain/types'
import { DEMO } from './demoData'
import { shiftDemoDates } from './demoDates'
import type { Repository } from './repository'
import { findTicker } from './tickers'

/** 체험용 저장소. 메모리에만 두므로 새로고침하면 처음 값으로 돌아간다. today는 YYYY-MM-DD. */
export function createDemoRepository(seed: Portfolio = DEMO, today: string = localToday()): Repository {
  let state = structuredClone(shiftDemoDates(seed, today))
  const snapshot = (): Portfolio => ({ ...structuredClone(state), fetchedAt: new Date().toISOString() })
  return {
    role: async () => 'editor',
    load: async () => snapshot(),
    apply: async (m) => {
      state = applyMutation(state, m)
      return snapshot()
    },
    // 데모 시세에 있는 종목은 그 값을, 목록에만 있는 종목은 이름을 알려준다.
    lookupQuote: async (market, ticker) => {
      const wanted = ticker.trim().toUpperCase()
      const held = state.assets.find(
        (a) => a.category === 'stock' && a.market === market && a.ticker === wanted && state.quotes[a.id] !== undefined,
      )
      return held
        ? { price: state.quotes[held.id]!, name: state.quoteNames[held.id] ?? null }
        : { price: null, name: findTicker(market, wanted)?.name ?? null }
    },
  }
}
