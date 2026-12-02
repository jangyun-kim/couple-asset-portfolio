import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Field } from '../../src/ui/Field'
import { List, Row } from '../../src/ui/List'
import { ProgressBar } from '../../src/ui/ProgressBar'
import { Segmented } from '../../src/ui/Segmented'
import { Switch } from '../../src/ui/Switch'
import { TabBar } from '../../src/ui/TabBar'
import { ToastProvider, useToast } from '../../src/ui/Toast'
import { usePress } from '../../src/ui/usePress'

describe('Segmented', () => {
  it('marks the selection and reports changes', () => {
    const onChange = vi.fn()
    render(<Segmented value={3} options={[[3, '3개월'], [6, '6개월']]} onChange={onChange} />)
    expect(screen.getByRole('button', { name: '3개월' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: '6개월' }))
    expect(onChange).toHaveBeenCalledWith(6)
  })
})

describe('TabBar', () => {
  it('moves the drop to the selected tab', () => {
    const onChange = vi.fn()
    const view = render(<TabBar value="home" onChange={onChange} />)
    const drop = view.container.querySelector<HTMLElement>('.drop')!
    expect(drop).not.toHaveClass('go')
    fireEvent.click(screen.getByRole('button', { name: '일정' }))
    expect(onChange).toHaveBeenCalledWith('plan')
    view.rerender(<TabBar value="plan" onChange={onChange} />)
    expect(screen.getByRole('button', { name: '일정' })).toHaveAttribute('aria-current', 'page')
    expect(drop.style.getPropertyValue('--i')).toBe('2')
    expect(drop).toHaveClass('go')
  })
})

describe('Field', () => {
  it('labels the input, reports changes and shows errors', () => {
    const onChange = vi.fn()
    render(<Field label="금액(만원)" type="decimal" value="" onChange={onChange} error="숫자를 입력하세요" />)
    const input = screen.getByLabelText('금액(만원)')
    expect(input).toHaveAttribute('inputmode', 'decimal')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('숫자를 입력하세요')
    fireEvent.change(input, { target: { value: '1,200' } })
    expect(onChange).toHaveBeenCalledWith('1,200')
  })

  it.each(['date', 'month'] as const)('uses the native %s input', (type) => {
    render(<Field label="날짜" type={type} value="" onChange={() => {}} />)
    expect(screen.getByLabelText('날짜')).toHaveAttribute('type', type)
  })
})

describe('List and Switch', () => {
  it('makes clickable rows buttons and static rows plain', () => {
    const onClick = vi.fn()
    render(
      <List>
        <Row title="정기예금" sub="본인" value="100만원" onClick={onClick} />
        <Row title="안내" />
      </List>,
    )
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /정기예금/ }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('toggles', () => {
    const onChange = vi.fn()
    render(<Switch label="주거 자산 빼고 보기" checked={false} onChange={onChange} />)
    const sw = screen.getByRole('switch', { name: '주거 자산 빼고 보기' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(sw)
    expect(onChange).toHaveBeenCalledWith(true)
  })
})

describe('ProgressBar', () => {
  it('renders nothing until first active and completes afterwards', () => {
    const view = render(<ProgressBar active={false} />)
    expect(document.querySelector('.prog')).toBeNull()
    view.rerender(<ProgressBar active />)
    expect(document.querySelector('.prog')).toHaveClass('run')
    view.rerender(<ProgressBar active={false} />)
    expect(document.querySelector('.prog')).toHaveClass('done')
  })
})

describe('usePress', () => {
  it('marks a button while it is held', () => {
    function Root() {
      usePress()
      return <button type="button">누름</button>
    }
    render(<Root />)
    const button = screen.getByRole('button')
    fireEvent.pointerDown(button)
    expect(button).toHaveAttribute('data-pressed')
    fireEvent.pointerCancel(window)
    expect(button).not.toHaveAttribute('data-pressed')
  })
})

describe('useToast', () => {
  afterEach(() => vi.useRealTimers())

  function setup(run = vi.fn()) {
    vi.useFakeTimers()
    function Buttons() {
      const toast = useToast()
      return (
        <>
          <button type="button" onClick={() => toast('저장했습니다')}>a</button>
          <button type="button" onClick={() => toast('삭제됨', { label: '실행 취소', run })}>b</button>
        </>
      )
    }
    render(
      <ToastProvider>
        <Buttons />
      </ToastProvider>,
    )
    return { run, status: screen.getByRole('status') }
  }
  const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms))

  it('hides a plain message after 2.2s', () => {
    const { status } = setup()
    fireEvent.click(screen.getByText('a'))
    advance(2199)
    expect(status).toHaveClass('show')
    advance(1)
    expect(status).not.toHaveClass('show')
    advance(500)
    expect(status).toHaveTextContent('')
  })

  it('keeps a message with an action for 4.5s', () => {
    const { status } = setup()
    fireEvent.click(screen.getByText('b'))
    advance(4499)
    expect(status).toHaveClass('show')
    advance(1)
    expect(status).not.toHaveClass('show')
    expect(screen.queryByRole('button', { name: '실행 취소' })).toBeNull()
  })

  it('runs the action once and hides', () => {
    const { run, status } = setup()
    fireEvent.click(screen.getByText('b'))
    fireEvent.click(screen.getByRole('button', { name: '실행 취소' }))
    expect(run).toHaveBeenCalledTimes(1)
    expect(status).not.toHaveClass('show')
  })

  it('restarts the timer for a newer message', () => {
    const { status } = setup()
    fireEvent.click(screen.getByText('a'))
    advance(2000)
    fireEvent.click(screen.getByText('a'))
    advance(2000)
    expect(status).toHaveClass('show')
  })
})
