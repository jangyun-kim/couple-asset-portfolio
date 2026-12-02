import { describe, expect, it } from 'vitest'
import { createDemoRepository } from '../../src/data/demoRepository'
import { DEMO } from '../../src/data/demoData'
import { AuthRequiredError } from '../../src/data/repository'

describe('demo repository', () => {
  it('is always an editor', async () => {
    expect(await createDemoRepository().role()).toBe('editor')
  })

  it('keeps changes in memory without touching the seed', async () => {
    const repo = createDemoRepository()
    const next = await repo.apply({ type: 'delete', target: 'asset', id: 'asset-gold' })
    expect(next.assets.some((a) => a.id === 'asset-gold')).toBe(false)
    expect((await repo.load()).assets.some((a) => a.id === 'asset-gold')).toBe(false)
    expect(DEMO.assets.some((a) => a.id === 'asset-gold')).toBe(true)
    expect((await createDemoRepository().load()).assets).toHaveLength(DEMO.assets.length)
  })

  it('does not let callers mutate its state', async () => {
    const repo = createDemoRepository()
    ;(await repo.load()).assets.length = 0
    expect((await repo.load()).assets).toHaveLength(DEMO.assets.length)
  })

  it('rejects rule violations', async () => {
    await expect(createDemoRepository().apply({ type: 'delete', target: 'owner', id: 'owner-me' })).rejects.toThrow(
      '사용 중인 명의',
    )
  })

  it('AuthRequiredError is identifiable', () => {
    expect(new AuthRequiredError()).toBeInstanceOf(Error)
    expect(new AuthRequiredError().name).toBe('AuthRequiredError')
  })
})
