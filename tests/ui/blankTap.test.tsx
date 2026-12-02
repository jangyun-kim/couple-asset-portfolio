import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Dropdown } from '../../src/ui/Dropdown'
import { SearchBar } from '../../src/ui/SearchBar'
import { useBlankTap } from '../../src/ui/useBlankTap'

function Screen({ onBlank, tip = false }: { onBlank: () => void; tip?: boolean }) {
  const [q, setQ] = useState('')
  const onClick = useBlankTap(onBlank)
  return (
    <main data-testid="screen" onClick={onClick}>
      <div data-testid="blank" />
      <div className="card">
        <div data-testid="in-card" />
      </div>
      <div className="list">
        <div data-testid="in-list" />
      </div>
      <span>글자</span>
      <button type="button">버튼</button>
      <a href="#x">링크</a>
      <input aria-label="입력" />
      {tip && <div data-overlay data-testid="tip" />}
      <Dropdown label="명의" value="본인" options={['본인']} onChange={() => {}} />
      <SearchBar value={q} onChange={setQ} />
    </main>
  )
}

const tap = (el: Element) => {
  fireEvent.pointerDown(el)
  fireEvent.click(el)
}

describe('useBlankTap', () => {
  it('fires on empty space', () => {
    const onBlank = vi.fn()
    render(<Screen onBlank={onBlank} />)
    tap(screen.getByTestId('blank'))
    tap(screen.getByTestId('screen'))
    expect(onBlank).toHaveBeenCalledTimes(2)
  })

  it('does not fire on cards, lists, text, buttons, links or inputs', () => {
    const onBlank = vi.fn()
    render(<Screen onBlank={onBlank} />)
    tap(screen.getByTestId('in-card'))
    tap(screen.getByTestId('in-list'))
    tap(screen.getByText('글자'))
    tap(screen.getByRole('button', { name: '버튼' }))
    tap(screen.getByRole('link', { name: '링크' }))
    tap(screen.getByRole('textbox', { name: '입력' }))
    expect(onBlank).not.toHaveBeenCalled()
  })

  it('skips the touch that closes an open overlay', () => {
    const onBlank = vi.fn()
    const view = render(<Screen onBlank={onBlank} tip />)
    // the overlay closes between pointerdown and click
    fireEvent.pointerDown(screen.getByTestId('blank'))
    view.rerender(<Screen onBlank={onBlank} />)
    fireEvent.click(screen.getByTestId('blank'))
    expect(onBlank).not.toHaveBeenCalled()

    tap(screen.getByTestId('blank'))
    expect(onBlank).toHaveBeenCalledTimes(1)
  })

  it('ignores the dropdown menu backdrop', () => {
    const onBlank = vi.fn()
    render(<Screen onBlank={onBlank} />)
    tap(screen.getByRole('button', { name: '명의 본인' }))
    tap(document.querySelector('.mback')!)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onBlank).not.toHaveBeenCalled()
  })

  it('first closes an empty search box', () => {
    const onBlank = vi.fn()
    render(<Screen onBlank={onBlank} />)
    tap(screen.getByRole('button', { name: '검색 열기' }))
    tap(screen.getByTestId('blank'))
    expect(screen.getByRole('button', { name: '검색 열기' })).toHaveAttribute('aria-expanded', 'false')
    expect(onBlank).not.toHaveBeenCalled()
    tap(screen.getByTestId('blank'))
    expect(onBlank).toHaveBeenCalledTimes(1)
  })
})

describe('SearchBar', () => {
  it('expands, focuses, searches and closes with the close button', () => {
    render(<Screen onBlank={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '검색 열기' }))
    const input = screen.getByRole('searchbox', { name: '검색' })
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: '예금' } })
    expect(input).toHaveValue('예금')

    tap(screen.getByTestId('blank'))
    expect(screen.getByRole('button', { name: '검색 열기' })).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(screen.getByRole('button', { name: '검색 닫기' }))
    expect(screen.getByRole('button', { name: '검색 열기' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('searchbox')).toBeNull()
  })
})
