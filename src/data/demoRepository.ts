import { localToday } from '../domain/format'
import { applyMutation } from '../domain/mutations'
import type { Portfolio } from '../domain/types'
import { DEMO } from './demoData'
import { shiftDemoDates } from './demoDates'
import type { Repository } from './repository'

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
  }
}
