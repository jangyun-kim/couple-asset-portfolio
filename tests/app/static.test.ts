import { describe, expect, it } from 'vitest'
import index from '../../index.html?raw'
import privacy from '../../public/privacy.html?raw'
import config from '../../vite.config.ts?raw'

describe('static files', () => {
  it('prepares the home screen app without a manifest start url', () => {
    expect(index).toContain('apple-mobile-web-app-capable')
    expect(index).toContain('rel="apple-touch-icon"')
    expect(index).not.toContain('rel="manifest"')
    expect(config).toContain('manifest: false')
  })

  it('caches only app files and no longer ships the spike page', () => {
    expect(config).not.toContain('runtimeCaching')
    expect(config).not.toContain('spike')
  })

  it('explains the data handling without scripts or addresses', () => {
    for (const words of ['drive.file', 'GOOGLEFINANCE', 'https://github.com/jangyun-kim/couple-asset-portfolio/issues', 'https://myaccount.google.com/permissions']) {
      expect(privacy).toContain(words)
    }
    expect(privacy).not.toContain('<script')
    expect(privacy).not.toMatch(/[\w.]+@[\w-]+\.\w+/)
  })
})

describe('privacy page and invites', () => {
  it('says that an invited account can edit', () => {
    expect(privacy).toContain('보고 고칠 수 있는 편집 권한 주기')
    expect(privacy).not.toContain('보기 권한')
  })
})
