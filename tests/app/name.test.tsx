import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App, { type Env } from '../../src/App'
import { cache } from '../../src/data/cache'
import { DEMO } from '../../src/data/demoData'
import { connection } from '../../src/data/google/connection'
import { nameLater } from '../../src/state/me'
import type { Portfolio } from '../../src/domain/types'
import { fakeGoogle, fakeTokens, SHEET_ID, TOKEN } from '../data/google/fakeGoogle'
import { click, dialog, main, pick, type } from '../screens/helpers'

const A = 'a@example.com'
const B = 'b@example.com'
const TITLE = '이름을 알려 주세요'

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/')
})

function setup({ email = A as string | undefined, seed = DEMO as Portfolio, token = TOKEN as string | null } = {}) {
  const google = fakeGoogle(seed)
  google.state.email = email
  const tokens = fakeTokens(token)
  const request = vi.spyOn(tokens, 'request')
  const picker = { prepare: vi.fn(), pick: vi.fn(async () => true), pickShared: vi.fn(async (): Promise<string | null> => null) }
  const env: Env = { clientId: '123-fake', tokens, fetchFn: google.fetchFn, picker }
  const view = () => render(<App today="2026-12-02" env={env} />)
  return { google, tokens, request, view }
}

const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))

/** 이 기기에 연결해 둔 시트를 연다. */
async function start(context = setup(), role: 'editor' | 'viewer' = 'editor') {
  connection.save({ sheetId: SHEET_ID, role })
  cache.write(SHEET_ID, DEMO)
  const rendered = context.view()
  await screen.findByRole('navigation')
  await tick()
  return { ...context, rendered }
}

/** 월별 순자산 기록(앱이 스스로 쓴다)을 뺀, 써진 탭 */
const edits = (google: ReturnType<typeof fakeGoogle>) => google.written().filter((tab) => tab !== 'snapshots')

const prompt = () => screen.queryByRole('dialog', { name: TITLE })
const choice = (name: string | RegExp) => within(dialog()).getByRole('radio', { name })
const choices = () => within(dialog()).getAllByRole('radio').map((r) => r.textContent)
const nameField = () => within(dialog()).getByLabelText('이름')
const save = () => userEvent.click(within(dialog()).getByRole('button', { name: '저장' }))
const ownerRows = (context: ReturnType<typeof setup>) => context.google.rows('owners').slice(1)

const linked = (links: Record<string, [name: string, email: string]>): Portfolio => ({
  ...DEMO,
  owners: DEMO.owners.map((o) => (links[o.id] ? { id: o.id, name: links[o.id]![0], email: links[o.id]![1] } : o)),
})

describe('asking for a name', () => {
  it('offers the unowned owners and a new one, and links the chosen owner', async () => {
    const context = await start()
    expect(prompt()).toBeInTheDocument()
    expect(choices()).toEqual([
      expect.stringMatching(/본인.*이게 나예요/),
      expect.stringMatching(/배우자.*이게 나예요/),
      expect.stringContaining('새 명의'),
    ])
    await userEvent.click(choice(/본인/))
    expect(nameField()).toHaveValue('')
    await type('이름', '하나')
    await save()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ownerRows(context)[0]).toEqual(['owner-me', '하나', A])
    expect(main()).toHaveTextContent('하나 님으로 접속')
    expect(screen.getByRole('button', { name: '하나(나)' })).toBeInTheDocument()
    expect(context.google.rows('assets').filter((r) => r[1] === 'owner-me')).toHaveLength(
      DEMO.assets.filter((a) => a.ownerId === 'owner-me').length,
    )
  })

  it('leaves out owners of others and keeps a real name in the field', async () => {
    const seed = linked({ 'owner-me': ['하나', B] })
    seed.owners[1] = { id: 'owner-spouse', name: '두리' }
    await start(setup({ seed }))
    expect(choices()).toEqual([expect.stringContaining('두리'), expect.stringContaining('새 명의')])
    await userEvent.click(choice(/두리/))
    expect(nameField()).toHaveValue('두리')
    await userEvent.click(choice(/새 명의/))
    expect(nameField()).toHaveValue('')
  })

  it('adds a new owner', async () => {
    const context = await start()
    await userEvent.click(choice(/새 명의/))
    await type('이름', '하나')
    await save()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ownerRows(context).at(-1)!.slice(1)).toEqual(['하나', A])
    expect(ownerRows(context)).toHaveLength(4)
  })

  it('saves nothing until an owner and a name are given', async () => {
    const context = await start()
    await save()
    expect(screen.getByRole('status')).toHaveTextContent('명의를 골라 주세요.')
    await userEvent.click(choice(/본인/))
    await save()
    expect(screen.getByRole('status')).toHaveTextContent('명의 이름을 입력해 주세요.')
    expect(prompt()).toBeInTheDocument()
    expect(edits(context.google)).toEqual([])
  })

  it('stays open on a tap outside', async () => {
    await start()
    await userEvent.click(dialog().parentElement!)
    expect(prompt()).toBeInTheDocument()
    expect(nameLater.read(SHEET_ID)).toBe(false)
  })

  it('refuses an owner taken meanwhile and stops offering it', async () => {
    const context = await start()
    await userEvent.click(choice(/본인/))
    await type('이름', '하나')
    context.google.sheet.owners[1] = ['owner-me', '두리', B]
    await save()
    expect(await screen.findByText('이미 다른 사람이 고른 명의예요.')).toBeInTheDocument()
    await waitFor(() => expect(choices()).toHaveLength(2))
    expect(nameField()).toHaveValue('하나')
    expect(edits(context.google)).toEqual([])
  })

  it('does not come back after later, but can be opened from the settings', async () => {
    const context = await start()
    await userEvent.click(within(dialog()).getByRole('button', { name: '나중에' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(nameLater.read(SHEET_ID)).toBe(true)
    context.rendered.unmount()
    context.view()
    await screen.findByRole('navigation')
    await tick()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(main()).not.toHaveTextContent('님으로 접속')
    await click('설정')
    expect(dialog()).toHaveTextContent(A)
    expect(screen.queryByRole('button', { name: '내가 아니에요' })).toBeNull()
    await click('내 이름 정하기')
    expect(prompt()).toBeInTheDocument()
    expect(edits(context.google)).toEqual([])
  })

  it('waits for the login of a cached sheet', async () => {
    const context = await start(setup({ token: null }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(context.request).not.toHaveBeenCalled()
    await click('Google로 계속')
    expect(await screen.findByRole('dialog', { name: TITLE })).toBeInTheDocument()
  })

  it('waits until an open form is closed', async () => {
    const context = setup()
    let answer!: () => void
    context.google.state.before.about = () => new Promise<void>((resolve) => (answer = resolve))
    await start(context)
    await click('자산 추가')
    await act(async () => answer())
    await tick()
    expect(prompt()).toBeNull()
    await userEvent.click(within(dialog()).getByRole('button', { name: '취소' }))
    expect(prompt()).toBeInTheDocument()
  })

  it('comes after the home screen guide', async () => {
    const context = setup({ token: null })
    history.replaceState(null, '', `/#s=${SHEET_ID}`)
    context.view()
    await click('Google로 계속')
    await screen.findByRole('heading', { name: '홈 화면에 추가' })
    await tick()
    expect(screen.queryByRole('dialog')).toBeNull()
    await click('계속')
    expect(await screen.findByRole('dialog', { name: TITLE })).toBeInTheDocument()
  })

  it('is not asked of a viewer', async () => {
    const context = setup()
    context.google.state.canEdit = false
    await start(context, 'viewer')
    expect(screen.queryByRole('dialog')).toBeNull()
    await click('설정')
    expect(dialog()).toHaveTextContent(A)
    expect(screen.queryByRole('button', { name: /내 이름/ })).toBeNull()
  })

  it('is not asked in the demo', async () => {
    const { view } = setup({ token: null })
    view()
    await click('체험하기')
    await screen.findByRole('navigation')
    await tick()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(main()).not.toHaveTextContent('님으로 접속')
    await click('설정')
    expect(screen.queryByRole('button', { name: /내 이름/ })).toBeNull()
  })

  it.each([403, 'offline'] as const)('works without names when the email cannot be read (%s)', async (reply) => {
    const context = setup({ seed: linked({ 'owner-me': ['하나', A] }) })
    context.google.state.fail.about = reply
    await start(context)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText(/저장해 둔 데이터|불러오지 못했어요/)).toBeNull()
    expect(main()).not.toHaveTextContent('님으로 접속')
    expect(main()).not.toHaveTextContent('(나)')
    expect(screen.getByRole('button', { name: '하나' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '자산 추가' })).toBeInTheDocument()
    await click('설정')
    expect(screen.queryByRole('button', { name: /내 이름|내가 아니에요/ })).toBeNull()
    expect(dialog()).not.toHaveTextContent(A)
  })
})

const becomeVisible = async () => {
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  await tick()
  Reflect.deleteProperty(document, 'visibilityState')
}

/** 다음 로그인은 다른 토큰(다른 로그인)을 준다. */
function nextLogin(context: ReturnType<typeof setup>, token = 'fake-token-b') {
  context.request.mockImplementationOnce(async () => {
    context.tokens.token = token
    return token
  })
}

describe('the signed-in email', () => {
  it('is kept while the same login is in use when a quiet reload cannot read it', async () => {
    const context = await start()
    context.google.state.fail.about = 500
    await becomeVisible()
    await userEvent.click(choice(/본인/))
    await type('이름', '하나')
    await save()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ownerRows(context)[0]).toEqual(['owner-me', '하나', A])
  })

  it('tells when saving the name without a confirmed email', async () => {
    const context = await start()
    // 다른 로그인으로 바뀌었는데 이메일을 확인하지 못했다.
    context.tokens.token = 'fake-token-b'
    context.google.state.fail.about = 500
    await becomeVisible()
    await userEvent.click(choice(/본인/))
    await type('이름', '하나')
    await save()
    expect(screen.getByRole('status')).toHaveTextContent('로그인한 계정을 확인하지 못했어요')
    expect(prompt()).toBeInTheDocument()
    expect(edits(context.google)).toEqual([])
  })

  it('never links the previous account after logging in again with another one during the save', async () => {
    const context = await start()
    await userEvent.click(choice(/본인/))
    await type('이름', '하나')
    context.google.state.fail.commit = 401
    await save()
    const again = await screen.findByRole('dialog', { name: '다시 로그인' })
    context.google.state.fail.commit = undefined
    context.google.state.email = B
    nextLogin(context)
    fireEvent.click(within(again).getByRole('button', { name: 'Google로 계속' }))
    expect(await screen.findByText(/로그인한 계정이 바뀌었어요/)).toBeInTheDocument()
    expect(ownerRows(context).some((row) => row.includes(A))).toBe(false)
    expect(edits(context.google)).toEqual([])
  })

  it('links the same account after logging in again during the save', async () => {
    const context = await start()
    await userEvent.click(choice(/본인/))
    await type('이름', '하나')
    context.google.state.fail.commit = 401
    await save()
    const again = await screen.findByRole('dialog', { name: '다시 로그인' })
    context.google.state.fail.commit = undefined
    nextLogin(context)
    fireEvent.click(within(again).getByRole('button', { name: 'Google로 계속' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ownerRows(context)[0]).toEqual(['owner-me', '하나', A])
  })

  describe('after logging in again during another save', () => {
    const both = linked({ 'owner-me': ['하나', A], 'owner-spouse': ['두리', B] })

    async function saveWithRelogin(context: ReturnType<typeof setup>) {
      await click('자산 추가')
      await pick('종류', '현금')
      await type('이름', '새 통장')
      await type('금액(만원)', '100')
      context.google.state.fail.commit = 401
      await save()
      const again = await screen.findByRole('dialog', { name: '다시 로그인' })
      context.google.state.fail.commit = undefined
      nextLogin(context)
      fireEvent.click(within(again).getByRole('button', { name: 'Google로 계속' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }

    it('shows the new account', async () => {
      const context = await start(setup({ seed: both }))
      expect(main()).toHaveTextContent('하나 님으로 접속')
      context.google.state.email = B
      await saveWithRelogin(context)
      expect(await screen.findByRole('button', { name: '두리(나)' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '하나' })).toBeInTheDocument()
    })

    it('shows nobody when the new account cannot be confirmed', async () => {
      const context = await start(setup({ seed: both }))
      context.google.state.fail.about = 500
      await saveWithRelogin(context)
      expect(await screen.findByRole('button', { name: '하나' })).toBeInTheDocument()
      expect(main()).not.toHaveTextContent('(나)')
    })
  })
})

describe('with a name', () => {
  const both = linked({ 'owner-me': ['하나', A], 'owner-spouse': ['두리', B] })

  it.each([
    [A, '하나', '두리'],
    [' B@Example.com ', '두리', '하나'],
  ])('shows the same names to %s and marks only their own', async (email, mine, other) => {
    await start(setup({ email, seed: both }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(main()).toHaveTextContent(`${mine} 님으로 접속`)
    expect(screen.getByRole('button', { name: `${mine}(나)` })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: other })).toBeInTheDocument()
  })

  it('is seen by the other account after one of them chose it', async () => {
    const context = await start()
    await userEvent.click(choice(/본인/))
    await type('이름', '하나')
    await save()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    context.rendered.unmount()
    localStorage.clear()
    context.google.state.email = B
    await start(context)
    expect(choices()).toEqual([expect.stringContaining('배우자'), expect.stringContaining('새 명의')])
    await userEvent.click(choice(/배우자/))
    await type('이름', '두리')
    await save()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: '하나' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '두리(나)' })).toBeInTheDocument()
  })

  it('can be changed from the settings', async () => {
    const context = await start(setup({ seed: both }))
    await click('설정')
    expect(dialog()).toHaveTextContent(A)
    await click('내 이름 바꾸기')
    expect(choice(/하나/)).toHaveAttribute('aria-checked', 'true')
    expect(nameField()).toHaveValue('하나')
    await type('이름', '새이름')
    await save()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(ownerRows(context)[0]).toEqual(['owner-me', '새이름', A])
  })

  it('can be unlinked without opening the prompt over the settings', async () => {
    const context = await start(setup({ seed: both }))
    await click('설정')
    await click('내가 아니에요')
    expect(await screen.findByRole('button', { name: '내 이름 정하기' })).toBeInTheDocument()
    expect(prompt()).toBeNull()
    expect(ownerRows(context)[0]).toEqual(['owner-me', '하나'])
    expect(ownerRows(context)[1]).toEqual(['owner-spouse', '두리', B])
    await click('완료')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(main()).not.toHaveTextContent('님으로 접속')
  })

  it('lets the sheet owner unlink anyone in the owner editor', async () => {
    const context = await start(setup({ seed: both }))
    await click('명의 편집')
    expect(dialog()).toHaveTextContent(A)
    expect(dialog()).toHaveTextContent(B)
    const buttons = within(dialog()).getAllByRole('button', { name: '연결 풀기' })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[1]!)
    await waitFor(() => expect(dialog()).not.toHaveTextContent(B))
    expect(ownerRows(context)[1]).toEqual(['owner-spouse', '두리'])
    expect(screen.getByLabelText('이름 2')).toHaveValue('두리')
  })

  it('keeps the links hidden from an invited editor, and a rename keeps them', async () => {
    const context = setup({ email: B, seed: both })
    context.google.state.ownedByMe = false
    await start(context)
    await click('명의 편집')
    expect(dialog()).not.toHaveTextContent(A)
    expect(screen.queryByRole('button', { name: '연결 풀기' })).toBeNull()
    await type('이름 1', '새이름')
    await userEvent.tab()
    await waitFor(() => expect(ownerRows(context)[0]).toEqual(['owner-me', '새이름', A]))
  })
})
