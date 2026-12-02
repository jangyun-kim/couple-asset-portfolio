import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Dropdown } from '../../src/ui/Dropdown'

const options = ['본인', '배우자', '공동']

describe('Dropdown', () => {
  it('reports the chosen value and closes the menu', () => {
    const onChange = vi.fn()
    render(<Dropdown label="명의" value="본인" options={options} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '명의 본인' }))
    expect(screen.getByRole('menuitemradio', { name: '본인' })).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(screen.getByRole('menuitemradio', { name: '배우자' }))

    expect(onChange).toHaveBeenCalledWith('배우자')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('closes on outside touch without changing', () => {
    const onChange = vi.fn()
    render(<Dropdown label="명의" value="본인" options={options} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '명의 본인' }))
    fireEvent.click(document.querySelector('.mback')!)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('shows the label of a [value, label] option', () => {
    render(<Dropdown label="범위" value="all" options={[['all', '전체']]} onChange={() => {}} />)
    expect(screen.getByRole('button', { name: '범위 전체' })).toBeInTheDocument()
  })

  it.each([
    [100, false],
    [700, true],
  ])('opens above or below depending on space (button top %i)', (top, above) => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      { top, bottom: top + 58, left: 16, right: 374, width: 358, height: 58 } as DOMRect,
    )
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200)
    vi.stubGlobal('innerHeight', 800)
    render(<Dropdown label="명의" value="본인" options={options} onChange={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '명의 본인' }))
    const menu = screen.getByRole('menu')
    expect(parseFloat(menu.style.top) < top).toBe(above)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
})
