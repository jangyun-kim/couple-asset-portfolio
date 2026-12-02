import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { createDemoRepository } from '../../src/data/demoRepository'
import { AuthRequiredError, type Repository } from '../../src/data/repository'
import type { Mutation } from '../../src/domain/mutations'
import type { Asset, Portfolio } from '../../src/domain/types'
import { StoreProvider, useStore, type Store } from '../../src/state/store'
import { ToastProvider } from '../../src/ui/Toast'

async function setup(repository: Repository = createDemoRepository(DEMO, '2026-12-02')) {
  const ref = { current: null as unknown as Store }
  function Probe() {
    ref.current = useStore()
    return <p>ready</p>
  }
  render(
    <ToastProvider>
      <StoreProvider repository={repository} today="2026-12-02">
        <Probe />
      </StoreProvider>
    </ToastProvider>,
  )
  await screen.findByText('ready')
  return ref
}

const cash: Asset = { id: 'asset-new', category: 'cash', kind: '입출금', name: '새 통장', ownerId: 'owner-me', memo: '', amount: 1000 }

/** apply를 손으로 풀어주는 저장소 */
function gated() {
  const base = createDemoRepository(DEMO, '2026-12-02')
  const started: Mutation[] = []
  const gates: { open(): void; fail(e: Error): void }[] = []
  const repository: Repository = {
    ...base,
    apply(m) {
      started.push(m)
      return new Promise<Portfolio>((resolve, reject) => {
        gates.push({ open: () => resolve(base.apply(m)), fail: reject })
      })
    },
  }
  return { repository, started, gates }
}

const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))

describe('store', () => {
  it('runs two mutations one after the other and keeps a single item', async () => {
    const { repository, started, gates } = gated()
    const store = await setup(repository)
    let first!: Promise<void>
    let second!: Promise<void>
    act(() => {
      first = store.current.mutate({ type: 'saveAsset', asset: cash })
      second = store.current.mutate({ type: 'saveAsset', asset: { ...cash, amount: 2000 } })
    })
    await tick()
    expect(started).toHaveLength(1)
    expect(store.current.status).toBe('saving')

    gates[0]!.open()
    await act(() => first)
    await tick()
    expect(started).toHaveLength(2)
    expect(store.current.status).toBe('saving')

    gates[1]!.open()
    await act(() => second)
    expect(store.current.status).toBe('idle')
    const saved = store.current.data.assets.filter((a) => a.id === cash.id)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ amount: 2000 })
  })

  it('rejects a failed mutation, flags missing auth, and keeps the queue alive', async () => {
    const { repository, gates } = gated()
    const store = await setup(repository)
    let first!: Promise<unknown>
    let second!: Promise<void>
    act(() => {
      first = store.current.mutate({ type: 'saveAsset', asset: cash }).catch((e: unknown) => e)
      second = store.current.mutate({ type: 'settings', monthlyExpense: 1 })
    })
    await tick()
    gates[0]!.fail(new AuthRequiredError())
    await act(async () => expect(await first).toBeInstanceOf(AuthRequiredError))
    expect(store.current.needsAuth).toBe(true)
    await tick()
    gates[1]!.open()
    await act(() => second)
    expect(store.current.needsAuth).toBe(false)
    expect(store.current.data.settings.monthlyExpense).toBe(1)
    expect(store.current.status).toBe('idle')
  })

  it('reloads on refresh', async () => {
    const base = createDemoRepository(DEMO, '2026-12-02')
    const store = await setup(base)
    await base.apply({ type: 'settings', monthlyExpense: 7 })
    await act(() => store.current.refresh())
    expect(store.current.data.settings.monthlyExpense).toBe(7)
  })

  it('offers a retry when the first load fails', async () => {
    const base = createDemoRepository(DEMO, '2026-12-02')
    let fail = true
    const repository: Repository = {
      ...base,
      load: () => (fail ? Promise.reject(new Error('x')) : base.load()),
    }
    function Probe() {
      useStore()
      return <p>ready</p>
    }
    render(
      <ToastProvider>
        <StoreProvider repository={repository}>
          <Probe />
        </StoreProvider>
      </ToastProvider>,
    )
    const retry = await screen.findByRole('button', { name: '다시 시도' })
    fail = false
    await userEvent.click(retry)
    expect(await screen.findByText('ready')).toBeInTheDocument()
  })

  it('formats money and hides it', async () => {
    const store = await setup()
    expect(store.current.money(252_000_000)).toBe('2억 5,200만원')
    act(() => store.current.toggleHidden())
    expect(store.current.money(252_000_000)).toBe('••••••')
  })

  it('keeps a navigation stack', async () => {
    const store = await setup()
    expect(store.current.nav).toEqual({ name: 'home' })
    act(() => store.current.go({ name: 'category', category: 'cash' }))
    act(() => store.current.go({ name: 'category', category: 'cash' }))
    expect(store.current.nav).toEqual({ name: 'category', category: 'cash' })
    expect(store.current.tab).toBe('home')
    act(() => store.current.back())
    expect(store.current.nav).toEqual({ name: 'home' })
    act(() => store.current.back())
    expect(store.current.nav).toEqual({ name: 'home' })
    act(() => {
      store.current.go({ name: 'plan' })
      store.current.go({ name: 'event', id: 'e' })
    })
    expect(store.current.tab).toBe('plan')
    act(() => store.current.back())
    expect(store.current.nav).toEqual({ name: 'plan' })
  })

  it('removes with an undo toast', async () => {
    const store = await setup()
    await act(() => store.current.remove('asset', 'asset-gold'))
    expect(store.current.data.assets.some((a) => a.id === 'asset-gold')).toBe(false)
    expect(screen.getByRole('status')).toHaveTextContent('금 현물 삭제됨')
    await userEvent.click(screen.getByRole('button', { name: '실행 취소' }))
    await tick()
    expect(store.current.data.assets.find((a) => a.id === 'asset-gold')).toEqual(
      DEMO.assets.find((a) => a.id === 'asset-gold'),
    )
  })

  it('restores the checks of a deleted schedule on undo', async () => {
    const repository = createDemoRepository(DEMO, '2026-12-02')
    const schedule = { id: 's1', date: '2027-01-01', title: '내 일정', ownerId: 'owner-me', memo: '', todo: ['a', 'b'], refIds: [] }
    await repository.apply({ type: 'saveSchedule', schedule })
    await repository.apply({ type: 'saveSchedule', schedule: { ...schedule, id: 's10' } })
    await repository.apply({ type: 'check', key: 's1:1', value: true })
    await repository.apply({ type: 'check', key: 's10:0', value: true })
    const store = await setup(repository)
    await act(() => store.current.remove('schedule', 's1'))
    expect(store.current.data.checks).toEqual({ 's10:0': true })
    await userEvent.click(screen.getByRole('button', { name: '실행 취소' }))
    await tick()
    expect(store.current.data.schedules.some((s) => s.id === 's1')).toBe(true)
    expect(store.current.data.checks).toEqual({ 's10:0': true, 's1:1': true })
  })

  it('shows the rule message when a delete is not allowed', async () => {
    const store = await setup()
    await act(() => store.current.remove('owner', 'owner-me'))
    expect(screen.getByRole('status')).toHaveTextContent('사용 중인 명의는 삭제할 수 없어요.')
    expect(screen.queryByRole('button', { name: '실행 취소' })).toBeNull()
    expect(store.current.data.owners).toHaveLength(3)
  })

  it('falls back to all when the selected owner disappears', async () => {
    const store = await setup()
    await act(() => store.current.mutate({ type: 'saveOwner', owner: { id: 'o4', name: '새 명의' } }))
    act(() => store.current.setScope('o4'))
    expect(store.current.scope).toBe('o4')
    await act(() => store.current.remove('owner', 'o4'))
    expect(store.current.scope).toBe('all')
  })
})
