import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LoadingButton } from '../../src/ui/LoadingButton'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

describe('LoadingButton', () => {
  it('calls onPress once for two quick clicks', async () => {
    const d = deferred()
    const onPress = vi.fn(() => d.promise)
    render(<LoadingButton onPress={onPress}>저장</LoadingButton>)
    const button = screen.getByRole('button', { name: '저장' })

    act(() => {
      button.click()
      button.click()
    })

    expect(onPress).toHaveBeenCalledTimes(1)
    await act(async () => d.resolve())
  })

  it('shows spinner, label and top progress while running', async () => {
    const d = deferred()
    render(
      <LoadingButton onPress={() => d.promise} loadingLabel="저장 중">
        저장
      </LoadingButton>,
    )
    fireEvent.click(screen.getByRole('button', { name: '저장' }))

    const button = screen.getByRole('button', { name: '저장 중' })
    expect(button).toBeDisabled()
    expect(button.querySelector('.spin')).not.toBeNull()
    expect(screen.getByRole('progressbar', { name: '진행 중' })).toBeInTheDocument()

    await act(async () => d.resolve())
    expect(screen.getByRole('button', { name: '저장' })).toBeEnabled()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
})
