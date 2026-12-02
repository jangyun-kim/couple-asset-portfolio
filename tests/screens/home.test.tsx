import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App, { Shell } from '../../src/App'
import { DEMO } from '../../src/data/demoData'
import { createDemoRepository } from '../../src/data/demoRepository'
import type { Repository } from '../../src/data/repository'
import { FormHost } from '../../src/forms/FormHost'
import { StoreProvider } from '../../src/state/store'
import { ToastProvider } from '../../src/ui/Toast'

async function open(repository: Repository = createDemoRepository(DEMO, '2026-12-02')) {
  const view = render(
    <ToastProvider>
      <StoreProvider repository={repository} today="2026-12-02">
        <FormHost>
          <Shell />
        </FormHost>
      </StoreProvider>
    </ToastProvider>,
  )
  await screen.findByRole('heading', { name: '우리 자산' })
  return view
}

const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
const main = () => screen.getByRole('main')
const tab = () => within(screen.getByRole('navigation')).getByRole('button', { current: 'page' })

describe('welcome', () => {
  it('offers only the demo for now', async () => {
    render(<App today="2026-12-02" />)
    expect(screen.getByRole('button', { name: /시작하기/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /시작하기/ })).toHaveTextContent('준비 중')
    await click('체험하기')
    expect(await screen.findByText('2억 5,200만원')).toBeInTheDocument()
  })
})

describe('home', () => {
  it('shows net worth, change and sections in spec order', async () => {
    await open()
    expect(screen.getByText('2억 5,200만원')).toBeInTheDocument()
    expect(main()).toHaveTextContent('▲ 600만원 (2.4%) 지난달보다')
    expect(main()).toHaveTextContent('총자산4억 4,200만원')
    expect(main()).toHaveTextContent('대출−1억 9,000만원')
    const text = main().textContent!
    const order = ['기준', '우리 자산', '전체', '명의 편집', '순자산', '주거 자산(전세·부동산) 빼고 보기', '자산', '부채', '순자산 추이', '목표', '다가오는 일정', '시세 새로고침']
    let at = 0
    for (const word of order) {
      const found = text.indexOf(word, at)
      expect(found, word).toBeGreaterThanOrEqual(0)
      at = found + word.length
    }
    expect(screen.queryByText(/시세 없는 종목/)).toBeNull()
    expect(screen.getByRole('button', { name: '자산 추가' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '자산 추가' }).closest('.screen')).toBeNull()
    expect(screen.getByRole('navigation').closest('.screen')).toBeNull()
  })

  it('hides every amount', async () => {
    const { container } = await open()
    await click('금액 숨기기')
    await userEvent.click(screen.getByRole('button', { name: /^주식 [\d.]+%$/ }))
    // 목표 이름은 사용자가 쓴 글이라 가리지 않는다.
    let text = container.textContent!
    for (const goal of DEMO.goals) text = text.replaceAll(goal.name, '')
    expect(text).not.toMatch(/\d\s*(억|만원|원)/)
    expect(text).toContain('••••••')
    await click('금액 보기')
    expect(screen.getByText('2억 5,200만원')).toBeInTheDocument()
  })

  it('floats weight, amount, top three and a detail button on a donut segment', async () => {
    const { container } = await open()
    await userEvent.click(screen.getByRole('button', { name: '주식 14.0%' }))
    const tip = container.querySelector<HTMLElement>('.tip')!
    expect(tip).toHaveAttribute('data-overlay')
    expect(tip).toHaveTextContent('14.0%')
    expect(tip).toHaveTextContent('6,200만원')
    expect([...tip.querySelectorAll('.item')].map((x) => x.textContent)).toEqual([
      'VOO 배우자2,100만원',
      '삼성전자 본인1,500만원',
      'Apple 본인1,400만원',
    ])
    expect(tip).toHaveTextContent('외 1개')
    await userEvent.click(within(tip).getByRole('button', { name: '자세히 보기 ›' }))
    expect(screen.getByRole('heading', { name: '주식' })).toBeInTheDocument()
    await click('‹ 우리 자산')
    expect(screen.getByRole('heading', { name: '우리 자산' })).toBeInTheDocument()
  })

  it('excludes housing from the donut and the asset list, never showing loans in the donut', async () => {
    await open()
    expect(screen.queryByRole('button', { name: /^대출 [\d.]+%$/ })).toBeNull()
    expect(screen.getByRole('button', { name: /^전세자금 [\d.]+%$/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: '주거 자산(전세·부동산) 빼고 보기' }))
    expect(screen.queryByRole('button', { name: /전세자금 / })).toBeNull()
    expect(main()).toHaveTextContent('주거 제외 자산1억 4,200만원')
  })

  it('counts unpriced stocks when the exchange rate is missing', async () => {
    await open(createDemoRepository({ ...DEMO, fx: null }, '2026-12-02'))
    expect(screen.getByText(/시세 없는 종목 2개/)).toBeInTheDocument()
  })

  it('filters by owner and drops the trend outside the all view', async () => {
    await open()
    await click('배우자')
    expect(screen.queryByText('순자산 추이')).toBeNull()
    expect(screen.queryByText(/지난달보다/)).toBeNull()
    expect(main()).toHaveTextContent('아직 목표가 없습니다')
    expect(main()).toHaveTextContent('자유적금 만기')
  })

  it('changes the trend range', async () => {
    await open()
    expect(screen.getByRole('img', { name: '순자산 추이 7월부터 12월까지' })).toBeInTheDocument()
    await click('3개월')
    expect(screen.getByRole('img', { name: '순자산 추이 10월부터 12월까지' })).toBeInTheDocument()
  })

  it('searches assets and loans by name, owner and category', async () => {
    await open()
    await click('검색 열기')
    const input = screen.getByRole('searchbox', { name: '검색' })
    const results = () => screen.getByRole('region', { name: '검색 결과' })
    await userEvent.type(input, 'apple')
    expect(results()).toHaveTextContent('Apple')
    expect(screen.queryByText('2억 5,200만원')).toBeNull()
    await userEvent.clear(input)
    await userEvent.type(input, '배우자')
    expect(results()).toHaveTextContent('자유적금')
    expect(results()).not.toHaveTextContent('정기예금')
    await userEvent.clear(input)
    await userEvent.type(input, '대출')
    expect(results()).toHaveTextContent('신용대출')
    expect(results()).toHaveTextContent('−1,000만원')
    await userEvent.clear(input)
    await userEvent.type(input, '예/적금')
    expect(results()).toHaveTextContent('주택청약')
    await userEvent.clear(input)
    await userEvent.type(input, '없는것')
    expect(results()).toHaveTextContent('검색 결과가 없습니다')
    await click('검색 닫기')
    expect(screen.getByText('2억 5,200만원')).toBeInTheDocument()
  })

  it('opens goal, event, category and loan screens', async () => {
    await open()
    expect(main()).toHaveTextContent('순자산 3억 만들기84%')
    expect(main()).toHaveTextContent('남은 금액 4,800만원 · 2028.12까지')
    await click(/순자산 3억 만들기/)
    expect(screen.getByRole('heading', { name: '목표' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '자산 추가' })).toBeNull()
    await click('‹ 우리 자산')

    await click(/정기예금 만기/)
    expect(screen.getByRole('heading', { name: '일정' })).toBeInTheDocument()
    expect(tab()).toHaveTextContent('일정')
    await click('‹ 일정')
    expect(tab()).toHaveTextContent('일정')
    await click('홈')

    await click(/^−?대출\s*2건/)
    expect(screen.getByRole('heading', { name: '대출' })).toBeInTheDocument()
  })

  it('goes back on a blank tap on a detail screen', async () => {
    await open()
    await click(/현금.*개 항목/)
    await userEvent.click(main())
    expect(screen.getByRole('heading', { name: '우리 자산' })).toBeInTheDocument()
  })

  it('switches tabs', async () => {
    await open()
    await click('점검')
    expect(screen.getByRole('heading', { name: '재무 점검' })).toBeInTheDocument()
    expect(tab()).toHaveTextContent('점검')
    await click('‹ 우리 자산')
    expect(tab()).toHaveTextContent('홈')
  })

  it('refreshes quotes', async () => {
    const base = createDemoRepository(DEMO, '2026-12-02')
    const load = vi.fn(base.load)
    await open({ ...base, load })
    load.mockClear()
    await click('시세 새로고침')
    expect(await screen.findByText('시세를 새로 불러왔습니다')).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('reports a failed refresh', async () => {
    const base = createDemoRepository(DEMO, '2026-12-02')
    let fail = false
    await open({ ...base, load: () => (fail ? Promise.reject(new Error('x')) : base.load()) })
    fail = true
    await click('시세 새로고침')
    expect(await screen.findByText('불러오지 못했습니다')).toBeInTheDocument()
  })

  it('hides editing from viewers', async () => {
    await open({ ...createDemoRepository(DEMO, '2026-12-02'), role: async () => 'viewer' })
    expect(screen.queryByRole('button', { name: '자산 추가' })).toBeNull()
    expect(screen.queryByRole('button', { name: '명의 편집' })).toBeNull()
    expect(screen.queryByRole('button', { name: '+ 목표 추가' })).toBeNull()
  })

  it('answers the goal button with a placeholder for now', async () => {
    await open()
    await click('+ 목표 추가')
    expect(screen.getByRole('status')).toHaveTextContent('입력 기능은 준비 중입니다')
  })
})
