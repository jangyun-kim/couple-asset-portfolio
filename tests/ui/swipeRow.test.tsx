import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SwipeRow } from '../../src/ui/SwipeRow'

function swipe(el: Element, dx: number, dy = 0) {
  fireEvent.pointerDown(el, { clientX: 300, clientY: 100, button: 0, isPrimary: true })
  fireEvent.pointerMove(window, { clientX: 300 - dx / 2, clientY: 100 + dy / 2, isPrimary: true })
  fireEvent.pointerMove(window, { clientX: 300 - dx, clientY: 100 + dy, isPrimary: true })
  fireEvent.pointerUp(window, { clientX: 300 - dx, clientY: 100 + dy, isPrimary: true })
}

function setup(disabled = false) {
  const onDelete = vi.fn()
  const onRow = vi.fn()
  const onParent = vi.fn()
  render(
    <div onClick={onParent}>
      <SwipeRow onDelete={onDelete} disabled={disabled}>
        <button type="button" onClick={onRow}>
          정기예금
        </button>
      </SwipeRow>
    </div>,
  )
  const row = screen.getByRole('button', { name: '정기예금' })
  return { row, onDelete, onRow, onParent }
}

describe('SwipeRow', () => {
  it('reveals delete after a 100px swipe and deletes without clicking the row', () => {
    const { row, onDelete, onRow, onParent } = setup()
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull()

    swipe(row, 100)
    fireEvent.click(row)
    const del = screen.getByRole('button', { name: '삭제' })
    expect(del.style.width).toBe('84px')

    fireEvent.click(del)
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onRow).not.toHaveBeenCalled()
    expect(onParent).not.toHaveBeenCalled()
  })

  it('stays closed for 44px or less', () => {
    const { row } = setup()
    swipe(row, 44)
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull()
  })

  it('gives vertical scrolling priority', () => {
    const { row } = setup()
    swipe(row, 100, 150)
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull()
  })

  it('closes on the next tap and only then lets the row click', () => {
    const { row, onRow } = setup()
    swipe(row, 100)
    fireEvent.pointerDown(row, { clientX: 100, clientY: 100, button: 0, isPrimary: true })
    fireEvent.pointerUp(window, { clientX: 100, clientY: 100, isPrimary: true })
    fireEvent.click(row)
    expect(onRow).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull()

    fireEvent.pointerDown(row, { clientX: 100, clientY: 100, button: 0, isPrimary: true })
    fireEvent.pointerUp(window, { clientX: 100, clientY: 100, isPrimary: true })
    fireEvent.click(row)
    expect(onRow).toHaveBeenCalledTimes(1)
  })

  it('does not open when disabled', () => {
    const { row, onRow } = setup(true)
    swipe(row, 100)
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull()
    fireEvent.click(row)
    expect(onRow).toHaveBeenCalledTimes(1)
  })
})
