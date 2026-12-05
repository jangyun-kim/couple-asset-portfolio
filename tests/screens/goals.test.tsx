import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Mutation } from '../../src/domain/mutations'
import type { Goal } from '../../src/domain/types'
import { click, demo, dialog, main, open, pick, type, viewer } from './helpers'

const goal: Goal = { id: 'g', type: 'manual', name: '여행', target: 10_000_000, current: 2_500_000, scope: 'all', memo: '' }
const only = (patch: Partial<Goal> = {}) => demo({ goals: [{ ...goal, ...patch }] })

function spied(base = demo()) {
  const apply = vi.fn(base.apply)
  return { repository: { ...base, apply }, apply }
}
const saved = (apply: { mock: { calls: [Mutation][] } }) =>
  apply.mock.calls.flatMap(([m]) => (m.type === 'saveGoal' ? [m.goal] : []))

const heading = (name: string) => screen.getByRole('heading', { level: 1, name })
const row = (name: RegExp) => screen.getByRole('button', { name })
const goalNames = () => [...main().querySelectorAll('.r b:first-child')].map((el) => el.textContent)
const swipeDelete = (name: RegExp) => userEvent.click(row(name).closest('.swipe')!.querySelector<HTMLElement>('.swdel')!)
const ring = () => screen.queryByRole('img', { name: /^달성률/ })

const tapVeil = () => {
  const veil = dialog().parentElement!
  fireEvent.pointerDown(veil)
  fireEvent.click(veil)
}

const month = (value: string) => fireEvent.change(screen.getByLabelText('목표 시점(선택)'), { target: { value } })

describe('goal list', () => {
  it.each([
    [29_000_000, 100_000_000, '29%'],
    [57_000_000, 100_000_000, '57%'],
    [99_990_000, 100_000_000, '99%'],
  ])('shows %s of %s as %s without float error', async (current, target, shown) => {
    await open(only({ current, target }))
    expect(row(/^여행/)).toHaveTextContent(new RegExp(`^여행${shown}`))
  })
  it('adds several goals and keeps them in creation order', async () => {
    const { repository, apply } = spied()
    await open(repository)
    await click('+ 목표 추가')
    expect(dialog()).toHaveAccessibleName('목표 추가')
    await type('목표 이름', '새 차')
    await type('목표 금액(만원)', '4,000')
    month('2027-12')
    await click('저장')
    expect(await screen.findByText('저장했습니다')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(heading('우리 자산')).toBeInTheDocument()

    await click('+ 목표 추가')
    await pick('목표 방식', '직접 입력')
    await type('목표 이름', '여행')
    await type('목표 금액(만원)', '500')
    await type('현재 모은 금액(만원)', '100')
    await click('저장')

    expect(goalNames()).toEqual(['순자산 3억 만들기', '비상자금 2,000만원', '신용대출 다 갚기', '새 차', '여행'])
    expect(main()).toHaveTextContent('여행20%남은 금액 400만원 · 기한 없음')
    expect(saved(apply)).toMatchObject([
      { type: 'net', name: '새 차', target: 40_000_000, targetMonth: '2027-12', scope: 'all' },
      { type: 'manual', name: '여행', target: 5_000_000, current: 1_000_000 },
    ])
    expect(saved(apply)[0]!.id).not.toBe(saved(apply)[1]!.id)
    for (const [m] of apply.mock.calls) expect(m).not.toHaveProperty('existing')
  })

  it('shows the fields each method needs', async () => {
    await open()
    await click('+ 목표 추가')
    const fields = () => ({
      scope: !!screen.queryByRole('button', { name: /^범위 / }),
      category: !!screen.queryByRole('button', { name: /^자산 종류 / }),
      link: !!screen.queryByRole('button', { name: /^연결 항목 / }),
      current: !!screen.queryByLabelText('현재 모은 금액(만원)'),
      total: !!screen.queryByLabelText('갚을 총액(만원)'),
      target: !!screen.queryByLabelText('목표 금액(만원)'),
    })
    const none = { scope: false, category: false, link: false, current: false, total: false, target: true }
    expect(fields()).toEqual({ ...none, scope: true })
    expect(screen.getByLabelText('목표 시점(선택)')).toHaveAttribute('type', 'month')
    expect(screen.getByLabelText('메모(선택)')).toBeInTheDocument()
    await pick('목표 방식', '자산 종류')
    expect(fields()).toEqual({ ...none, scope: true, category: true })
    await pick('목표 방식', '특정 항목')
    expect(fields()).toEqual({ ...none, link: true })
    expect(row(/^연결 항목 /)).toHaveTextContent('삼성전자 · 본인')
    await pick('목표 방식', '대출 상환')
    expect(fields()).toEqual({ ...none, link: true, target: false, total: true })
    expect(row(/^연결 항목 /)).toHaveTextContent('전세자금대출 · 공동')
    await pick('목표 방식', '직접 입력')
    expect(fields()).toEqual({ ...none, scope: true, current: true })
  })

  it('keeps the chosen item when the checked method is tapped again', async () => {
    const { repository, apply } = spied()
    await open(repository)
    await click(/신용대출 다 갚기/)
    await click('목표 수정')
    await pick('연결 항목', '전세자금대출 · 공동')
    await pick('목표 방식', '대출 상환')
    expect(row(/^연결 항목 /)).toHaveTextContent('전세자금대출 · 공동')
    await click('저장')
    expect(saved(apply)).toMatchObject([{ type: 'loan', refId: 'loan-jeonse' }])
  })

  it('keeps the chosen item of each method across switches', async () => {
    await open()
    await click('+ 목표 추가')
    await pick('목표 방식', '대출 상환')
    await pick('연결 항목', '신용대출 · 본인')
    await pick('목표 방식', '대출 상환')
    expect(row(/^연결 항목 /)).toHaveTextContent('신용대출 · 본인')
    await pick('목표 방식', '특정 항목')
    await pick('연결 항목', '정기예금 · 본인')
    await pick('목표 방식', '순자산')
    await pick('목표 방식', '대출 상환')
    expect(row(/^연결 항목 /)).toHaveTextContent('신용대출 · 본인')
    await pick('목표 방식', '특정 항목')
    expect(row(/^연결 항목 /)).toHaveTextContent('정기예금 · 본인')
  })

  it('is unchanged again after switching back to the stored method', async () => {
    await open()
    await click(/신용대출 다 갚기/)
    await click('목표 수정')
    await pick('목표 방식', '특정 항목')
    await pick('목표 방식', '대출 상환')
    expect(row(/^연결 항목 /)).toHaveTextContent('신용대출 · 본인')
    tapVeil()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('saves a linked goal by id and follows the item owner', async () => {
    const { repository, apply } = spied()
    await open(repository)
    await click('+ 목표 추가')
    await pick('목표 방식', '대출 상환')
    await pick('연결 항목', '신용대출 · 본인')
    await type('목표 이름', '빚 갚기')
    await type('갚을 총액(만원)', '4000')
    await click('저장')
    await click('본인')
    expect(main()).toHaveTextContent('빚 갚기75%')
    expect(saved(apply)).toMatchObject([{ type: 'loan', refId: 'loan-credit', target: 40_000_000 }])
    expect(saved(apply)[0]).not.toHaveProperty('current')
  })

  it('starts a new goal in the selected owner', async () => {
    await open()
    await click('배우자')
    await click('+ 목표 추가')
    expect(row(/^범위 /)).toHaveTextContent('배우자')
  })

  it('shows errors and saves nothing', async () => {
    const { repository, apply } = spied(demo({ loans: [] }))
    await open(repository)
    await click('+ 목표 추가')
    await pick('목표 방식', '대출 상환')
    await click('저장')
    expect(dialog()).toHaveTextContent('목표 이름을 입력해 주세요')
    expect(dialog()).toHaveTextContent('0보다 큰 숫자를 입력해 주세요')
    expect(dialog()).toHaveTextContent('연결할 항목을 골라 주세요')
    expect(apply).not.toHaveBeenCalled()
  })

  it('closes on an outside tap only while unchanged', async () => {
    await open()
    await click('+ 목표 추가')
    await pick('목표 방식', '직접 입력')
    await pick('목표 방식', '순자산')
    tapVeil()
    expect(screen.queryByRole('dialog')).toBeNull()
    await click('+ 목표 추가')
    await type('목표 이름', '집')
    tapVeil()
    expect(dialog()).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('저장하거나 취소해 주세요')
  })

  it('saves once on a double tap', async () => {
    const base = demo()
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const apply = vi.fn(async (m: Mutation) => {
      await gate
      return base.apply(m)
    })
    await open({ ...base, apply })
    await click('+ 목표 추가')
    await type('목표 이름', '집')
    await type('목표 금액(만원)', '100')
    const save = screen.getByRole('button', { name: '저장' })
    await userEvent.click(save)
    await userEvent.click(save)
    await act(async () => release())
    expect(apply).toHaveBeenCalledTimes(1)
    expect(goalNames().filter((n) => n === '집')).toHaveLength(1)
  })

  it('restores a swiped goal to its place with undo', async () => {
    const { repository, apply } = spied()
    await open(repository)
    await swipeDelete(/비상자금 2,000만원/)
    expect(goalNames()).toEqual(['순자산 3억 만들기', '신용대출 다 갚기'])
    expect(screen.getByRole('status')).toHaveTextContent('비상자금 2,000만원 삭제됨')
    await click('실행 취소')
    expect(goalNames()).toEqual(['순자산 3억 만들기', '비상자금 2,000만원', '신용대출 다 갚기'])
    expect(apply.mock.calls.at(-1)![0]).not.toHaveProperty('existing')
  })

  it('keeps a goal whose linked item is deleted without a rate', async () => {
    await open()
    await click(/^−?대출\s*2건/)
    await swipeDelete(/신용대출/)
    await click('‹ 우리 자산')
    expect(row(/신용대출 다 갚기/)).toHaveTextContent(/^신용대출 다 갚기연결 항목 없음›$/)
    expect(row(/신용대출 다 갚기/).querySelector('.pr')).toBeNull()
  })

  it('follows a renamed linked item', async () => {
    await open()
    await click(/신용대출 다 갚기/)
    await click(/^대?신용대출본인/)
    await type('이름', '새이름 대출')
    await click('저장')
    expect(main()).toHaveTextContent('방식대출 상환 · 새이름 대출')
  })

  it('shows only the selected owner goals', async () => {
    await open()
    await click('본인')
    expect(goalNames()).toEqual(['신용대출 다 갚기'])
    await click('전체')
    expect(goalNames()).toHaveLength(3)
  })

  it('leads with overdue and says done', async () => {
    await open(
      demo({
        goals: [
          { ...goal, targetMonth: '2026-11' },
          { ...goal, id: 'g2', name: '끝', current: 20_000_000 },
        ],
      }),
    )
    expect(row(/여행/)).toHaveTextContent('기한 지남 · 남은 금액 750만원')
    expect(row(/끝/)).toHaveTextContent('끝100%목표를 달성했습니다 · 달성')
  })

  it('does not present an unpriced linked stock as 0원', async () => {
    await open(demo({ quotes: {}, goals: [{ ...goal, type: 'asset', refId: 'asset-samsung' }] }))
    expect(row(/여행/)).toHaveTextContent(/^여행시세 없음 · 기한 없음›$/)
    await click(/여행/)
    expect(main()).toHaveTextContent('시세 없음')
    expect(main()).toHaveTextContent('현재 금액시세 없음')
    expect(main()).not.toHaveTextContent('0원')
    expect(main()).not.toHaveTextContent('%')
    expect(main()).not.toHaveTextContent('매월')
    expect(ring()).toBeNull()
  })

  it('gives viewers no way to add, edit or delete', async () => {
    await open(viewer())
    expect(screen.queryByRole('button', { name: '+ 목표 추가' })).toBeNull()
    expect(row(/순자산 3억 만들기/).closest('.swipe')).toBeNull()
    await click(/순자산 3억 만들기/)
    expect(heading('순자산 3억 만들기')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '목표 수정' })).toBeNull()
  })
})

describe('goal detail', () => {
  it('shows the ring, the amounts and the monthly figure', async () => {
    await open()
    await click(/순자산 3억 만들기/)
    expect(heading('순자산 3억 만들기')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '달성률 84%' })).toBeInTheDocument()
    const text = main().textContent
    expect(text).toContain('방식순자산범위전체현재 금액2억 5,200만원목표 금액3억원남은 금액4,800만원')
    expect(text).toContain('목표 시점2028.12 · 24개월 남음')
    expect(text).toContain('매월 모아야 할 금액200만원')
    expect(screen.queryByRole('heading', { name: '연결된 항목' })).toBeNull()
    expect(screen.queryByRole('button', { name: '자산 추가' })).toBeNull()
    await userEvent.click(main())
    expect(heading('우리 자산')).toBeInTheDocument()
  })

  it('words a loan goal as repayment and lists the loan', async () => {
    await open()
    await click(/신용대출 다 갚기/)
    const text = main().textContent
    expect(text).toContain('방식대출 상환 · 신용대출범위본인갚은 금액1,000만원갚을 총액2,000만원')
    expect(text).toContain('매월 갚아야 할 금액')
    expect(screen.getByRole('heading', { name: '연결된 항목' })).toBeInTheDocument()
    expect(row(/^대?신용대출본인/)).toHaveTextContent('1,000만원')
  })

  it('shows a loan balance above the total as nothing repaid', async () => {
    await open(only({ type: 'loan', refId: 'loan-credit', target: 8_000_000 }))
    await click(/여행/)
    expect(main()).toHaveTextContent('갚은 금액0원갚을 총액800만원남은 금액1,000만원')
  })

  it('lists the items of a category goal', async () => {
    await open()
    await click(/비상자금 2,000만원/)
    expect(main()).toHaveTextContent('방식자산 종류 · 현금')
    expect(main()).toHaveTextContent('생활비 통장')
    expect(main()).toHaveTextContent('비상금')
  })

  it('leads with overdue and gives no monthly figure', async () => {
    await open(only({ targetMonth: '2026-11', memo: '제주도' }))
    await click(/여행/)
    expect(main().querySelector('.card')).toHaveTextContent(/^기한 지남/)
    expect(main()).toHaveTextContent('목표 시점2026.11')
    expect(main()).toHaveTextContent('제주도')
    expect(main()).not.toHaveTextContent('매월')
    expect(main()).not.toHaveTextContent('개월 남음')
  })

  it('says done', async () => {
    await open(only({ current: 10_000_000, targetMonth: '2027-12' }))
    await click(/여행/)
    expect(main().querySelector('.card')).toHaveTextContent(/^달성/)
    expect(screen.getByRole('img', { name: '달성률 100%' })).toBeInTheDocument()
    expect(main()).not.toHaveTextContent('매월')
  })

  it('shows no rate when the linked item is gone', async () => {
    await open(only({ type: 'asset', refId: 'gone', targetMonth: '2027-12' }))
    await click(/여행/)
    expect(main()).toHaveTextContent('연결 항목 없음')
    expect(main()).not.toHaveTextContent('%')
    expect(main()).not.toHaveTextContent('현재 금액')
    expect(main()).not.toHaveTextContent('매월')
    expect(ring()).toBeNull()
    await click('목표 수정')
    expect(row(/^연결 항목 /)).toHaveTextContent('연결 항목 없음')
    tapVeil()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says when unpriced stocks are left out', async () => {
    await open(demo({ fx: null }))
    await click(/순자산 3억 만들기/)
    expect(main()).toHaveTextContent('시세 없는 종목 2개는 현재 금액에서 뺐습니다')
  })

  it('edits the goal and stays on it', async () => {
    const { repository, apply } = spied()
    await open(repository)
    await click(/순자산 3억 만들기/)
    await click('목표 수정')
    expect(dialog()).toHaveAccessibleName('목표 수정')
    expect(screen.getByLabelText('목표 금액(만원)')).toHaveValue('30,000')
    expect(screen.getByLabelText('목표 시점(선택)')).toHaveValue('2028-12')
    await type('목표 이름', '순자산 4억')
    month('')
    await click('저장')
    expect(heading('순자산 4억')).toBeInTheDocument()
    expect(main()).not.toHaveTextContent('매월')
    expect(saved(apply)).toMatchObject([{ id: 'goal-net', target: 300_000_000 }])
    expect(apply.mock.calls[0]![0]).toHaveProperty('existing', true)
    expect(saved(apply)[0]).not.toHaveProperty('targetMonth')
  })

  it('deletes from the edit window, returns home and can undo', async () => {
    await open()
    await click(/순자산 3억 만들기/)
    await click('목표 수정')
    await click('목표 삭제')
    expect(await screen.findByRole('heading', { level: 1, name: '우리 자산' })).toBeInTheDocument()
    expect(goalNames()).toHaveLength(2)
    await click('실행 취소')
    expect(goalNames()[0]).toBe('순자산 3억 만들기')
  })
})
