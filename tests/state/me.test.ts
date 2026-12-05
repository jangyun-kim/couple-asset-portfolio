import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { myOwner, nameLater } from '../../src/state/me'

const linked = { ...DEMO, owners: DEMO.owners.map((o) => (o.id === 'owner-spouse' ? { ...o, email: ' B@Example.com ' } : o)) }

beforeEach(() => localStorage.clear())

describe('my owner', () => {
  it('is found by the email, ignoring case and spaces', () => {
    expect(myOwner(linked, 'b@example.com ')?.id).toBe('owner-spouse')
    expect(myOwner(linked, 'a@example.com')).toBeUndefined()
  })

  it.each([null, '', '  '])('is nobody without an email (%j)', (email) => {
    expect(myOwner(DEMO, email)).toBeUndefined()
  })
})

describe('choosing the name later', () => {
  it('is remembered on the device for each sheet', () => {
    expect(nameLater.read('sheet-a')).toBe(false)
    nameLater.set('sheet-a')
    expect(nameLater.read('sheet-a')).toBe(true)
    expect(nameLater.read('sheet-b')).toBe(false)
  })

  it('does not fail when the storage cannot be used', () => {
    const broken = () => {
      throw new Error('denied')
    }
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(broken)
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(broken)
    expect(() => nameLater.set('sheet-a')).not.toThrow()
    expect(nameLater.read('sheet-a')).toBe(false)
    get.mockRestore()
    set.mockRestore()
  })
})
