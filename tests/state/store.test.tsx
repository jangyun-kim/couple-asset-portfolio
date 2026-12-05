import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { createDemoRepository } from '../../src/data/demoRepository'
import { AuthRequiredError, BusyError, type Repository } from '../../src/data/repository'
import { RuleError, type Mutation } from '../../src/domain/mutations'
import type { Asset, Portfolio } from '../../src/domain/types'
import type { Account } from '../../src/state/account'
import { SETTLE_DELAYS, StoreProvider, useStore, type Store } from '../../src/state/store'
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

  describe('quotes that are still being calculated after a save', () => {
    /** 저장 뒤 시세 식이 계산 중이라고 알리는 저장소. settle은 손으로 정한 결과를 돌려준다. */
    function settling(result: () => Promise<Portfolio | null>) {
      const base = createDemoRepository(DEMO, '2026-12-02')
      let pending = false
      const settles: number[] = []
      const repository: Repository = {
        ...base,
        async apply(m) {
          const saved = await base.apply(m)
          pending = true
          return { ...saved, quotes: {} }
        },
        quotesPending: () => pending,
        async settle() {
          settles.push(Date.now())
          if (!pending) return null
          pending = false
          return result()
        },
      }
      return { base, repository, settles }
    }

    afterEach(() => vi.useRealTimers())

    it('picks up the quotes without user action and says they are loading meanwhile', async () => {
      const { base, repository, settles } = settling(async () => ({ ...(await base.load()), settings: { monthlyExpense: 9 } }))
      const store = await setup(repository)
      vi.useFakeTimers()
      await act(() => store.current.mutate({ type: 'saveAsset', asset: cash }))
      expect(store.current.data.quotes).toEqual({})
      expect(store.current.quotesLoading).toBe(true)
      expect(settles).toHaveLength(0)
      await act(() => vi.advanceTimersByTimeAsync(SETTLE_DELAYS[0]!))
      expect(settles).toHaveLength(1)
      expect(store.current.data.quotes).toEqual(DEMO.quotes)
      expect(store.current.data.settings.monthlyExpense).toBe(9)
      expect(store.current.quotesLoading).toBe(false)
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(settles).toHaveLength(1)
    })

    it('does not let the re-read overwrite a save made while it ran', async () => {
      let release!: () => void
      const gate = new Promise<void>((r) => (release = r))
      const { base, repository } = settling(async () => {
        const stale = await base.load()
        await gate
        return stale
      })
      const store = await setup(repository)
      vi.useFakeTimers()
      await act(() => store.current.mutate({ type: 'saveAsset', asset: cash }))
      await act(() => vi.advanceTimersByTimeAsync(SETTLE_DELAYS[0]!))
      let saving!: Promise<void>
      act(() => {
        saving = store.current.mutate({ type: 'settings', monthlyExpense: 5 })
      })
      release()
      await act(() => saving)
      expect(store.current.data.settings.monthlyExpense).toBe(5)
    })

    it('stays silent when the re-read fails', async () => {
      const { repository, settles } = settling(() => Promise.reject(new AuthRequiredError()))
      const store = await setup(repository)
      vi.useFakeTimers()
      await act(() => store.current.mutate({ type: 'saveAsset', asset: cash }))
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(settles.length).toBeGreaterThan(0)
      expect(store.current.needsAuth).toBe(false)
      expect(store.current.problem).toBeNull()
      expect(store.current.quotesLoading).toBe(false)
      expect(screen.getByRole('status')).toHaveTextContent(/^$/)
    })

    it('does not re-read with an expired login', async () => {
      const { repository, settles } = settling(async () => null)
      const tokens = { peek: () => 'token' as string | null, request: async () => 'token', signOut() {} }
      const account = { tokens, cached: null, invited: false, role: 'editor', rememberRole() {} } as unknown as Account
      const ref = { current: null as unknown as Store }
      function Probe() {
        ref.current = useStore()
        return <p>ready</p>
      }
      render(
        <ToastProvider>
          <StoreProvider repository={repository} account={account} today="2026-12-02">
            <Probe />
          </StoreProvider>
        </ToastProvider>,
      )
      await screen.findByText('ready')
      vi.useFakeTimers()
      await act(() => ref.current.mutate({ type: 'saveAsset', asset: cash }))
      tokens.peek = () => null
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(settles).toHaveLength(0)
      expect(ref.current.needsAuth).toBe(false)
      expect(ref.current.quotesLoading).toBe(false)
    })

    it('does not re-read after the screen is gone (logout)', async () => {
      const { repository, settles } = settling(async () => null)
      const store = await setup(repository)
      vi.useFakeTimers()
      await act(() => store.current.mutate({ type: 'saveAsset', asset: cash }))
      cleanup()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(settles).toHaveLength(0)
    })
  })

  describe('coming back to the screen', () => {
    function counted(token: string | null) {
      const base = createDemoRepository(DEMO, '2026-12-02')
      const loads = { count: 0 }
      const repository: Repository = {
        ...base,
        load: () => {
          loads.count += 1
          return base.load()
        },
      }
      const tokens = { peek: () => token, request: vi.fn(async () => 'token'), signOut() {} }
      const account = { tokens, cached: DEMO, invited: false, role: 'editor', rememberRole() {} } as unknown as Account
      return { repository, account, loads, tokens }
    }

    async function show(repository: Repository, account: Account) {
      const ref = { current: null as unknown as Store }
      function Probe() {
        ref.current = useStore()
        return <p>ready</p>
      }
      render(
        <ToastProvider>
          <StoreProvider repository={repository} account={account} today="2026-12-02">
            <Probe />
          </StoreProvider>
        </ToastProvider>,
      )
      await screen.findByText('ready')
      await tick()
      return ref
    }

    const becomeVisible = async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await tick()
    }

    afterEach(() => {
      Reflect.deleteProperty(document, 'visibilityState')
    })

    it('reloads quietly once when the screen becomes visible with a login', async () => {
      const { repository, account, loads, tokens } = counted('token')
      const store = await show(repository, account)
      const before = loads.count
      await becomeVisible()
      expect(loads.count).toBe(before + 1)
      expect(tokens.request).not.toHaveBeenCalled()
      expect(store.current.problem).toBeNull()
    })

    it('does not reload without a login', async () => {
      const { repository, account, loads, tokens } = counted(null)
      await show(repository, account)
      const before = loads.count
      await becomeVisible()
      expect(loads.count).toBe(before)
      expect(tokens.request).not.toHaveBeenCalled()
    })

    it('does not reload while hidden or while a save is running', async () => {
      const { repository, account, loads } = counted('token')
      let release!: () => void
      const gate = new Promise<void>((r) => (release = r))
      const slow: Repository = { ...repository, apply: async (m) => (await gate, repository.apply(m)) }
      const store = await show(slow, account)
      const before = loads.count
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(loads.count).toBe(before)
      let saving!: Promise<void>
      act(() => {
        saving = store.current.mutate({ type: 'saveAsset', asset: cash })
      })
      await becomeVisible()
      expect(loads.count).toBe(before)
      release()
      await act(() => saving)
    })

    it('stays silent when the quiet reload fails', async () => {
      const { repository, account } = counted('token')
      const store = await show(repository, account)
      repository.load = () => Promise.reject(new Error('offline'))
      await becomeVisible()
      expect(store.current.problem).toBeNull()
      expect(screen.getByRole('status')).toHaveTextContent(/^$/)
    })
  })

  describe('recording the monthly net worth', () => {
    /** 부른 순서를 남기는 저장소. record의 결과는 손으로 정한다. */
    function recording(result: () => Promise<Portfolio | null> = async () => null, role: 'editor' | 'viewer' = 'editor') {
      const base = createDemoRepository(DEMO, '2026-12-02')
      const log: string[] = []
      const repository: Repository = {
        ...base,
        role: async () => role,
        load: () => (log.push('load'), base.load()),
        apply: (m) => (log.push('apply'), base.apply(m)),
        record: () => (log.push('record'), result()),
      }
      return { base, repository, log }
    }

    afterEach(() => vi.useRealTimers())

    it('records after a load and after a save, showing what was recorded', async () => {
      const { base, repository, log } = recording(async () => ({ ...(await base.load()), snapshots: [{ month: '2026-12', net: 7 }] }))
      const store = await setup(repository)
      await tick()
      expect(log).toEqual(['load', 'record'])
      expect(store.current.data.snapshots).toEqual([{ month: '2026-12', net: 7 }])
      await act(() => store.current.mutate({ type: 'saveAsset', asset: cash }))
      await tick()
      expect(log).toEqual(['load', 'record', 'apply', 'record'])
    })

    it('records after the quotes were read again', async () => {
      const { base, repository, log } = recording()
      let pending = false
      repository.apply = async (m) => ((pending = true), base.apply(m))
      repository.quotesPending = () => pending
      repository.settle = async () => ((pending = false), log.push('settle'), base.load())
      const store = await setup(repository)
      await tick()
      log.length = 0
      vi.useFakeTimers()
      await act(() => store.current.mutate({ type: 'saveAsset', asset: cash }))
      await act(() => vi.advanceTimersByTimeAsync(SETTLE_DELAYS[0]!))
      expect(log).toEqual(['record', 'settle', 'record'])
    })

    it('does not show itself, and a save made meanwhile waits its turn and wins', async () => {
      let release!: () => void
      const gate = new Promise<void>((r) => (release = r))
      let first = true
      const { base, repository, log } = recording(async () => {
        if (!first) return null
        first = false
        const read = await base.load()
        await gate
        return read
      })
      const store = await setup(repository)
      await tick()
      expect(store.current.status).toBe('idle')
      let saving!: Promise<void>
      act(() => {
        saving = store.current.mutate({ type: 'settings', monthlyExpense: 5 })
      })
      await tick()
      expect(log).not.toContain('apply')
      release()
      await act(() => saving)
      await tick()
      expect(store.current.data.settings.monthlyExpense).toBe(5)
    })

    it('does not fail a save or say anything when recording fails', async () => {
      const { repository, log } = recording(() => Promise.reject(new AuthRequiredError()))
      const store = await setup(repository)
      await act(() => store.current.mutate({ type: 'saveAsset', asset: cash }))
      await tick()
      await act(() => store.current.mutate({ type: 'settings', monthlyExpense: 3 }))
      expect(log).toContain('record')
      expect(store.current.data.settings.monthlyExpense).toBe(3)
      expect(store.current.needsAuth).toBe(false)
      expect(store.current.problem).toBeNull()
      expect(screen.getByRole('status')).toHaveTextContent(/^$/)
    })

    it('does not record for a viewer', async () => {
      const { repository, log } = recording(undefined, 'viewer')
      await setup(repository)
      await tick()
      expect(log).toEqual(['load'])
    })

    it('does not record, or ask to log in, without a login', async () => {
      const { repository, log } = recording()
      const request = vi.fn(async () => 'token')
      const tokens = { peek: () => null, request, signOut() {} }
      const account = { tokens, cached: DEMO, invited: false, role: 'editor', rememberRole() {} } as unknown as Account
      render(
        <ToastProvider>
          <StoreProvider repository={repository} account={account} today="2026-12-02">
            <p>ready</p>
          </StoreProvider>
        </ToastProvider>,
      )
      await tick()
      expect(log).toEqual(['load'])
      expect(request).not.toHaveBeenCalled()
    })

    it('does not record once the screen is gone (logout)', async () => {
      let release!: () => void
      const gate = new Promise<void>((r) => (release = r))
      const { base, repository, log } = recording()
      repository.apply = async (m) => (await gate, base.apply(m))
      const store = await setup(repository)
      await tick()
      log.length = 0
      let saving!: Promise<void>
      act(() => {
        saving = store.current.mutate({ type: 'saveAsset', asset: cash })
      })
      await tick()
      cleanup()
      release()
      await saving
      await new Promise((r) => setTimeout(r, 0))
      expect(log).toEqual([])
    })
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

describe('reload after a refused edit', () => {
  /** 저장은 error로 실패하고, 그 뒤의 불러오기에는 다른 사람이 지운 자산이 없다. */
  function refusing(error: Error) {
    const base = createDemoRepository(DEMO, '2026-12-02')
    const loads = { count: 0 }
    const repository: Repository = {
      ...base,
      async load() {
        const data = await base.load()
        return (loads.count += 1) === 1 ? data : { ...data, assets: data.assets.slice(1) }
      },
      apply: () => Promise.reject(error),
    }
    return { repository, loads }
  }

  const edit: Mutation = { type: 'saveAsset', asset: DEMO.assets[0]!, existing: true }

  it('reads again after the failed save, so the deleted item disappears', async () => {
    const { repository, loads } = refusing(new RuleError('x'))
    const store = await setup(repository)
    await act(() => expect(store.current.mutate(edit)).rejects.toThrow('x'))
    await tick()
    expect(loads.count).toBe(2)
    expect(store.current.data.assets.map((a) => a.id)).not.toContain(DEMO.assets[0]!.id)
    expect(store.current.status).toBe('idle')
  })

  it.each([
    ['someone else is saving', edit, new BusyError()],
    ['the save added an item', { type: 'saveAsset', asset: cash } as Mutation, new RuleError('x')],
    ['the failure is not a rule', edit, new Error('x')],
  ])('does not read again when %s', async (_why, m, error) => {
    const { repository, loads } = refusing(error)
    const store = await setup(repository)
    await act(() => expect(store.current.mutate(m)).rejects.toBe(error))
    await tick()
    expect(loads.count).toBe(1)
  })
})
