import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cache } from '../../src/data/cache'
import { DEMO } from '../../src/data/demoData'

beforeEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('cache', () => {
  it('keeps the last portfolio until cleared', () => {
    expect(cache.read('sheet')).toBeNull()
    cache.write('sheet', DEMO)
    expect(cache.read('sheet')).toEqual(DEMO)
    cache.clear()
    expect(cache.read('sheet')).toBeNull()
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
    cache.write('sheet', DEMO)
    const key = localStorage.key(0)!
    localStorage.setItem(key, raw === 'not json' ? raw : `{"sheetId":"sheet","data":${raw}}`)
    expect(cache.read('sheet')).toBeNull()
  })

  it('shows nothing for another sheet', () => {
    cache.write('sheet', DEMO)
    expect(cache.read('other')).toBeNull()
  })

  it('ignores a write from before the last clear', () => {
    const since = cache.epoch()
    cache.clear()
    cache.write('sheet', DEMO, since)
    expect(cache.read('sheet')).toBeNull()
    cache.write('sheet', DEMO, cache.epoch())
    expect(cache.read('sheet')).toEqual(DEMO)
  })

  it('tolerates a full or unavailable storage', () => {
    cache.write('sheet', DEMO)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(() => cache.write('sheet', { ...DEMO, fx: 1 })).not.toThrow()
    expect(cache.read('sheet')).toEqual(DEMO)
    for (const method of ['getItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError')
      })
    }
    expect(cache.read('sheet')).toBeNull()
    expect(() => cache.clear()).not.toThrow()
  })
})
