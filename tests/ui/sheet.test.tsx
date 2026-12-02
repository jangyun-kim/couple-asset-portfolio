import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Sheet } from '../../src/ui/Sheet'
import { ToastProvider } from '../../src/ui/Toast'

function setup(props: { dirty?: boolean; saving?: boolean; immediate?: boolean } = {}) {
  const onCancel = vi.fn()
  const onSave = vi.fn()
  render(
    <ToastProvider>
      <Sheet
        title="자산 추가"
        onCancel={onCancel}
        onSave={props.immediate ? undefined : onSave}
        dirty={props.dirty}
        saving={props.saving}
      >
        <p>내용</p>
      </Sheet>
    </ToastProvider>,
  )
  const dialog = screen.getByRole('dialog', { name: '자산 추가' })
  return { onCancel, onSave, dialog, veil: dialog.parentElement! }
}

const tap = (el: Element) => {
  fireEvent.pointerDown(el)
  fireEvent.click(el)
}

describe('Sheet', () => {
  it('is a modal dialog', () => {
    const { dialog } = setup()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
  })

  it('cancels once on backdrop touch when unchanged', () => {
    const { onCancel, veil } = setup()
    tap(veil)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('ignores touches inside the sheet', () => {
    const { onCancel, veil } = setup()
    tap(screen.getByText('내용'))
    fireEvent.pointerDown(screen.getByText('내용'))
    fireEvent.click(veil)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('shakes and warns instead of closing when dirty', () => {
    const { onCancel, veil, dialog } = setup({ dirty: true })
    tap(veil)
    expect(onCancel).not.toHaveBeenCalled()
    expect(dialog).toHaveClass('shake')
    expect(screen.getByRole('status')).toHaveTextContent('저장하거나 취소해 주세요')
  })

  it('always closes an immediate sheet', () => {
    const { onCancel, veil } = setup({ immediate: true, dirty: true })
    tap(veil)
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: '완료' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
  })

  it('does not close while saving', () => {
    const { onCancel, veil } = setup({ saving: true })
    tap(veil)
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '저장 중' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '취소' })).toBeDisabled()
  })

  it('saves from the header button', async () => {
    const { onSave } = setup()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '저장' })))
    expect(onSave).toHaveBeenCalledTimes(1)
  })
})
