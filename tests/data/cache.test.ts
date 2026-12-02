import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cache } from '../../src/data/cache'
import { DEMO } from '../../src/data/demoData'

beforeEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('cache', () => {
  it('keeps the last portfolio until cleared', () => {
    expect(cache.read()).toBeNull()
    cache.write(DEMO)
    expect(cache.read()).toEqual(DEMO)
    cache.clear()
    expect(cache.read()).toBeNull()
  })

  it.each([
    'not json',
    'null',
    '[]',
    '{}',
    JSON.stringify({ ...DEMO, assets: 'x' }),
    JSON.stringify({ ...DEMO, assets: [null] }),
    JSON.stringify({ ...DEMO, assets: [{ id: 'a' }] }),
    JSON.stringify({ ...DEMO, schedules: [{ id: 's', date: '2026-12-02', title: 't', ownerId: 'o' }] }),
    JSON.stringify({ ...DEMO, quotes: null }),
    JSON.stringify({ ...DEMO, fx: 'x' }),
    JSON.stringify({ ...DEMO, fetchedAt: 1 }),
  ])('reads corrupt data as nothing: %.40s', (raw) => {
    cache.write(DEMO)
    const key = localStorage.key(0)!
    localStorage.setItem(key, raw)
    expect(cache.read()).toBeNull()
  })

  it('tolerates a full or unavailable storage', () => {
    cache.write(DEMO)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => cache.write({ ...DEMO, fx: 1 })).not.toThrow()
    expect(cache.read()).toEqual(DEMO)
    for (const method of ['getItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError')
      })
    }
    expect(cache.read()).toBeNull()
    expect(() => cache.clear()).not.toThrow()
  })
})
