import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { click, demo, dialog, main, open, openCategory } from './helpers'

const name = (n: number) => within(dialog()).getByLabelText(`이름 ${n}`)

async function rename(n: number, value: string) {
  await userEvent.clear(name(n))
  if (value) await userEvent.type(name(n), value)
  await userEvent.tab()
}

const swipeDelete = (n: number) => userEvent.click(name(n).closest('.swipe')!.querySelector<HTMLElement>('.swdel')!)

describe('owner editor', () => {
  it('renames an owner everywhere', async () => {
    await open()
    await openCategory('예/적금')
    await click('명의 편집')
    await rename(1, '새이름')
    await click('완료')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: '새이름' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /정기예금/ })).toHaveTextContent('새이름 · 예금')
    expect(main()).not.toHaveTextContent('본인')
  })

  it('applies a name still being typed when closing', async () => {
    await open()
    await click('명의 편집')
    fireEvent.change(name(2), { target: { value: '짝꿍' } })
    await click('완료')
    expect(screen.getByRole('button', { name: '짝꿍' })).toBeInTheDocument()
  })

  it('closes on the backdrop even while typing', async () => {
    await open()
    await click('명의 편집')
    await userEvent.type(name(1), 'a')
    await userEvent.click(dialog().parentElement!)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: '본인a' })).toBeInTheDocument()
  })

  it('toasts a rule error and restores the name', async () => {
    await open()
    await click('명의 편집')
    await rename(1, '배우자')
    expect(screen.getByRole('status')).toHaveTextContent('이미 있는 명의 이름이에요.')
    expect(name(1)).toHaveValue('본인')
    await rename(1, '')
    expect(screen.getByRole('status')).toHaveTextContent('명의 이름을 입력해 주세요.')
    expect(name(1)).toHaveValue('본인')
  })

  it('saves nothing when a name is unchanged', async () => {
    const base = demo()
    const apply = vi.fn(base.apply)
    await open({ ...base, apply })
    await click('명의 편집')
    await userEvent.click(name(1))
    await userEvent.tab()
    await click('완료')
    expect(apply).not.toHaveBeenCalled()
  })

  it('adds owners with unused names and deletes an unused one with undo', async () => {
    await open()
    await click('명의 편집')
    await click('+ 명의 추가')
    await click('+ 명의 추가')
    expect(name(4)).toHaveValue('새 명의 1')
    expect(name(5)).toHaveValue('새 명의 2')
    await swipeDelete(5)
    expect(screen.queryByLabelText('이름 5')).toBeNull()
    await click('실행 취소')
    expect(name(5)).toHaveValue('새 명의 2')
  })

  it('refuses to delete an owner in use', async () => {
    await open()
    await click('명의 편집')
    await swipeDelete(1)
    expect(screen.getByRole('status')).toHaveTextContent('사용 중인 명의는 삭제할 수 없어요.')
    expect(name(1)).toHaveValue('본인')
  })
})

describe('what an owner save says', () => {
  it('marks a rename as existing, but not an addition or its undo', async () => {
    const base = demo()
    const apply = vi.fn(base.apply)
    await open({ ...base, apply })
    await click('명의 편집')
    await click('+ 명의 추가')
    expect(apply.mock.calls[0]![0]).not.toHaveProperty('existing')
    await rename(4, '자녀')
    expect(apply.mock.calls[1]![0]).toMatchObject({ type: 'saveOwner', existing: true, owner: { name: '자녀' } })
    await swipeDelete(4)
    await click('실행 취소')
    expect(apply.mock.calls[3]![0]).toMatchObject({ type: 'saveOwner', owner: { name: '자녀' } })
    expect(apply.mock.calls[3]![0]).not.toHaveProperty('existing')
    expect(name(4)).toHaveValue('자녀')
  })
})
