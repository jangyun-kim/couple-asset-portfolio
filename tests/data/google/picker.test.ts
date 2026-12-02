import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPicker } from '../../../src/data/google/picker'

function install() {
  const seen: Record<string, unknown> = {}
  let respond!: (data: unknown) => void
  class DocsView {
    setFileIds(ids: string) {
      seen.fileIds = ids
    }
  }
  class PickerBuilder {
    setAppId(v: string) {
      seen.appId = v
      return this
    }
    setOAuthToken(v: string) {
      seen.token = v
      return this
    }
    setDeveloperKey(v: string) {
      seen.key = v
      return this
    }
    setLocale() {
      return this
    }
    addView() {
      return this
    }
    setCallback(fn: (data: unknown) => void) {
      respond = fn
      return this
    }
    build() {
      return { setVisible: (v: boolean) => (seen.visible = v) }
    }
  }
  vi.stubGlobal('gapi', { load: (_: string, options: { callback(): void }) => options.callback() })
  vi.stubGlobal('google', {
    picker: { DocsView, PickerBuilder, ViewId: { SPREADSHEETS: 's' }, Action: { PICKED: 'picked', CANCEL: 'cancel' } },
  })
  return { seen, respond: (data: unknown) => respond(data) }
}

afterEach(() => vi.unstubAllGlobals())

describe('picker', () => {
  const picker = () => createPicker({ clientId: '12345-abc.apps.googleusercontent.com', apiKey: 'fake-key' })

  it('shows only the linked sheet with the project number as app id', async () => {
    const { seen, respond } = install()
    const result = picker().pick('fake-sheet-id', 'fake-token')
    await vi.waitFor(() => expect(seen.visible).toBe(true))
    expect(seen).toMatchObject({ appId: '12345', token: 'fake-token', key: 'fake-key', fileIds: 'fake-sheet-id' })
    respond({ action: 'loaded' })
    respond({ action: 'picked', docs: [{ id: 'fake-sheet-id' }] })
    await expect(result).resolves.toBe(true)
  })

  it.each([{ action: 'cancel' }, { action: 'picked', docs: [{ id: 'other' }] }])('resolves false for %o', async (data) => {
    const { seen, respond } = install()
    const result = picker().pick('fake-sheet-id', 'fake-token')
    await vi.waitFor(() => expect(seen.visible).toBe(true))
    respond(data)
    await expect(result).resolves.toBe(false)
  })

  it('explains a missing API key', async () => {
    install()
    await expect(createPicker({ clientId: '1-a', apiKey: '' }).pick('fake-sheet-id', 't')).rejects.toThrow('API 키')
  })
})
