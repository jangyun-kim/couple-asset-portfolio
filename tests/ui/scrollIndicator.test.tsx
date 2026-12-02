import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScrollIndicator } from '../../src/ui/ScrollIndicator'

function scroller(scrollHeight: number, clientHeight: number) {
  const el = document.createElement('div')
  Object.defineProperties(el, {
    scrollHeight: { value: scrollHeight },
    clientHeight: { value: clientHeight },
  })
  document.body.append(el)
  return el
}

describe('ScrollIndicator', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  const setup = () => {
    const { container } = render(<ScrollIndicator />)
    return container.querySelector('.sbar')!
  }

  it('shows on scroll and hides after 800ms', () => {
    const bar = setup()
    const el = scroller(1000, 400)
    expect(bar).not.toHaveClass('show')

    fireEvent.scroll(el)
    expect(bar).toHaveClass('show')
    act(() => vi.advanceTimersByTime(799))
    expect(bar).toHaveClass('show')
    act(() => vi.advanceTimersByTime(1))
    expect(bar).not.toHaveClass('show')
  })

  it('ignores areas that only scroll horizontally', () => {
    const bar = setup()
    fireEvent.scroll(scroller(40, 40))
    expect(bar).not.toHaveClass('show')
  })
})
