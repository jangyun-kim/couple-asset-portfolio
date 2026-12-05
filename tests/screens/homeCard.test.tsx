import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../../src/App'
import { createTradeSource } from '../../src/data/molit'
import type { Repository } from '../../src/data/repository'
import { events } from '../../src/domain/events'
import type { Asset, Loan, Portfolio } from '../../src/domain/types'
import { FormHost } from '../../src/forms/FormHost'
import { StoreProvider } from '../../src/state/store'
import { TradeContext } from '../../src/state/trade'
import { ToastProvider } from '../../src/ui/Toast'
import { fakeMolit, item, rentItem } from '../data/fakeMolit'
import { click, demo, dialog, main, openCategory, viewer } from './helpers'

const trade = { sgg: '11710', dong: '예시동', apt: '예시단지', area: 84 }
const base = { id: 'asset-home', ownerId: 'owner-me', name: '예시 집', memo: '' }
const jeonse = { ...base, category: 'jeonse', kind: '전세보증금', amount: 400_000_000, maturity: '2027-03-15', home: { housing: '아파트' }, trade } as Asset
const monthly = { ...jeonse, kind: '월세보증금', amount: 50_000_000, home: { housing: '아파트', monthly: 800_000 } } as Asset
const presale = {
  ...base,
  category: 'realestate',
  kind: '아파트',
  amount: 70_000_000,
  maturity: '2028-06-01',
  home: { presale: { price: 700_000_000, expected: 800_000_000 } },
} as Asset
const sale = { ...base, category: 'realestate', kind: '아파트', amount: 700_000_000, principal: 600_000_000, trade, home: { signed: '2025-04-02' } } as Asset
const loan: Loan = { id: 'loan-home', ownerId: 'owner-me', name: '예시 대출', kind: '주택담보', memo: '', balance: 250_000_000, rate: 4, assetId: base.id }

const world = (asset: Asset, patch: Partial<Portfolio> = {}) => demo({ assets: [asset], loans: [loan], ...patch })

beforeEach(() => localStorage.clear())

async function open(molit: ReturnType<typeof fakeMolit>, repository: Repository, screenName: string) {
  render(
    <ToastProvider>
      <TradeContext.Provider value={createTradeSource({ key: 'test', fetchFn: molit.fetch })}>
        <StoreProvider repository={repository} today="2026-12-05">
          <FormHost>
            <Shell />
          </FormHost>
        </StoreProvider>
      </TradeContext.Provider>
    </ToastProvider>,
  )
  await screen.findByRole('heading', { name: '우리 자산' })
  await openCategory(screenName)
}

const card = () => screen.getByRole('region', { name: '예시 집 계약' })
const prices = () => screen.getByRole('region', { name: '예시단지 · 전용 84㎡' })

describe('jeonse card', () => {
  const rents = () =>
    fakeMolit(
      {},
      {
        '202611': [rentItem({ deposit: '45,000', dealDay: '20' }), rentItem({ deposit: '41,000', contractType: '갱신' }), rentItem({ contractType: ' ' }), rentItem({ deposit: '3,000', monthlyRent: '150' })],
        '202610': [rentItem({ dealMonth: '10', deposit: '43,000' })],
      },
    )

  it('shows the deposit, its loans and the days left', async () => {
    await open(rents(), world(jeonse), '전세자금')
    expect(card()).toHaveTextContent('예시 집 · 전세')
    expect(card()).toHaveTextContent('보증금4억원')
    expect(card()).toHaveTextContent('내 돈 1억 5,000만원 · 대출 2억 5,000만원')
    expect(card()).toHaveTextContent('계약 만료2027.03.15 · D-100')
  })

  it('compares new and renewed averages with the deposit apart', async () => {
    await open(rents(), world(jeonse), '전세자금')
    expect(await within(prices()).findByText('11월 20일 · 10층 · 신규')).toBeInTheDocument()
    expect(prices()).toHaveTextContent('최근 전세4억 5,000만원')
    expect(prices()).toHaveTextContent('신규 3개월 평균4억 4,000만원2건 · 보증금보다 +4,000만원 (+10.0%)')
    expect(prices()).toHaveTextContent('갱신 3개월 평균4억 1,000만원1건 · 보증금보다 +1,000만원 (+2.5%)')
    expect(prices()).toHaveTextContent('신규·갱신 표시가 없는 1건은 평균에서 뺐어요.')
    expect(screen.queryByRole('button', { name: /반영/ })).toBeNull()
  })

  it('words an equal price correctly', async () => {
    await open(rents(), world({ ...jeonse, amount: 410_000_000 } as Asset), '전세자금')
    expect(await within(prices()).findByText('보증금과 같아요')).toBeInTheDocument()
  })

  it('keeps the contract on screen when rents cannot be read', async () => {
    const molit = rents()
    molit.rentFail = true
    await open(molit, world(jeonse), '전세자금')
    expect(await within(prices()).findByText('실거래가를 불러오지 못했어요.')).toBeInTheDocument()
    expect(card()).toHaveTextContent('보증금4억원')
  })
})

describe('monthly rent card', () => {
  it('shows the rent and only the latest monthly deal', async () => {
    const molit = fakeMolit({}, { '202611': [rentItem({ deposit: '3,000', monthlyRent: '150' }), rentItem({ dealDay: '20' })] })
    await open(molit, world(monthly), '전세자금')
    expect(card()).toHaveTextContent('예시 집 · 월세')
    expect(card()).toHaveTextContent('월세80만원')
    expect(await within(prices()).findByText('11월 1일 · 10층 · 신규')).toBeInTheDocument()
    expect(prices()).toHaveTextContent('최근 월세보증금 3,000만원 / 월 150만원')
    expect(prices()).not.toHaveTextContent('평균')
    expect(prices()).not.toHaveTextContent('보다')
  })
})

describe('presale card', () => {
  it('shows what is left to pay and the move-in day', async () => {
    await open(fakeMolit({}), world(presale), '부동산')
    expect(card()).toHaveTextContent('예시 집 · 분양')
    expect(card()).toHaveTextContent('분양가7억원')
    expect(card()).toHaveTextContent('지금까지 낸 돈7,000만원')
    expect(card()).toHaveTextContent('남은 돈6억 3,000만원')
    expect(card()).toHaveTextContent('연결 대출2억 5,000만원')
    expect(card()).toHaveTextContent('입주 예정2028.06.01')
    expect(card()).toHaveTextContent('예상 시세8억원분양가보다 +1억원 (+14.3%)')
    expect(main()).toHaveTextContent('2028.06.01 입주 예정')
  })

  it('opens a filled purchase on moving in and changes nothing until saved', async () => {
    const repository = world(presale)
    const apply = vi.fn(repository.apply)
    await open(fakeMolit({}), { ...repository, apply }, '부동산')
    await click('입주했어요')
    expect(screen.getByRole('button', { name: '거래 형태 매매' })).toBeInTheDocument()
    expect(screen.getByLabelText('매입가(만원, 선택)')).toHaveValue('70,000')
    expect(screen.getByLabelText('현재 평가액(만원)')).toHaveValue('80,000')
    expect(screen.getByLabelText('매입일(선택)')).toHaveValue('2026-12-05')
    await userEvent.click(dialog().parentElement!)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(apply).not.toHaveBeenCalled()
    await click('저장')
    expect(apply.mock.calls[0]![0]).toMatchObject({ existing: true, asset: { id: base.id, amount: 800_000_000, principal: 700_000_000, home: { signed: '2026-12-05' } } })
    expect(apply.mock.calls[0]![0]).not.toHaveProperty('asset.maturity')
    expect(card()).toHaveTextContent('예시 집 · 매매')
  })

  it('is a schedule of its own', () => {
    const [event] = events({ ...({} as Portfolio), assets: [presale], loans: [], schedules: [] }, 'all', '2026-12-05')
    expect(event).toMatchObject({ kind: 'movein', title: '예시 집 입주 예정' })
    expect(event!.todo.length).toBeGreaterThan(0)
  })
})

describe('purchase card', () => {
  const sales = () => fakeMolit({ '202611': [item({ dealAmount: '80,000' })], '202610': [item({ dealMonth: '10', dealAmount: '76,000' })] })

  it('compares the price paid with the latest deal and the average', async () => {
    await open(sales(), world(sale), '부동산')
    expect(card()).toHaveTextContent('예시 집 · 매매')
    expect(card()).toHaveTextContent('매입가6억원')
    expect(card()).toHaveTextContent('매입일2025.04.02')
    expect(card()).toHaveTextContent('현재 평가액7억원매입가보다 +1억원 (+16.7%)')
    expect(await within(prices()).findByText(/11월 1일/)).toBeInTheDocument()
    expect(prices()).toHaveTextContent('매입가보다 +2억원 (+33.3%)')
    expect(prices()).toHaveTextContent('2건 · 직거래 제외 · 매입가보다 +1억 8,000만원 (+30.0%)')
  })

  it('takes the average as the value only when pressed', async () => {
    const repository = world(sale)
    const apply = vi.fn(repository.apply)
    await open(sales(), { ...repository, apply }, '부동산')
    const button = await screen.findByRole('button', { name: '3개월 평균을 평가액에 반영' })
    expect(apply).not.toHaveBeenCalled()
    await userEvent.click(button)
    expect(apply.mock.calls[0]![0]).toEqual({ type: 'revalue', id: base.id, trade, amount: 780_000_000 })
    expect(await screen.findByText('평가액에 반영했어요')).toBeInTheDocument()
    expect(card()).toHaveTextContent('현재 평가액7억 8,000만원')
  })

  it('compares nothing without a price paid', async () => {
    await open(sales(), world({ ...sale, principal: undefined } as Asset), '부동산')
    expect(await within(prices()).findByText(/11월 1일/)).toBeInTheDocument()
    expect(card()).not.toHaveTextContent('보다')
  })

  it('hides differences entirely, since a rate against a public price gives the amount away', async () => {
    await open(sales(), world(sale), '부동산')
    await within(prices()).findByText(/11월 1일/)
    await click('금액 숨기기')
    expect(card().textContent).not.toMatch(/[+−%]|억|같아요/)
    expect(card()).toHaveTextContent('매입가보다 ••••••')
    expect(card().querySelector('.up, .dn')).toBeNull()
  })

  it('offers no changes to a viewer', async () => {
    await open(sales(), { ...viewer(), load: world(sale).load }, '부동산')
    expect(await within(prices()).findByText(/11월 1일/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /반영|입주했어요/ })).toBeNull()
  })
})
