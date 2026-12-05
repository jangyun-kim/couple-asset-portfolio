import { describe, expect, it, vi } from 'vitest'
import { DEMO } from '../../../src/data/demoData'
import { BatchRejectedError, createGoogleApi } from '../../../src/data/google/api'
import { acquireLock, LOCK_RETRY_MS, LOCK_STALE_MS, LOCK_TAB } from '../../../src/data/google/lock'
import { BusyError, PermissionError, RequestError } from '../../../src/data/repository'
import { RuleError } from '../../../src/domain/mutations'
import { fakeGoogle, fakeTokens, LOCK, SHEET_ID } from './fakeGoogle'

function setup(now = 1_000_000) {
  const google = fakeGoogle(DEMO)
  const api = createGoogleApi(SHEET_ID, fakeTokens(), google.fetchFn)
  const wait = vi.fn(async (_ms: number) => {})
  const deps = { now: () => now, wait, retries: LOCK_RETRY_MS }
  return { google, api, wait, deps }
}

/** 다른 기기가 at에 잡은 잠금 */
function heldBy(google: ReturnType<typeof fakeGoogle>, at: unknown) {
  google.sheet[LOCK] = [[at]]
  return google.grid(LOCK)!.sheetId
}

describe('acquireLock', () => {
  it('uses the agreed values', () => {
    expect(LOCK_TAB).toBe('app_lock')
    expect(LOCK_STALE_MS).toBe(60_000)
    expect(LOCK_RETRY_MS).toEqual([700, 1500, 3000])
  })

  it('adds a hidden lock tab holding the time in one request, and release removes it', async () => {
    const { google, api, deps } = setup(1_234)
    const lock = await acquireLock(api, deps)
    const [requests] = google.batches()
    expect(requests).toHaveLength(2)
    const { addSheet, updateCells } = { ...requests![0], ...requests![1] }
    expect(addSheet.properties).toMatchObject({ title: 'app_lock', hidden: true, sheetId: lock.sheetId })
    expect(Number.isInteger(lock.sheetId) && lock.sheetId > 0 && lock.sheetId <= 0x7fffffff).toBe(true)
    expect(updateCells).toEqual({
      start: { sheetId: lock.sheetId, rowIndex: 0, columnIndex: 0 },
      rows: [{ values: [{ userEnteredValue: { numberValue: 1_234 } }] }],
      fields: 'userEnteredValue',
    })
    expect(google.hiddenTabs()).toContain(LOCK)
    expect(google.lock()).toEqual([[1_234]])

    await lock.release()
    expect(google.batches().at(-1)).toEqual([{ deleteSheet: { sheetId: lock.sheetId } }])
    expect(google.lock()).toBeUndefined()
  })

  it('waits for a lock someone else holds and then gives up as busy', async () => {
    const { google, api, wait, deps } = setup(100_000)
    heldBy(google, 100_000 - 59_000)
    const error = await acquireLock(api, deps).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(BusyError)
    expect(error).toBeInstanceOf(RuleError)
    expect((error as Error).message).toBe('다른 사람이 저장하는 중이에요. 잠시 후 다시 눌러 주세요.')
    expect(wait.mock.calls.map(([ms]) => ms)).toEqual([700, 1500, 3000])
    expect(google.lock()).toEqual([[41_000]])
  })

  it('waits for a held lock with a chart tab in the sheet', async () => {
    const { google, api, wait, deps } = setup()
    google.addObjectSheet('차트')
    heldBy(google, 1_000_000)
    await expect(acquireLock(api, deps)).rejects.toBeInstanceOf(BusyError)
    expect(wait).toHaveBeenCalledTimes(3)
  })

  it('gets the lock once the other device lets it go', async () => {
    const { google, api, deps } = setup()
    heldBy(google, 1_000_000)
    deps.wait.mockImplementationOnce(async () => {
      delete google.sheet[LOCK]
    })
    const lock = await acquireLock(api, deps)
    expect(google.grid(LOCK)!.sheetId).toBe(lock.sheetId)
  })

  it('does not wait without retries', async () => {
    const { google, api, wait, deps } = setup()
    heldBy(google, 1_000_000)
    await expect(acquireLock(api, { ...deps, retries: [] })).rejects.toBeInstanceOf(BusyError)
    expect(wait).not.toHaveBeenCalled()
  })

  it.each([
    ['older than a minute', 1_000_000 - 61_000],
    ['not a number', '지금'],
    ['empty', ''],
  ])('takes over a left-over lock that is %s in one request', async (_, at) => {
    const { google, api, wait, deps } = setup()
    const old = heldBy(google, at)
    const lock = await acquireLock(api, deps)
    expect(wait).not.toHaveBeenCalled()
    const takeover = google.batches().at(-1)!
    expect(takeover[0]).toEqual({ deleteSheet: { sheetId: old } })
    expect(takeover[1].addSheet.properties).toMatchObject({ title: LOCK, hidden: true, sheetId: lock.sheetId })
    expect(takeover[2].updateCells.start.sheetId).toBe(lock.sheetId)
    expect(lock.sheetId).not.toBe(old)
    expect(google.lock()).toEqual([[1_000_000]])
  })

  it('does not take over a lock that was replaced after it was looked up', async () => {
    const { google, api, deps } = setup()
    const old = heldBy(google, 0)
    // 낡은 잠금을 본 뒤 다른 기기가 먼저 넘겨받았다.
    google.state.before.read = async () => {
      delete google.sheet[LOCK]
      google.grid(LOCK)
      google.sheet[LOCK] = [[0]]
      expect(google.grid(LOCK)!.sheetId).not.toBe(old)
    }
    const fresh = () => {
      google.sheet[LOCK] = [[1_000_000]]
    }
    deps.wait.mockImplementation(async () => fresh())
    await expect(acquireLock(api, deps)).rejects.toBeInstanceOf(BusyError)
    expect(google.lock()).toEqual([[1_000_000]])
  })

  it('tries once more when the request fails without a lock tab, then reports the failure', async () => {
    const { google, api, wait, deps } = setup()
    google.state.fail.lock = 400
    const error = await acquireLock(api, deps).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(BatchRejectedError)
    expect(error).toBeInstanceOf(RequestError)
    expect(google.batches()).toHaveLength(2)
    expect(wait).not.toHaveBeenCalled()
  })

  it('does not retry a refused request and sends nothing more', async () => {
    const { google, api, deps } = setup()
    google.state.fail.lock = 403
    await expect(acquireLock(api, deps)).rejects.toBeInstanceOf(PermissionError)
    expect(google.batches()).toHaveLength(1)
  })

  it.each([
    [500, RequestError],
    ['offline', RequestError],
    ['garbage', RequestError],
  ] as const)('does not retry an unknown result (%s) but removes the tab it may have added', async (reply, type) => {
    const { google, api, deps } = setup()
    google.state.fail.lock = reply
    await expect(acquireLock(api, deps)).rejects.toBeInstanceOf(type)
    const [lockRequest, cleanup] = google.batches()
    expect(google.batches()).toHaveLength(2)
    expect(cleanup).toEqual([{ deleteSheet: { sheetId: lockRequest![0].addSheet.properties.sheetId } }])
  })

  /** 요청은 시트에 적용됐지만 응답을 받지 못한 것처럼 보내는 fetch */
  function losingAnswer(google: ReturnType<typeof fakeGoogle>, lost: (requests: { addSheet?: unknown; deleteSheet?: unknown }[]) => boolean) {
    let once = false
    return (async (input: string | URL | Request, init?: RequestInit) => {
      const response = await google.fetchFn(input, init)
      const requests = typeof init?.body === 'string' ? (JSON.parse(init.body).requests ?? []) : []
      if (!once && lost(requests)) {
        once = true
        throw new TypeError('Failed to fetch')
      }
      return response
    }) as typeof fetch
  }

  it('removes its lock when the lock request was applied but the answer was lost', async () => {
    const { google, deps } = setup()
    const api = createGoogleApi(SHEET_ID, fakeTokens(), losingAnswer(google, (r) => r.some((x) => x.addSheet)))
    await expect(acquireLock(api, deps)).rejects.toBeInstanceOf(RequestError)
    expect(google.lock()).toBeUndefined()
  })

  it('removes its lock when the takeover was applied but the answer was lost', async () => {
    const { google, deps } = setup()
    heldBy(google, 0)
    const api = createGoogleApi(SHEET_ID, fakeTokens(), losingAnswer(google, (r) => r.some((x) => x.deleteSheet) && r.some((x) => x.addSheet)))
    await expect(acquireLock(api, deps)).rejects.toBeInstanceOf(RequestError)
    expect(google.lock()).toBeUndefined()
  })

  it('never removes the fresh lock of someone else after an unknown takeover', async () => {
    const { google, deps } = setup()
    heldBy(google, 0)
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const requests: { addSheet?: unknown; deleteSheet?: unknown }[] =
        typeof init?.body === 'string' ? (JSON.parse(init.body).requests ?? []) : []
      if (requests.some((x) => x.deleteSheet) && requests.some((x) => x.addSheet)) {
        // 넘겨받기 직전에 다른 기기가 새로 잠갔고, 넘겨받기 요청의 결과는 알 수 없다.
        delete google.sheet[LOCK]
        google.grid(LOCK)
        google.sheet[LOCK] = [[1_000_000]]
        throw new TypeError('Failed to fetch')
      }
      return google.fetchFn(input, init)
    }) as typeof fetch
    const api = createGoogleApi(SHEET_ID, fakeTokens(), fetchFn)
    await expect(acquireLock(api, deps)).rejects.toBeInstanceOf(RequestError)
    expect(google.lock()).toEqual([[1_000_000]])
    expect(google.batches().at(-1)).toHaveLength(1)
    expect(google.batches().at(-1)![0]).toHaveProperty('deleteSheet')
  })

  it.each([
    ['more than a minute ahead', 1_000_000 + 61_000, true],
    ['a little ahead', 1_000_000 + 30_000, false],
  ])('treats a lock dated %s as stale: %s', async (_, at, stale) => {
    const { google, api, deps } = setup()
    heldBy(google, at)
    if (stale) {
      const lock = await acquireLock(api, deps)
      expect(google.grid(LOCK)!.sheetId).toBe(lock.sheetId)
      expect(google.lock()).toEqual([[1_000_000]])
    } else {
      await expect(acquireLock(api, deps)).rejects.toBeInstanceOf(BusyError)
      expect(google.lock()).toEqual([[at]])
    }
  })

  it('ignores a failed release', async () => {
    const { google, api, deps } = setup()
    const lock = await acquireLock(api, deps)
    google.state.fail.release = 'offline'
    await expect(lock.release()).resolves.toBeUndefined()
  })
})
