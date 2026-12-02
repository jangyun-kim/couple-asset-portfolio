import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sheet } from '../../src/ui/Sheet'
import { ToastProvider } from '../../src/ui/Toast'

function show() {
  const view = render(
    <ToastProvider>
      <Sheet title="자산 추가" onCancel={() => {}} onSave={() => {}}>
        <input aria-label="메모" />
      </Sheet>
    </ToastProvider>,
  )
  return { ...view, veil: screen.getByRole('dialog').parentElement! }
}

function fakeViewport(height: number) {
  const viewport = Object.assign(new EventTarget(), { height, offsetTop: 0 })
  vi.stubGlobal('visualViewport', viewport)
  vi.stubGlobal('innerHeight', 800)
  return viewport
}

const rect = (top: number, bottom: number) => ({ top, bottom }) as DOMRect

afterEach(() => vi.unstubAllGlobals())

describe('Sheet with the on-screen keyboard', () => {
  it('fits the visible area while the keyboard is open', () => {
    const viewport = fakeViewport(800)
    const { veil } = show()
    expect(veil.style.height).toBe('')
    act(() => {
      Object.assign(viewport, { height: 460, offsetTop: 30 })
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(veil.style.height).toBe('460px')
    expect(veil.style.top).toBe('30px')
    expect(veil.style.bottom).toBe('auto')
    act(() => {
      Object.assign(viewport, { height: 800, offsetTop: 0 })
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(veil.style.height).toBe('')
    expect(veil.style.top).toBe('')
  })

  it('scrolls the focused field into the sheet body, keeping the header outside it', () => {
    const viewport = fakeViewport(800)
    show()
    const input = screen.getByLabelText('메모')
    const body = input.closest<HTMLElement>('.body')!
    expect(body.contains(screen.getByRole('button', { name: '저장' }))).toBe(false)
    body.getBoundingClientRect = () => rect(100, 400)
    input.getBoundingClientRect = () => rect(500, 550)
    act(() => input.focus())
    body.scrollTop = 0
    act(() => {
      viewport.height = 460
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(body.scrollTop).toBe(158)
  })

  it('works without visualViewport', () => {
    vi.stubGlobal('visualViewport', undefined)
    const { veil, unmount } = show()
    act(() => screen.getByLabelText('메모').focus())
    expect(veil.style.height).toBe('')
    unmount()
  })
})
