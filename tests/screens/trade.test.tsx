import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Shell } from '../../src/App'
import { DEMO } from '../../src/data/demoData'
import { createTradeSource, TradeError, type TradeSource } from '../../src/data/molit'
import type { Repository } from '../../src/data/repository'
import type { Deal } from '../../src/domain/trade'
import type { Asset } from '../../src/domain/types'
import { FormHost } from '../../src/forms/FormHost'
import { StoreProvider } from '../../src/state/store'
import { TradeContext } from '../../src/state/trade'
import { ToastProvider } from '../../src/ui/Toast'
import { fakeMolit, item, rentItem } from '../data/fakeMolit'
import { click, demo, dialog, main, openCategory, pick, type, viewer } from './helpers'
import { render } from '@testing-library/react'

const trade = { sgg: '11710', dong: '예시동', apt: '예시단지', area: 84 }
const home = (patch: Partial<Asset> = {}) =>
  ({ id: 'asset-home', ownerId: DEMO.owners[0]!.id, category: 'realestate', name: '예시 집', kind: '아파트', memo: '', amount: 700_000_000, ...patch }) as Asset
const withHome = (asset: Asset) => demo({ assets: [asset] })

beforeEach(() => localStorage.clear())

async function open(source: TradeSource | null, repository: Repository, screenName = '부동산') {
  render(
    <ToastProvider>
      <TradeContext.Provider value={source}>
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

const source = (molit: ReturnType<typeof fakeMolit>) => createTradeSource({ key: 'test', fetchFn: molit.fetch })!
const card = () => screen.getByRole('region', { name: '예시단지 · 전용 84㎡' })
const openForm = () => userEvent.click(within(main()).getByRole('button', { name: /^.?예시 집/ }))

describe('trade card', () => {
  it('shows the latest deal and the three month average', async () => {
    const molit = fakeMolit({
      '202611': [item({ dealAmount: '80,000', dealDay: '23', floor: '20' })],
      '202609': [item({ dealMonth: '9', dealDay: '10', dealAmount: '60,000' })],
    })
    await open(source(molit), withHome(home({ trade })))
    expect(await within(card()).findByText('11월 23일 · 20층')).toBeInTheDocument()
    expect(card()).toHaveTextContent('최근 실거래8억원')
    expect(card()).toHaveTextContent('3개월 평균7억원')
    expect(card()).toHaveTextContent('2건')
    expect(card()).toHaveTextContent(/국토교통부 실거래가 · \d+월 \d+일 조회/)
    expect(molit.calls).toHaveLength(4)
    // 보여주기만 하고 자산 금액은 그대로다.
    expect(main()).toHaveTextContent('7억원')
    expect(screen.getByRole('link', { name: '예시 집 시세 검색 ›' })).toBeInTheDocument()
  })

  it('looks further back when the last months are empty', async () => {
    const molit = fakeMolit({ '202602': [item({ dealMonth: '2', dealingGbn: '직거래' })] })
    await open(source(molit), withHome(home({ trade })))
    expect(await within(card()).findByText('2월 1일 · 10층 · 직거래')).toBeInTheDocument()
    expect(card()).toHaveTextContent('3개월 평균거래 없음')
    expect(molit.calls).toHaveLength(12)
  })

  it('says so when a year has no deal', async () => {
    await open(source(fakeMolit({})), withHome(home({ trade })))
    expect(await within(card()).findByText('최근 12개월 거래가 없어요.')).toBeInTheDocument()
  })

  it('explains a failure and tries again', async () => {
    const molit = fakeMolit({ '202611': [item({})] })
    molit.fail = 'quota'
    await open(source(molit), withHome(home({ trade })))
    expect(await within(card()).findByText('오늘 조회 한도를 다 썼어요.')).toBeInTheDocument()
    molit.fail = undefined
    await click('다시 시도')
    expect(await within(card()).findByText('11월 1일 · 10층')).toBeInTheDocument()
  })

  it('is shown to a viewer too', async () => {
    await open(source(fakeMolit({ '202611': [item({})] })), { ...viewer(), load: withHome(home({ trade })).load })
    expect(await within(card()).findByText('11월 1일 · 10층')).toBeInTheDocument()
  })

  it.each([
    ['without a key', null, home({ trade })],
    ['for a kind other than apartment', source(fakeMolit({})), home({ trade, kind: '토지' })],
    ['without a link', source(fakeMolit({})), home()],
  ] as const)('is absent %s', async (_, trades, asset) => {
    await open(trades, withHome(asset))
    expect(screen.queryByRole('region', { name: /전용/ })).toBeNull()
  })
})

describe('linking from a lease', () => {
  const lease = () => demo({ assets: [home({ category: 'jeonse', kind: '전세보증금', maturity: '2027-05-05', home: { housing: '아파트' } } as Partial<Asset>)] })

  async function listed(molit: ReturnType<typeof fakeMolit>) {
    await open(source(molit), lease(), '전세자금')
    await openForm()
    await click('실거래가 연결(선택)')
    await pick('시·도', '서울특별시')
    await pick('시·군·구', '송파구')
  }

  it('lists the complexes that were rented, even without a sale', async () => {
    await listed(fakeMolit({}, { '202611': [rentItem({ aptNm: '임대단지' })] }))
    expect(await screen.findByRole('button', { name: /임대단지/ })).toBeInTheDocument()
  })

  it('falls back to the sale list when rents cannot be read', async () => {
    const molit = fakeMolit({ '202611': [item({})] })
    molit.rentFail = true
    await listed(molit)
    expect(await screen.findByRole('button', { name: /예시단지/ })).toBeInTheDocument()
    expect(dialog()).toHaveTextContent('전월세 목록을 불러오지 못해 매매 거래의 단지를 보여드려요.')
  })
})

describe('linking an apartment', () => {
  const molit = () =>
    fakeMolit({ '202611': [item({ excluUseAr: '84.8' }), item({ excluUseAr: '59.9' }), item({ aptNm: '다른단지', umdNm: '다른동' })] })

  async function choose() {
    await click('실거래가 연결(선택)')
    await pick('시·도', '서울특별시')
    await pick('시·군·구', '송파구')
  }

  it('picks district, complex and area, and saves them with the asset', async () => {
    const repository = withHome(home())
    const apply = vi.fn(repository.apply)
    await open(source(molit()), { ...repository, apply })
    await openForm()
    await choose()
    await screen.findByRole('button', { name: /다른단지/ })
    await type('단지 검색', '예시')
    expect(screen.queryByRole('button', { name: /다른단지/ })).toBeNull()
    await click(/^예시단지/)
    await click('전용 84㎡')
    expect(dialog()).toHaveTextContent('실거래가: 예시단지 · 전용 84㎡')
    await click('저장')
    expect(apply.mock.calls[0]![0]).toMatchObject({ type: 'saveAsset', asset: { trade } })
    expect(await within(card()).findByText(/11월 1일/)).toBeInTheDocument()
  })

  it('removes the link', async () => {
    const repository = withHome(home({ trade }))
    const apply = vi.fn(repository.apply)
    await open(source(molit()), { ...repository, apply })
    await openForm()
    await click('연결 해제')
    await click('저장')
    expect(apply.mock.calls[0]![0]).not.toHaveProperty('asset.trade')
  })

  it('keeps the link while other values are edited without a key', async () => {
    const repository = withHome(home({ trade }))
    const apply = vi.fn(repository.apply)
    await open(null, { ...repository, apply })
    await openForm()
    expect(screen.queryByRole('button', { name: /실거래가|연결 해제/ })).toBeNull()
    await type('메모(선택)', '메모')
    await click('저장')
    expect(apply.mock.calls[0]![0]).toMatchObject({ asset: { trade } })
  })

  it('asks to confirm before closing after only the link changed', async () => {
    await open(source(molit()), withHome(home({ trade })))
    await openForm()
    await click('연결 해제')
    const veil = dialog().parentElement!
    await userEvent.click(veil)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('does not let a late answer for an earlier district replace the list', async () => {
    const answers: Record<string, (apt: string) => void> = {}
    const deal = (apt: string): Deal => ({ dong: '예시동', apt, area: 84, floor: 1, price: 1, date: '2026-11-01', direct: false, cancelled: false })
    const slow: TradeSource = {
      months: (sgg) => new Promise((resolve) => (answers[sgg] = (apt) => resolve({ deals: [deal(apt)], fetchedAt: 0 }))),
      rents: () => new Promise(() => {}),
    }
    await open(slow, withHome(home()))
    await openForm()
    await choose()
    await pick('시·군·구', '강남구')
    await act(async () => answers['11680']!('강남단지'))
    await act(async () => answers['11710']!('송파단지'))
    expect(screen.getByRole('button', { name: /강남단지/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /송파단지/ })).toBeNull()
  })

  it('explains a failed list and tries again', async () => {
    let fail = true
    const flaky: TradeSource = {
      months: async () => {
        if (fail) throw new TradeError('실거래가를 불러오지 못했어요.')
        return { deals: [], fetchedAt: 0 }
      },
      rents: async () => ({ deals: [], fetchedAt: 0 }),
    }
    await open(flaky, withHome(home()))
    await openForm()
    await choose()
    await screen.findByText('실거래가를 불러오지 못했어요.')
    fail = false
    await click('다시 시도')
    expect(await screen.findByText('최근 12개월 거래가 있는 단지가 없어요.')).toBeInTheDocument()
  })
})
