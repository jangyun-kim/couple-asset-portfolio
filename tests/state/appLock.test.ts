// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appLock } from '../../src/state/appLock'

const KEY = 'fund.lock'
const PIN = '135790'
const BAD = '000000'

let now = 1_000_000
beforeEach(() => {
  localStorage.clear()
  now = 1_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => vi.restoreAllMocks())

const miss = async (times: number) => {
  for (let i = 0; i < times; i++) {
    now += appLock.waitMs()
    expect(await appLock.check(BAD)).toBe('wrong')
  }
}

describe('appLock', () => {
  it('is off until a pin is set and never stores the pin', async () => {
    expect(appLock.state()).toBe('off')
    expect(await appLock.set(PIN)).toBe(true)
    expect(appLock.state()).toBe('on')
    expect(localStorage.getItem(KEY)).not.toContain(PIN)
  })

  it('accepts only the pin that was set', async () => {
    await appLock.set(PIN)
    expect(await appLock.check(BAD)).toBe('wrong')
    expect(await appLock.check(PIN)).toBe('ok')
  })

  it('refuses anything but six digits', async () => {
    for (const pin of ['12345', '1234567', '12345a', '']) expect(await appLock.set(pin)).toBe(false)
    expect(appLock.state()).toBe('off')
  })

  it('waits after the fifth wrong pin and doubles up to five minutes', async () => {
    await appLock.set(PIN)
    await miss(4)
    expect(appLock.waitMs()).toBe(0)
    await miss(1)
    expect(appLock.waitMs()).toBe(30_000)
    await miss(1)
    expect(appLock.waitMs()).toBe(60_000)
    await miss(5)
    expect(appLock.waitMs()).toBe(300_000)
  })

  it('does not even check the right pin while waiting, also after reading the record again', async () => {
    await appLock.set(PIN)
    await miss(5)
    now += 29_000
    expect(appLock.waitMs()).toBe(1_000)
    expect(await appLock.check(PIN)).toBe('wait')
    now += 1_000
    expect(await appLock.check(PIN)).toBe('ok')
    await miss(4)
    expect(appLock.waitMs()).toBe(0)
  })

  it('starts the owed wait over when the clock moves back, instead of waiting out the difference', async () => {
    await appLock.set(PIN)
    await miss(5)
    now -= 3_600_000
    expect(appLock.waitMs()).toBe(30_000)
    now += 30_000
    expect(appLock.waitMs()).toBe(0)
    expect(await appLock.check(PIN)).toBe('ok')
  })

  it('does the same when the clock moves back and the pin is checked first', async () => {
    await appLock.set(PIN)
    await miss(5)
    now -= 3_600_000
    expect(await appLock.check(PIN)).toBe('wait')
    now += 30_000
    expect(await appLock.check(PIN)).toBe('ok')
  })

  it('counts both of two wrong pins entered at once', async () => {
    await appLock.set(PIN)
    await Promise.all([appLock.check(BAD), appLock.check(BAD)])
    expect(JSON.parse(localStorage.getItem(KEY)!).fails).toBe(2)
  })

  it.each(['{', 'null', '{"salt":"a"}', '{"salt":"zz","hash":"ab","fails":0,"until":0}'])('treats %s as broken', async (raw) => {
    localStorage.setItem(KEY, raw)
    expect(appLock.state()).toBe('broken')
    expect(await appLock.check(PIN)).toBe('unavailable')
  })

  it('reports that it could not turn on when the device cannot store', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    expect(await appLock.set(PIN)).toBe(false)
    expect(appLock.state()).toBe('off')
  })

  it('cannot check without Web Crypto', async () => {
    await appLock.set(PIN)
    vi.spyOn(crypto.subtle, 'importKey').mockRejectedValue(new Error('no crypto'))
    expect(await appLock.check(PIN)).toBe('unavailable')
  })

  it('clear turns it off', async () => {
    await appLock.set(PIN)
    appLock.clear()
    expect(appLock.state()).toBe('off')
  })
})
