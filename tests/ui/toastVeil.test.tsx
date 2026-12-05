import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider, useToast, type ShowToast } from '../../src/ui/Toast'

let show: ShowToast
function Grab() {
  show = useToast()
  return null
}

const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const shown = () => screen.getByRole('status').classList.contains('show')

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  document.body.classList.remove('veiled')
})

describe('toast under the cover', () => {
  it('does not use up its time while the screen is covered', () => {
    render(
      <ToastProvider>
        <Grab />
      </ToastProvider>,
    )
    document.body.classList.add('veiled')
    act(() => show('알림'))
    pass(60_000)
    expect(shown()).toBe(true)
    document.body.classList.remove('veiled')
    pass(2_000)
    expect(shown()).toBe(true)
    pass(200)
    expect(shown()).toBe(false)
  })
})
