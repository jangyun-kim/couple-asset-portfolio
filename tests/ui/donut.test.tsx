import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Donut, tipPosition } from '../../src/ui/Donut'

const segments = [
  { id: 'a', label: '주식', value: 75, color: '#000' },
  { id: 'b', label: '현금', value: 25, color: '#111' },
]

const ui = () => (
  <>
    <Donut segments={segments} center={['총자산', '100원']} renderDetail={(id) => <button type="button">상세 {id}</button>} />
    <p>바깥</p>
  </>
)

const seg = (name: RegExp) => screen.getByRole('button', { name })

describe('Donut', () => {
  it('floats a detail card for the pressed segment and highlights it', async () => {
    const { container } = render(ui())
    expect(container.querySelector('[data-overlay]')).toBeNull()
    await userEvent.click(seg(/주식/))
    const tip = container.querySelector('.tip')!
    expect(tip).toHaveAttribute('data-overlay')
    expect(tip).toHaveClass('show')
    expect(tip).toHaveTextContent('주식75.0%')
    expect(tip).toHaveTextContent('상세 a')
    expect(seg(/주식/)).toHaveClass('hot')
    expect(container.querySelector('.dw')).toHaveClass('sel')
  })

  it('switches segment, stays open on its own card, closes on the same segment', async () => {
    const { container } = render(ui())
    await userEvent.click(seg(/주식/))
    await userEvent.click(seg(/현금/))
    expect(container.querySelector('.tip')).toHaveTextContent('상세 b')
    await userEvent.click(screen.getByRole('button', { name: '상세 b' }))
    expect(container.querySelector('.tip')).not.toBeNull()
    await userEvent.click(seg(/현금/))
    expect(container.querySelector('.tip')).toBeNull()
    expect(container.querySelector('.dw')).not.toHaveClass('sel')
  })

  it('closes on an outside press and works from the keyboard', async () => {
    const { container } = render(ui())
    seg(/주식/).focus()
    await userEvent.keyboard('{Enter}')
    expect(container.querySelector('.tip')).not.toBeNull()
    await userEvent.click(screen.getByText('바깥'))
    expect(container.querySelector('.tip')).toBeNull()
  })

  it('keeps the card inside the donut area', () => {
    const wrap = { width: 326, height: 220 }
    const tip = { width: 182, height: 180 }
    for (const mid of [
      { x: 180, y: 100 },
      { x: 20, y: 100 },
      { x: 100, y: 20 },
      { x: 100, y: 180 },
    ]) {
      const { left, top } = tipPosition(mid, wrap, tip)
      expect(left).toBeGreaterThanOrEqual(0)
      expect(left + tip.width).toBeLessThanOrEqual(wrap.width)
      expect(top).toBeGreaterThanOrEqual(0)
      expect(top + tip.height).toBeLessThanOrEqual(wrap.height)
    }
    expect(tipPosition({ x: 20, y: 100 }, wrap, tip).left).toBe(0)
    expect(tipPosition({ x: 180, y: 100 }, wrap, tip).left).toBe(144)
    // 카드가 더 크면 위에 맞춘다.
    expect(tipPosition({ x: 100, y: 180 }, wrap, { width: 400, height: 300 })).toEqual({ left: 0, top: 0 })
  })
})
