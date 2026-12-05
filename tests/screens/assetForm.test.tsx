import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import type { Repository } from '../../src/data/repository'
import type { Mutation } from '../../src/domain/mutations'
import type { Asset } from '../../src/domain/types'
import { useOpenForm, type FormRequest } from '../../src/state/forms'
import { useStore } from '../../src/state/store'
import { click, demo, dialog, main, open, openCategory, pick, type } from './helpers'

const labels = () => [...dialog().querySelectorAll('.body label, .body .label')].map((x) => x.textContent)

const COMMON = ['종류', '구분']
const FIELDS: [string, string[]][] = [
  ['주식', [...COMMON, '종목 이름 검색', '종목명(선택)', '명의', '종목코드', '보유 수량', '평균 매수가(원)', '현재가(원, 선택)', '메모(선택)']],
  ['투자', [...COMMON, '이름', '명의', '현재 평가금액(만원)', '원금(만원, 선택)', '메모(선택)']],
  ['예/적금', [...COMMON, '이름', '명의', '금액(만원)', '금리(%, 선택)', '만기일(선택)', '메모(선택)']],
  ['연금', [...COMMON, '이름', '명의', '현재 평가금액(만원)', '원금(만원, 선택)', '메모(선택)']],
  ['부동산', ['종류', '거래 형태', '주택 유형', '지역(선택)', '이름', '명의', '보증금(만원)', '계약일(선택)', '계약 만료일', '메모(선택)']],
  ['현금', [...COMMON, '이름', '명의', '금액(만원)', '메모(선택)']],
  ['기타', [...COMMON, '이름', '명의', '금액(만원)', '메모(선택)']],
  ['대출', [...COMMON, '이름', '명의', '잔액(만원)', '금리(%)', '만기일(선택)', '연결 자산(선택)', '메모(선택)']],
]

function spy(base = demo()) {
  const apply = vi.fn(base.apply)
  return { repository: { ...base, apply }, apply }
}

const saves = (apply: { mock: { calls: [Mutation][] } }) => apply.mock.calls.map(([m]) => m)

const tapVeil = () => {
  const veil = dialog().parentElement!
  fireEvent.pointerDown(veil)
  fireEvent.click(veil)
}

async function addCash(name: string, amount: string) {
  await click('자산 추가')
  await pick('종류', '현금')
  await type('이름', name)
  await type('금액(만원)', amount)
}

describe('asset form', () => {
  it('shows the fields of each kind', async () => {
    await open()
    await click('자산 추가')
    expect(dialog()).toHaveAccessibleName('자산 추가')
    let current = '주식'
    for (const [kind, fields] of FIELDS) {
      if (kind !== current) await pick('종류', kind)
      current = kind
      expect(labels(), kind).toEqual(fields)
    }
  })

  it('keeps the entered values when the checked kind is tapped again', async () => {
    await open()
    await click('자산 추가')
    await pick('구분', '해외')
    await pick('종류', '주식')
    expect(screen.getByRole('button', { name: '구분 해외' })).toBeInTheDocument()
    await pick('종류', '대출')
    await type('금리(%)', '4')
    await pick('종류', '대출')
    expect(screen.getByLabelText('금리(%)')).toHaveValue('4')
  })

  it('switches the price currency for overseas stocks', async () => {
    await open()
    await click('자산 추가')
    await pick('구분', '해외')
    expect(labels()).toContain('티커')
    expect(labels()).toContain('평균 매수가($)')
    expect(labels()).toContain('현재가($, 선택)')
  })

  it('shows errors and saves nothing for bad input', async () => {
    const { repository, apply } = spy()
    await open(repository)
    await click('자산 추가')
    await type('종목코드', '")')
    await type('보유 수량', '0')
    await type('평균 매수가(원)', '100')
    await click('저장')
    expect(screen.getByLabelText('종목코드')).toHaveAccessibleDescription('종목코드 6자리를 확인해 주세요')
    expect(screen.getByLabelText('보유 수량')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('평균 매수가(원)')).not.toHaveAttribute('aria-invalid')
    await pick('종류', '현금')
    await type('이름', '새 통장')
    await type('금액(만원)', 'abc')
    await click('저장')
    expect(screen.getByLabelText('금액(만원)')).toHaveAttribute('aria-invalid', 'true')
    expect(dialog()).toBeInTheDocument()
    expect(apply).not.toHaveBeenCalled()
  })

  it('saves 1,200 만원 as won and shows the category it was added to', async () => {
    const { repository, apply } = spy()
    await open(repository)
    await addCash('새 통장', '1,200')
    await click('저장')
    expect(saves(apply)).toMatchObject([{ type: 'saveAsset', asset: { category: 'cash', amount: 12_000_000, ownerId: 'owner-me' } }])
    expect(saves(apply)[0]).not.toHaveProperty('existing')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('저장했습니다')
    expect(screen.getByRole('heading', { name: '현금' })).toBeInTheDocument()
    expect(main()).toHaveTextContent('새 통장')
    expect(main()).toHaveTextContent('2,000만원')
  })

  it('preselects the category of the screen and the selected owner', async () => {
    await open()
    await click('배우자')
    await openCategory('연금')
    await click('자산 추가')
    expect(screen.getByRole('button', { name: '종류 연금' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '명의 배우자' })).toBeInTheDocument()
  })

  it('opens from another screen with a preset and stays there after saving', async () => {
    function Opener({ request }: { request: FormRequest }) {
      const openForm = useOpenForm()
      return useStore().nav.name === 'check' ? (
        <button type="button" onClick={() => openForm(request)}>
          열기
        </button>
      ) : null
    }
    await open(demo(), <Opener request={{ kind: 'add', category: 'stock', market: 'OVERSEAS' }} />)
    await click('점검')
    await click('열기')
    expect(screen.getByRole('button', { name: '구분 해외' })).toBeInTheDocument()
    await type('티커', 'msft')
    await type('보유 수량', '1')
    await type('평균 매수가($)', '400')
    await click('저장')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { name: '재무 점검' })).toBeInTheDocument()
  })

  it('preselects from a metric screen', async () => {
    function Opener() {
      const { go, nav } = useStore()
      return nav.name === 'home' ? (
        <button type="button" onClick={() => go({ name: 'metric', id: 'abroad' })}>
          지표로
        </button>
      ) : null
    }
    await open(demo(), <Opener />)
    await click('지표로')
    await click('자산 추가')
    expect(screen.getByRole('button', { name: '종류 주식' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '구분 해외' })).toBeInTheDocument()
  })

  it('is dirty only while the values differ', async () => {
    await open()
    await click('자산 추가')
    await type('보유 수량', '1')
    tapVeil()
    expect(dialog()).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('저장하거나 취소해 주세요')
    await type('보유 수량', '')
    await pick('종류', '대출')
    await pick('종류', '주식')
    tapVeil()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the input on failure and retries with the same id without duplicating', async () => {
    const base = demo()
    let fail = true
    const apply = vi.fn((m: Mutation) => (fail ? Promise.reject(new Error('x')) : base.apply(m)))
    await open({ ...base, apply })
    await addCash('새 통장', '5')
    await click('저장')
    expect(await screen.findByText('저장하지 못했습니다')).toBeInTheDocument()
    expect(screen.getByLabelText('이름')).toHaveValue('새 통장')
    fail = false
    await click('저장')
    expect(screen.queryByRole('dialog')).toBeNull()
    const ids = saves(apply).map((m) => (m.type === 'saveAsset' ? m.asset.id : ''))
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/)
    expect(screen.getAllByRole('button', { name: /새 통장/ })).toHaveLength(1)
  })

  it('ignores a second tap while saving', async () => {
    const base = demo()
    let release = () => {}
    const apply = vi.fn(async (m: Mutation) => {
      await new Promise<void>((resolve) => (release = resolve))
      return base.apply(m)
    })
    await open({ ...base, apply })
    await addCash('새 통장', '5')
    const save = screen.getByRole('button', { name: '저장' })
    // 저장은 앞선 작업 뒤에 시작하므로 한 번 기다린 다음 끝낸다.
    await act(async () => {
      fireEvent.click(save)
      fireEvent.click(save)
    })
    expect(screen.getByRole('button', { name: /저장 중/ })).toBeDisabled()
    await act(async () => release())
    expect(apply).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('edits an item from its row, keeping the current route', async () => {
    const { repository, apply } = spy()
    await open(repository)
    await openCategory('예/적금')
    await click(/^예?정기예금/)
    expect(dialog()).toHaveAccessibleName('예/적금 수정')
    expect(screen.queryByRole('button', { name: /^종류 / })).toBeNull()
    expect(screen.getByLabelText('금액(만원)')).toHaveValue('2,500')
    expect(screen.getByLabelText('금리(%, 선택)')).toHaveValue('3.4')
    expect(screen.getByLabelText('만기일(선택)')).toHaveValue('2027-01-15')
    await type('금액(만원)', '3,000')
    await type('금리(%, 선택)', '')
    await click('저장')
    const [m] = saves(apply)
    expect(m).toMatchObject({ type: 'saveAsset', existing: true, asset: { id: 'asset-deposit', amount: 30_000_000 } })
    expect(m!.type === 'saveAsset' && 'rate' in m!.asset).toBe(false)
    expect(screen.getByRole('heading', { name: '예/적금' })).toBeInTheDocument()
    expect(main()).toHaveTextContent('4,900만원')
  })

  it('deletes from the edit sheet with undo', async () => {
    await open()
    await openCategory('예/적금')
    await click(/^예?정기예금/)
    await userEvent.click(within(dialog()).getByRole('button', { name: '삭제' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(main()).not.toHaveTextContent('정기예금')
    expect(screen.getByRole('status')).toHaveTextContent('정기예금 삭제됨')
    await click('실행 취소')
    expect(main()).toHaveTextContent('정기예금')
  })

  it('opens an edit sheet from search results', async () => {
    await open()
    await click('검색 열기')
    await userEvent.type(screen.getByRole('searchbox', { name: '검색' }), '신용')
    await click(/신용대출/)
    expect(dialog()).toHaveAccessibleName('대출 수정')
    expect(screen.getByLabelText('잔액(만원)')).toHaveValue('1,000')
  })
})

describe('what a save says about the item', () => {
  it('marks an edited loan as existing and restores a deleted one without the mark', async () => {
    const { repository, apply } = spy()
    await open(repository)
    await click(/^−?대출\s*2건/)
    await click(/전세자금대출/)
    await type('금리(%)', '5')
    await click('저장')
    expect(saves(apply)[0]).toMatchObject({ type: 'saveLoan', existing: true })
    await click(/전세자금대출/)
    await userEvent.click(within(dialog()).getByRole('button', { name: '삭제' }))
    await userEvent.click(await screen.findByRole('button', { name: '실행 취소' }))
    await vi.waitFor(() => expect(saves(apply)).toHaveLength(3))
    expect(saves(apply)[2]).toMatchObject({ type: 'saveLoan' })
    expect(saves(apply)[2]).not.toHaveProperty('existing')
    expect(await screen.findByRole('button', { name: /전세자금대출/ })).toBeInTheDocument()
  })
})

describe('real estate form', () => {
  const house: Asset = {
    id: 'asset-house',
    category: 'realestate',
    kind: '주택',
    name: '예시 집',
    region: '예시동',
    ownerId: 'owner-me',
    memo: '',
    amount: 100_000_000,
  }
  const withHouse = () => spy(demo({ assets: [...DEMO.assets, house] }))
  const editHouse = async (repository: Repository) => {
    await open(repository)
    await openCategory('부동산')
    await click(/^부?예시 집/)
  }

  it('saves the region and the chosen kind of a new item', async () => {
    const { repository, apply } = spy()
    await open(repository)
    await click('자산 추가')
    await pick('종류', '부동산')
    await pick('거래 형태', '매매')
    await pick('주택 유형', '오피스텔')
    await type('지역(선택)', ' 예시동 ')
    await type('이름', '예시 타워')
    await type('현재 평가액(만원)', '100')
    await click('저장')
    expect(saves(apply)).toMatchObject([{ asset: { category: 'realestate', kind: '오피스텔', region: '예시동' } }])
  })

  it('stores no region when it is empty or the item moved to another kind', async () => {
    const { repository, apply } = spy()
    await open(repository)
    await click('자산 추가')
    await pick('종류', '부동산')
    await type('지역(선택)', '예시동')
    await pick('종류', '현금')
    await type('이름', '새 통장')
    await type('금액(만원)', '1')
    await click('저장')
    expect(saves(apply)[0]).not.toHaveProperty('asset.region')
  })

  it('keeps the stored 주택 kind and the region when the value is edited', async () => {
    const { repository, apply } = withHouse()
    await editHouse(repository)
    expect(screen.getByLabelText('지역(선택)')).toHaveValue('예시동')
    await type('현재 평가액(만원)', '20,000')
    await click('저장')
    expect(saves(apply)).toMatchObject([{ asset: { kind: '주택', region: '예시동', amount: 200_000_000 } }])
  })

  it('can go back to the stored 주택 kind after choosing another', async () => {
    const { repository, apply } = withHouse()
    await editHouse(repository)
    await pick('주택 유형', '빌라')
    await pick('주택 유형', '주택')
    await pick('주택 유형', '원룸')
    await click('저장')
    expect(saves(apply)).toMatchObject([{ asset: { kind: '원룸', region: '예시동' } }])
  })

  it('removes the region when it is cleared', async () => {
    const { repository, apply } = withHouse()
    await editHouse(repository)
    await type('지역(선택)', '')
    await click('저장')
    expect(saves(apply)[0]).not.toHaveProperty('asset.region')
  })

  it('restores the region when a deletion is undone', async () => {
    const { repository, apply } = withHouse()
    await editHouse(repository)
    await userEvent.click(within(dialog()).getByRole('button', { name: '삭제' }))
    await userEvent.click(await screen.findByRole('button', { name: '실행 취소' }))
    expect(saves(apply).at(-1)).toMatchObject({ type: 'saveAsset', asset: { kind: '주택', region: '예시동' } })
  })

  it('keeps a region stored on another kind of item', async () => {
    const cash: Asset = { ...house, id: 'asset-note', category: 'cash', kind: '입출금', name: '예시 통장' }
    const { repository, apply } = spy(demo({ assets: [...DEMO.assets, cash] }))
    await open(repository)
    await openCategory('현금')
    await click(/예시 통장/)
    expect(screen.queryByLabelText('지역(선택)')).toBeNull()
    await type('금액(만원)', '5')
    await click('저장')
    expect(saves(apply)).toMatchObject([{ asset: { region: '예시동' } }])
  })
})

describe('home contract form', () => {
  const start = async () => {
    const both = spy()
    await open(both.repository)
    await click('자산 추가')
    await pick('종류', '부동산')
    return both
  }

  it('offers one entry for homes', async () => {
    await open()
    await click('자산 추가')
    await click(/^종류 /)
    expect(screen.getByRole('menuitemradio', { name: '부동산' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitemradio', { name: '전세자금' })).toBeNull()
  })

  it('shows the fields of each deal', async () => {
    await start()
    const common = ['종류', '거래 형태', '주택 유형', '지역(선택)', '이름', '명의']
    const fields: [string, string[]][] = [
      ['월세', ['보증금(만원)', '월세(만원, 선택)', '계약일(선택)', '계약 만료일']],
      ['분양', ['분양가(만원)', '지금까지 낸 돈(만원)', '예상 시세(만원, 선택)', '입주 예정일(선택)']],
      ['매매', ['매입가(만원, 선택)', '매입일(선택)', '현재 평가액(만원)']],
      ['전세', ['보증금(만원)', '계약일(선택)', '계약 만료일']],
    ]
    for (const [deal, own] of fields) {
      await pick('거래 형태', deal)
      expect(labels(), deal).toEqual([...common, ...own, '메모(선택)'])
    }
  })

  it('saves a monthly rent as a lease and shows the lease screen', async () => {
    const { repository: _, apply } = await start()
    await pick('거래 형태', '월세')
    await type('이름', '예시 원룸')
    await type('보증금(만원)', '1,000')
    await type('월세(만원, 선택)', '65')
    await type('계약일(선택)', '2026-03-01')
    await type('계약 만료일', '2028-02-28')
    await click('저장')
    expect(saves(apply)[0]).toMatchObject({
      asset: { category: 'jeonse', kind: '월세보증금', amount: 10_000_000, maturity: '2028-02-28', home: { housing: '아파트', monthly: 650_000, signed: '2026-03-01' } },
    })
    expect(screen.getByRole('heading', { name: '전세자금' })).toBeInTheDocument()
  })

  it('saves a presale with the money paid as its value', async () => {
    const { apply } = await start()
    await pick('거래 형태', '분양')
    await type('이름', '예시 분양')
    await click('저장')
    expect(screen.getByLabelText('분양가(만원)')).toHaveAttribute('aria-invalid', 'true')
    await type('분양가(만원)', '70,000')
    await type('지금까지 낸 돈(만원)', '7,000')
    await type('입주 예정일(선택)', '2028-06-01')
    await click('저장')
    const [saved] = saves(apply)
    expect(saved).toMatchObject({ asset: { category: 'realestate', kind: '아파트', amount: 70_000_000, maturity: '2028-06-01', home: { presale: { price: 700_000_000 } } } })
    expect(saved).not.toHaveProperty('asset.principal')
  })

  it('saves a purchase with its price as the cost', async () => {
    const { apply } = await start()
    await pick('거래 형태', '매매')
    await type('이름', '예시 집')
    await type('매입가(만원, 선택)', '60,000')
    await type('현재 평가액(만원)', '66,000')
    await click('저장')
    expect(saves(apply)[0]).toMatchObject({ asset: { category: 'realestate', amount: 660_000_000, principal: 600_000_000 } })
    expect(saves(apply)[0]).not.toHaveProperty('asset.home')
    expect(screen.getByRole('button', { name: /예시 집/ })).toHaveTextContent('+10.0%')
  })

  it('never carries an amount over to a deal where it means something else', async () => {
    await start()
    await type('보증금(만원)', '30,000')
    await type('계약 만료일', '2027-05-05')
    await pick('거래 형태', '월세')
    expect(screen.getByLabelText('보증금(만원)')).toHaveValue('30,000')
    await pick('거래 형태', '매매')
    expect(screen.getByLabelText('현재 평가액(만원)')).toHaveValue('')
    await type('현재 평가액(만원)', '90,000')
    await pick('거래 형태', '분양')
    expect(screen.getByLabelText('지금까지 낸 돈(만원)')).toHaveValue('')
    expect(screen.getByLabelText('입주 예정일(선택)')).toHaveValue('')
    await pick('거래 형태', '전세')
    expect(screen.getByLabelText('보증금(만원)')).toHaveValue('30,000')
    expect(screen.getByLabelText('계약 만료일')).toHaveValue('2027-05-05')
    await pick('거래 형태', '매매')
    expect(screen.getByLabelText('현재 평가액(만원)')).toHaveValue('90,000')
  })

  it('edits a stored lease without adding anything to it', async () => {
    const { repository, apply } = spy()
    await open(repository)
    await openCategory('전세자금')
    await click(/^전?우리집 전세보증금/)
    expect(dialog()).toHaveAccessibleName('부동산 수정')
    expect(screen.getByRole('button', { name: '거래 형태 전세' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '주택 유형 고르기' })).toBeInTheDocument()
    await type('보증금(만원)', '31,000')
    await click('저장')
    expect(saves(apply)[0]).toMatchObject({ asset: { id: 'asset-jeonse', kind: '전세보증금', amount: 310_000_000 } })
    expect(saves(apply)[0]).not.toHaveProperty('asset.home')
  })

  it('moves an edited lease to real estate under the same id when the deal becomes a purchase', async () => {
    const { repository, apply } = spy()
    await open(repository)
    await openCategory('전세자금')
    await click(/^전?우리집 전세보증금/)
    await pick('거래 형태', '매매')
    await type('현재 평가액(만원)', '50,000')
    await click('저장')
    const [saved] = saves(apply)
    expect(saved).toMatchObject({ existing: true, asset: { id: 'asset-jeonse', category: 'realestate', kind: '아파트' } })
    expect(saved).not.toHaveProperty('asset.maturity')
    expect(screen.getByRole('heading', { name: '부동산' })).toBeInTheDocument()
  })

  it('starts as a lease again after another kind was looked at', async () => {
    await open()
    await openCategory('전세자금')
    await click('자산 추가')
    expect(screen.getByRole('button', { name: '종류 부동산' })).toBeInTheDocument()
    await pick('거래 형태', '월세')
    await pick('종류', '현금')
    await pick('종류', '부동산')
    expect(screen.getByRole('button', { name: '거래 형태 전세' })).toBeInTheDocument()
  })
})
