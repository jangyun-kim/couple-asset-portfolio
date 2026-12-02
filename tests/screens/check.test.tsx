import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import type { Mutation } from '../../src/domain/mutations'
import { click, demo, dialog, main, open, pick, type, viewer } from './helpers'

function spied(base = demo()) {
  const apply = vi.fn(base.apply)
  return { repository: { ...base, apply }, apply }
}

const tapVeil = () => {
  const veil = dialog().parentElement!
  fireEvent.pointerDown(veil)
  fireEvent.click(veil)
}

const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) })
const heading = (name: string) => screen.getByRole('heading', { level: 1, name })
const rows = () => [...main().querySelectorAll('.kv')].map((x) => x.textContent)

async function openCheck(repository = demo()) {
  const view = await open(repository)
  await click('점검')
  return view
}

describe('check', () => {
  it('lists every metric with its value and sub text', async () => {
    await openCheck()
    expect(heading('재무 점검')).toBeInTheDocument()
    expect(card('부채 비율')).toHaveTextContent('43.0%')
    expect(card('부채 비율')).toHaveTextContent('총자산 중 빌린 돈의 비율')
    expect(card('투자 비중')).toHaveTextContent('49.3%')
    expect(card('투자 비중')).toHaveTextContent('금융자산 중 주식·투자')
    expect(card('해외 주식 비중')).toHaveTextContent('56.5%')
    expect(card('해외 주식 비중')).toHaveTextContent('주식 중 해외 종목')
    expect(card('연금 자산')).toHaveTextContent('2,000만원')
    expect(card('연금 자산')).toHaveTextContent('금융자산의 14.1%')
    expect(card('비상자금')).toHaveTextContent('2.3개월')
    expect(card('비상자금')).toHaveTextContent('현금 ÷ 월 생활비 350만원')
    expect(card('월 이자')).toHaveTextContent('61만원')
    expect(card('월 이자')).toHaveTextContent('대출 잔액과 금리로 계산한 추정치')
    expect(main()).not.toHaveTextContent('시세 없는 종목')
  })

  it('drops the emergency fund outside the all view', async () => {
    await openCheck()
    await click('본인')
    expect(screen.queryByRole('button', { name: /^비상자금/ })).toBeNull()
    expect(card('월 이자')).toBeInTheDocument()
  })

  it('opens a metric with its calculation, items and reading note, and leaves on a blank tap', async () => {
    await openCheck()
    await userEvent.click(card('부채 비율'))
    expect(heading('부채 비율')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '‹ 재무 점검' })).toBeInTheDocument()
    expect(rows()).toEqual(['대출 합계1억 9,000만원', '총자산4억 4,200만원'])
    expect(main()).toHaveTextContent('포함된 항목')
    expect(main()).toHaveTextContent('전세자금대출공동 · 전세대출 · 연 3.8%')
    expect(main()).toHaveTextContent('신용대출')
    expect(main()).toHaveTextContent('비율이 높을수록 금리 변화와 만기의 영향을 크게 받습니다.')
    await userEvent.click(screen.getByText('총자산'))
    expect(heading('부채 비율')).toBeInTheDocument()
    await userEvent.click(main())
    expect(heading('재무 점검')).toBeInTheDocument()
  })

  it('adds the exchange rate and the pension share rows', async () => {
    await openCheck()
    await userEvent.click(card('해외 주식 비중'))
    expect(rows()).toEqual(['해외 주식3,500만원', '주식 합계6,200만원', '적용 환율1,400원'])
    expect(main()).toHaveTextContent('해외 주식의 원화 금액은 환율에 따라 달라집니다.')
    await click('‹ 재무 점검')
    await userEvent.click(card('연금 자산'))
    expect(rows()).toEqual(['연금 합계2,000만원', '금융자산 (주거·기타 제외)1억 4,200만원', '금융자산 대비14.1%'])
    expect(main()).toHaveTextContent('연금은 중간에 꺼내 쓰면 불이익이 있을 수 있어 따로 보는 것이 좋습니다.')
  })

  it('shows the interest of each loan', async () => {
    await openCheck()
    await userEvent.click(card('월 이자'))
    expect(rows()).toEqual(['전세자금대출57만원', '신용대출4만원', '연간 합계736만원'])
    expect(main()).toHaveTextContent('원금 상환액은 포함하지 않은 이자만의 추정치입니다.')
  })

  it('edits an included item', async () => {
    await openCheck()
    await userEvent.click(card('부채 비율'))
    await click(/신용대출/)
    expect(dialog()).toHaveAccessibleName('대출 수정')
  })

  it('shows a dash when the denominator is zero', async () => {
    await openCheck(demo({ assets: [], loans: [], goals: [], settings: { monthlyExpense: 0 } }))
    for (const name of ['부채 비율', '투자 비중', '해외 주식 비중', '비상자금']) {
      expect(card(name).querySelector('.between')).toHaveTextContent(`${name}—`)
    }
    expect(card('연금 자산')).toHaveTextContent('금융자산의 —')
    await userEvent.click(card('연금 자산'))
    expect(rows()).toContain('금융자산 대비—')
    expect(main()).toHaveTextContent('해당 항목이 없습니다')
  })

  it('warns about unpriced stocks and dashes a missing exchange rate', async () => {
    await openCheck(demo({ fx: null }))
    expect(main()).toHaveTextContent('시세 없는 종목 2개는 합계에서 뺐습니다')
    await userEvent.click(card('해외 주식 비중'))
    expect(main()).toHaveTextContent('시세 없는 종목 2개는 합계에서 뺐습니다')
    expect(rows()).toContain('적용 환율—')
    expect(main()).toHaveTextContent('시세 없음')
  })
})

describe('monthly expense', () => {
  async function openEmergency(repository = demo()) {
    await openCheck(repository)
    await userEvent.click(card('비상자금'))
  }

  it('saves the expense and recalculates the months', async () => {
    const { repository, apply } = spied()
    await openEmergency(repository)
    expect(rows()).toEqual(['현금 합계800만원', '월 생활비 (직접 입력)350만원'])
    await click('월 생활비 수정')
    expect(dialog()).toHaveAccessibleName('월 생활비')
    expect(screen.getByLabelText('월 생활비(만원)')).toHaveValue('350')
    await type('월 생활비(만원)', '200')
    await click('저장')
    expect(apply.mock.calls.map(([m]: [Mutation]) => m)).toEqual([{ type: 'settings', monthlyExpense: 2_000_000 }])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(main()).toHaveTextContent('4.0개월')
    expect(heading('비상자금')).toBeInTheDocument()
  })

  it.each(['0', '', '-1', 'abc', '0.00001'])('refuses %j', async (input) => {
    const { repository, apply } = spied()
    await openEmergency(repository)
    await click('월 생활비 수정')
    await type('월 생활비(만원)', input)
    await click('저장')
    expect(dialog()).toBeInTheDocument()
    expect(dialog()).toHaveTextContent('0보다 큰 금액을 입력해 주세요')
    expect(apply).not.toHaveBeenCalled()
  })

  it('is dirty only while the value differs', async () => {
    await openEmergency()
    await click('월 생활비 수정')
    await type('월 생활비(만원)', '3')
    tapVeil()
    expect(dialog()).toBeInTheDocument()
    await type('월 생활비(만원)', '350')
    tapVeil()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('returns to the list when an owner view has no emergency fund', async () => {
    await openEmergency()
    await click('본인')
    expect(heading('재무 점검')).toBeInTheDocument()
  })
})

describe('add from check screens', () => {
  it('opens the asset form on the tab and stays after saving', async () => {
    await openCheck()
    await click('자산 추가')
    await pick('종류', '현금')
    await type('이름', '새 통장')
    await type('금액(만원)', '5')
    await click('저장')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(heading('재무 점검')).toBeInTheDocument()
  })

  it.each([
    ['부채 비율', ['종류 대출']],
    ['월 이자', ['종류 대출']],
    ['투자 비중', ['종류 주식', '구분 코스피']],
    ['해외 주식 비중', ['종류 주식', '구분 해외']],
    ['연금 자산', ['종류 연금']],
    ['비상자금', ['종류 현금']],
  ])('preselects the kind on %s', async (name, picked) => {
    await openCheck()
    await userEvent.click(card(name))
    await click('자산 추가')
    for (const label of picked) expect(within(dialog()).getByRole('button', { name: label })).toBeInTheDocument()
  })

  it('stays on the metric after saving', async () => {
    await openCheck()
    await userEvent.click(card('연금 자산'))
    await click('자산 추가')
    await type('이름', '새 연금')
    await type('현재 평가금액(만원)', '100')
    await click('저장')
    expect(heading('연금 자산')).toBeInTheDocument()
    expect(main()).toHaveTextContent('새 연금')
    expect(main()).toHaveTextContent('2,100만원')
  })
})

describe('viewer', () => {
  it('cannot add, edit or change the expense', async () => {
    const { container } = await open(viewer())
    await click('점검')
    expect(screen.queryByRole('button', { name: '자산 추가' })).toBeNull()
    await userEvent.click(card('비상자금'))
    expect(screen.queryByRole('button', { name: '자산 추가' })).toBeNull()
    expect(screen.queryByRole('button', { name: '월 생활비 수정' })).toBeNull()
    expect(main()).toHaveTextContent('생활비 통장')
    expect(screen.queryByRole('button', { name: /생활비 통장/ })).toBeNull()
    expect(container.querySelector('.swdel')).toBeNull()
  })

  it('keeps every amount hidden', async () => {
    await open()
    await click('금액 숨기기')
    await click('점검')
    await userEvent.click(card('비상자금'))
    let text = main().textContent!
    for (const goal of DEMO.goals) text = text.replaceAll(goal.name, '')
    expect(text).not.toMatch(/\d\s*(억|만원)/)
  })
})
