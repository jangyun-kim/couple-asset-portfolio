import { describe, expect, it } from 'vitest'
import index from '../../index.html?raw'
import privacy from '../../public/privacy.html?raw'
import workflow from '../../.github/workflows/deploy.yml?raw'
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
    expect(privacy).not.toContain('보기만')
    expect(privacy).not.toContain('보기 전용')
  })

  it('says that the account email is stored in the sheet', () => {
    expect(privacy).toContain('접속한 사람을 구분하려고 Google 계정 이메일을 사용자의 시트에 저장합니다.')
  })
})

describe('apartment trades', () => {
  it('are explained on the privacy page and built with a key kept outside the repository', () => {
    expect(privacy).toContain('국토교통부')
    expect(privacy).toContain('시·군·구 코드와 조회하는 계약 월')
    expect(workflow).toContain('VITE_MOLIT_KEY: ${{ secrets.MOLIT_KEY }}')
  })
})
