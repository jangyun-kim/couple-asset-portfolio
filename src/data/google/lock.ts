/**
 * 시트 안의 잠금. 저장하는 동안 숨긴 탭 app_lock이 있고, A1에 잠근 때(ms)가 있다.
 *
 * spreadsheets.batchUpdate는 요청 전체가 적용되거나 아무것도 적용되지 않으며, 같은 제목의 탭을 더하면 실패한다(400).
 * 그래서 탭 추가와 A1 쓰기를 한 요청으로 보내 잠그고, 탭을 지워 푼다. 탭의 sheetId는 잠글 때마다 무작위라
 * 남의 잠금을 지우거나 쓰려는 요청은 그 sheetId가 없어 실패한다.
 * 저장 도중 앱이 닫혀 남은 잠금은 LOCK_STALE_MS가 지나면 낡은 탭 지우기와 새 탭 추가를 한 요청으로 넘겨받는다.
 */
import { BusyError } from '../repository'
import { BatchRejectedError, type GoogleApi } from './api'

export const LOCK_TAB = 'app_lock'

/** 이보다 오래된 잠금은 저장 도중 닫힌 앱이 남긴 것으로 본다(ms). */
export const LOCK_STALE_MS = 60_000

/** 남이 잠갔을 때 다시 시도하기 전에 쉬는 시간(ms) */
export const LOCK_RETRY_MS = [700, 1500, 3000] as const

export interface LockDeps {
  now(): number
  wait(ms: number): Promise<void>
  retries: readonly number[]
}

export interface Lock {
  sheetId: number
  /** 잠금 탭을 지운다. 실패는 무시한다(남은 잠금은 낡으면 넘겨받는다). */
  release(): Promise<void>
}

type LockApi = Pick<GoogleApi, 'batch' | 'sheets' | 'readRange'>

/** 양의 int32 */
const randomSheetId = () => 1 + Math.floor(Math.random() * 0x7ffffffe)

/** 숨긴 잠금 탭을 더하고 A1에 지금 시각을 쓰는 요청 */
function lockRequests(sheetId: number, now: number): object[] {
  return [
    { addSheet: { properties: { sheetId, title: LOCK_TAB, hidden: true } } },
    {
      updateCells: {
        start: { sheetId, rowIndex: 0, columnIndex: 0 },
        rows: [{ values: [{ userEnteredValue: { numberValue: now } }] }],
        fields: 'userEnteredValue',
      },
    },
  ]
}

/** 잠금 탭을 지우는 요청. 저장은 데이터 쓰기와 같은 요청에 넣어 잠금을 빼앗겼으면 쓰기도 실패하게 한다. */
export const releaseRequest = (sheetId: number): object => ({ deleteSheet: { sheetId } })

/** 잠금을 얻을 때까지 시도한다. 남이 잠그고 있으면 retries만큼 쉬며 다시 하고, 그래도면 BusyError. */
export async function acquireLock(api: LockApi, deps: LockDeps): Promise<Lock> {
  const held = (sheetId: number): Lock => ({
    sheetId,
    release: () => api.batch([releaseRequest(sheetId)]).catch(() => {}),
  })

  /** 낡은 잠금을 지우고 새로 잠그는 한 요청. 그사이 잠금이 바뀌었으면(400) false. */
  const takeOver = async (stale: number, sheetId: number) => {
    try {
      await api.batch([releaseRequest(stale), ...lockRequests(sheetId, deps.now())])
      return true
    } catch (error) {
      if (error instanceof BatchRejectedError) return false
      throw error
    }
  }

  let missingOnce = false
  for (let retry = 0; ; ) {
    const sheetId = randomSheetId()
    let rejection: unknown
    try {
      await api.batch(lockRequests(sheetId, deps.now()))
      return held(sheetId)
    } catch (error) {
      if (!(error instanceof BatchRejectedError)) throw error
      rejection = error
    }

    // sheetId를 먼저 알아낸 뒤 A1을 읽는다. 그사이 잠금이 바뀌었으면 넘겨받기의 탭 지우기가 실패한다.
    const lock = (await api.sheets()).find((s) => s.title === LOCK_TAB)
    if (!lock) {
      // 잠금 탭이 없는데 거절됐다: 그사이 풀렸거나 sheetId가 겹쳤다. 한 번만 더 해 본다.
      if (missingOnce) throw rejection
      missingOnce = true
      continue
    }
    const rows = await api.readRange(`${LOCK_TAB}!A1`)
    if (rows !== null) {
      const at = rows[0]?.[0]
      const stale = typeof at !== 'number' || !Number.isFinite(at) || deps.now() - at > LOCK_STALE_MS
      if (stale) {
        const taken = randomSheetId()
        if (await takeOver(lock.sheetId, taken)) return held(taken)
      }
    }

    const delay = deps.retries[retry++]
    if (delay === undefined) throw new BusyError()
    await deps.wait(delay)
  }
}
