import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import type { Repository } from '../../src/data/repository'
import type { Asset } from '../../src/domain/types'
import { click, demo, dialog, main, open, openCategory, type, viewer } from './helpers'

const noSamsung = () => {
  const { 'asset-samsung': _, ...quotes } = DEMO.quotes
  return quotes
}

const deleteButton = (row: RegExp) => screen.getByRole('button', { name: row }).closest('.swipe')!.querySelector<HTMLElement>('.swdel')!

describe('stock detail', () => {
  it('shows value, gain, rate, holdings and the quote note', async () => {
    await open()
    await openCategory('주식')
    expect(screen.getByRole('button', { name: '‹ 우리 자산' })).toBeInTheDocument()
    expect(main()).toHaveTextContent('전체 평가금액6,200만원')
    expect(main()).toHaveTextContent('+936만원 (+17.8%)')
    expect(main()).toHaveTextContent('국내 종목')
    expect(main()).toHaveTextContent('해외 종목')
    const apple = screen.getByRole('button', { name: /^A?Apple/ })
    expect(apple).toHaveTextContent('본인 · 40주 · $250')
    expect(apple).toHaveTextContent('1,400만원')
    expect(within(apple).getByText('+31.6%')).toHaveClass('up')
    expect(main()).toHaveTextContent('지연 시세 · 원/달러 1,400원 적용')
  })

  it('switches between all, domestic and overseas', async () => {
    const { container } = await open()
    await openCategory('주식')
    expect(screen.getByRole('button', { name: '국내 43.5%' })).toBeInTheDocument()
    await click('해외')
    expect(main()).toHaveTextContent('해외 평가금액3,500만원')
    expect(main()).not.toHaveTextContent('삼성전자')
    await userEvent.click(screen.getByRole('button', { name: 'VOO 60.0%' }))
    const tip = container.querySelector<HTMLElement>('.tip')!
    expect(tip).toHaveTextContent('배우자 · 25주')
    expect(tip).toHaveTextContent('+15.4%')
  })

  it('opens a market from the donut detail card', async () => {
    const { container } = await open()
    await openCategory('주식')
    await userEvent.click(screen.getByRole('button', { name: '국내 43.5%' }))
    const tip = container.querySelector<HTMLElement>('.tip')!
    expect(tip).toHaveTextContent('2,700만원')
    await userEvent.click(within(tip).getByRole('button', { name: '자세히 보기 ›' }))
    expect(main()).toHaveTextContent('국내 평가금액2,700만원')
  })

  it('shows a loss in the down color', async () => {
    await open(demo({ quotes: { ...DEMO.quotes, 'asset-samsung': 50_000 } }))
    await openCategory('주식')
    expect(within(screen.getByRole('button', { name: /^삼?삼성전자/ })).getByText('−23.1%')).toHaveClass('dn')
  })

  it('asks for the current price of an unpriced stock and counts it once entered', async () => {
    await open(demo({ quotes: noSamsung() }))
    await openCategory('주식')
    expect(main()).toHaveTextContent('전체 평가금액4,700만원')
    const row = screen.getByRole('button', { name: /삼성전자/ })
    expect(row).toHaveTextContent('시세 없음 · 현재가 입력')
    await userEvent.click(row)
    await type('현재가(원, 선택)', '80,000')
    await click('저장')
    expect(main()).toHaveTextContent('전체 평가금액6,300만원')
    expect(screen.getByRole('button', { name: /삼성전자/ })).toHaveTextContent('80,000원 (직접 입력)')
  })

  it('says on the summary card that unpriced stocks are left out', async () => {
    await open(demo({ quotes: noSamsung() }))
    await openCategory('주식')
    expect(main().querySelector('.card.dc')).toHaveTextContent('시세 없는 종목 1개는 합계에서 뺐습니다')
  })

  it('says the quote is loading, not to type a price, while a new formula is calculated', async () => {
    const base = demo({ quotes: noSamsung() })
    let pending = false
    const repository: Repository = {
      ...base,
      apply: async (m) => {
        const saved = await base.apply(m)
        pending = true
        return saved
      },
      quotesPending: () => pending,
      settle: () => new Promise<null>(() => {}),
    }
    await open(repository)
    await openCategory('주식')
    await userEvent.click(screen.getByRole('button', { name: /삼성전자/ }))
    await click('저장')
    const row = screen.getByRole('button', { name: /삼성전자/ })
    expect(row).toHaveTextContent('시세 불러오는 중')
    expect(row).not.toHaveTextContent('현재가 입력')
  })

  it('names the missing exchange rate', async () => {
    await open(demo({ fx: null }))
    await openCategory('주식')
    expect(screen.getByRole('button', { name: /Apple/ })).toHaveTextContent('환율 없음')
    expect(main()).toHaveTextContent('원/달러 환율을 불러오지 못했습니다')
  })

  it('falls back to the quoted name and then the ticker', async () => {
    const assets = DEMO.assets.map((a) => (a.category === 'stock' ? { ...a, name: '' } : a))
    const { 'asset-voo': _, ...quoteNames } = DEMO.quoteNames
    await open(demo({ assets, quoteNames }))
    await openCategory('주식')
    expect(screen.getByRole('button', { name: /Apple Inc/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^V?VOO/ })).toBeInTheDocument()
  })
})

describe('home', () => {
  it('keeps a category without any price listed', async () => {
    const assets = DEMO.assets.filter((a) => a.category !== 'stock' || a.market === 'OVERSEAS')
    await open(demo({ assets, fx: null }))
    const row = screen.getByRole('button', { name: /주식\s*2개 항목/ })
    expect(row).toHaveTextContent('시세 없음')
    expect(screen.queryByRole('button', { name: /^주식 [\d.]+%$/ })).toBeNull()
    await userEvent.click(row)
    expect(screen.getByRole('heading', { name: '주식' })).toBeInTheDocument()
    expect(main()).toHaveTextContent('Apple')
  })
})

describe('other details', () => {
  it('shows total, items with share or return, maturity and memo', async () => {
    await open()
    await openCategory('예/적금')
    expect(main()).toHaveTextContent('합계4,400만원')
    const deposit = screen.getByRole('button', { name: /정기예금/ })
    expect(deposit).toHaveTextContent('본인 · 예금 · 연 3.4% · 2027.01.15 만기')
    expect(deposit).toHaveTextContent('56.8%')
    expect(screen.getByRole('button', { name: /자유적금/ })).toHaveTextContent('월 50만원')
    await click('‹ 우리 자산')
    await openCategory('연금')
    expect(within(screen.getByRole('button', { name: /연금저축펀드/ })).getByText('+16.7%')).toHaveClass('up')
  })

  it('splits a jeonse deposit into own and borrowed money', async () => {
    await open()
    await openCategory('전세자금')
    expect(main()).toHaveTextContent('2027.09.30 계약 만료')
    expect(main()).toHaveTextContent('보증금 구성')
    expect(main()).toHaveTextContent('내 돈 1억 2,000만원')
    expect(main()).toHaveTextContent('빌린 돈 1억 8,000만원')
    expect(main()).toHaveTextContent('내 돈 40% · 대출 60%')
  })

  it('shows remaining loans and the estimated monthly interest', async () => {
    await open()
    await click(/^−?대출\s*2건/)
    expect(main()).toHaveTextContent('남은 대출1억 9,000만원')
    expect(main()).toHaveTextContent('예상 월 이자 약 61만원')
    expect(screen.getByRole('button', { name: /신용대출/ })).toHaveTextContent('본인 · 신용 · 연 5.2% · 2027.03.10 만기')
    expect(screen.getByRole('button', { name: /전세자금대출/ })).toHaveTextContent('1억 8,000만원')
  })

  it('links a price search for every real estate item', async () => {
    const house: Asset = { id: 'asset-house', category: 'realestate', kind: '아파트', name: '예시 아파트 & 1', ownerId: 'owner-me', memo: '', amount: 1 }
    await open(demo({ assets: [...DEMO.assets, house] }))
    await openCategory('부동산')
    const link = screen.getByRole('link', { name: '예시 아파트 & 1 시세 검색 ›' })
    expect(link).toHaveAttribute('href', `https://search.naver.com/search.naver?query=${encodeURIComponent('예시 아파트 & 1 시세')}`)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('searches a property by region, name and kind, labelled with its name', async () => {
    const house: Asset = { id: 'asset-house', category: 'realestate', kind: '아파트', name: '엘스', region: '잠실', ownerId: 'owner-me', memo: '', amount: 1 }
    await open(demo({ assets: [...DEMO.assets, house] }))
    await openCategory('부동산')
    expect(screen.getByRole('link', { name: '엘스 시세 검색 ›' })).toHaveAttribute(
      'href',
      `https://search.naver.com/search.naver?query=${encodeURIComponent('잠실 엘스 아파트 시세')}`,
    )
  })

  it('filters by owner and hides amounts', async () => {
    await open()
    await openCategory('예/적금')
    await click('배우자')
    expect(main()).toHaveTextContent('합계1,900만원')
    expect(main()).not.toHaveTextContent('정기예금')
    await click('금액 숨기기')
    expect(main()).toHaveTextContent('합계••••••')
  })

  it('deletes a row by swiping, with undo', async () => {
    await open()
    await click(/^−?대출\s*2건/)
    await userEvent.click(deleteButton(/신용대출/))
    expect(main()).not.toHaveTextContent('신용대출')
    expect(screen.getByRole('status')).toHaveTextContent('신용대출 삭제됨')
    await click('실행 취소')
    expect(main()).toHaveTextContent('신용대출')
  })

  it('goes back on a blank tap but not after a sheet backdrop tap', async () => {
    await open()
    await openCategory('현금')
    await click(/생활비 통장/)
    await userEvent.click(dialog().parentElement!)
    expect(screen.getByRole('heading', { name: '현금' })).toBeInTheDocument()
    await userEvent.click(main())
    expect(screen.getByRole('heading', { name: '우리 자산' })).toBeInTheDocument()
  })
})

describe('viewer', () => {
  it('has no add button, swipe delete, edit or owner editor', async () => {
    const { container } = await open(viewer())
    expect(screen.queryByRole('button', { name: '자산 추가' })).toBeNull()
    expect(screen.queryByRole('button', { name: '명의 편집' })).toBeNull()
    await openCategory('예/적금')
    expect(main()).toHaveTextContent('정기예금')
    expect(screen.queryByRole('button', { name: '자산 추가' })).toBeNull()
    expect(screen.queryByRole('button', { name: '명의 편집' })).toBeNull()
    expect(screen.queryByRole('button', { name: /정기예금/ })).toBeNull()
    expect(container.querySelector('.swdel')).toBeNull()
  })

  it('sees an unpriced stock without the input hint', async () => {
    await open({ ...demo({ quotes: noSamsung() }), role: async () => 'viewer' })
    await openCategory('주식')
    expect(main()).toHaveTextContent('시세 없음')
    expect(main()).not.toHaveTextContent('현재가 입력')
  })
})
