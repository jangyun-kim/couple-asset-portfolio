import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Mutation } from '../../src/domain/mutations'
import type { Schedule } from '../../src/domain/types'
import { click, demo, dialog, main, open, type, viewer } from './helpers'

const custom: Schedule = {
  id: 'sch-1',
  date: '2026-12-20',
  title: '자동차세 납부',
  ownerId: 'owner-me',
  memo: '위택스',
  todo: ['고지서 확인', '납부하기'],
  refIds: ['asset-checking', 'loan-credit'],
}

function spied(base = demo()) {
  const apply = vi.fn(base.apply)
  return { repository: { ...base, apply }, apply }
}
const saves = (apply: { mock: { calls: [Mutation][] } }) => apply.mock.calls.map(([m]) => m)

const tapVeil = () => {
  const veil = dialog().parentElement!
  fireEvent.pointerDown(veil)
  fireEvent.click(veil)
}

const heading = (name: string) => screen.getByRole('heading', { level: 1, name })
const row = (name: RegExp) => screen.getByRole('button', { name })
const check = (name: string | RegExp) => screen.getByRole('checkbox', { name })
const swipeOf = (name: RegExp) => row(name).closest('.swipe')

async function openPlan(repository = demo()) {
  const view = await open(repository)
  await click('일정')
  return view
}

const withCustom = (patch: Partial<Schedule> = {}) => demo({ schedules: [{ ...custom, ...patch }] })

describe('plan', () => {
  it('lists events by date with D-day, owner and the custom mark', async () => {
    await openPlan(withCustom())
    expect(heading('일정')).toBeInTheDocument()
    const text = main().textContent!
    expect(text).toContain('자동차세 납부2026.12.20 · 본인 · 직접 추가D-18')
    expect(text).toContain('정기예금 만기2027.01.15 · 본인D-44')
    expect(text.indexOf('자동차세')).toBeLessThan(text.indexOf('정기예금'))
    expect(swipeOf(/자동차세/)).not.toBeNull()
    expect(swipeOf(/정기예금 만기/)).toBeNull()
  })

  it('puts overdue events first with the days passed', async () => {
    await openPlan(withCustom({ date: '2026-11-29', title: '지난 일' }))
    expect(main().querySelector('.r')).toHaveTextContent('지난 일')
    expect(main().querySelector('.r')).toHaveTextContent('3일 지남')
  })

  it('filters by owner and says when nothing is planned', async () => {
    await openPlan(demo({ assets: [], loans: [], goals: [] }))
    expect(main()).toHaveTextContent('예정된 일정이 없습니다')
  })

  it('shows related items and saves checks', async () => {
    const { repository, apply } = spied()
    await openPlan(repository)
    await click(/전세 계약·대출 만기/)
    expect(heading('전세 계약·대출 만기')).toBeInTheDocument()
    expect(main()).toHaveTextContent('D-3022027.09.30 · 공동')
    expect(main()).toHaveTextContent('관련 항목')
    expect(main()).toHaveTextContent('우리집 전세보증금')
    expect(main()).toHaveTextContent('전세자금대출')
    expect(screen.getAllByRole('checkbox')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: '일정 수정' })).toBeNull()
    expect(screen.queryByRole('button', { name: /추가/ })).toBeNull()
    const box = check('이사 여부 정하기')
    expect(box).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(box)
    expect(check('이사 여부 정하기')).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(check('이사 여부 정하기'))
    expect(check('이사 여부 정하기')).toHaveAttribute('aria-checked', 'false')
    expect(saves(apply)).toEqual([
      { type: 'check', key: '2027-09-30:asset-jeonse:2', value: true },
      { type: 'check', key: '2027-09-30:asset-jeonse:2', value: false },
    ])
    await userEvent.click(main())
    expect(heading('일정')).toBeInTheDocument()
  })

  it('keeps the check with its text after the lease loan is deleted', async () => {
    await openPlan(demo({ checks: { '2027-09-30:asset-jeonse:2': true } }))
    await click(/전세 계약·대출 만기/)
    await userEvent.click(row(/전세자금대출/).closest('.swipe')!.querySelector<HTMLElement>('.swdel')!)
    expect(heading('우리집 전세보증금 계약 만료')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: '대출 연장 조건 확인하기' })).toBeNull()
    expect(check('이사 여부 정하기')).toHaveAttribute('aria-checked', 'true')
  })

  it('restores a check that failed to save', async () => {
    await openPlan({ ...demo(), apply: () => Promise.reject(new Error('x')) })
    await click(/정기예금 만기/)
    await userEvent.click(check('새 예금 금리 비교하기'))
    expect(await screen.findByText('저장하지 못했습니다')).toBeInTheDocument()
    expect(check('새 예금 금리 비교하기')).toHaveAttribute('aria-checked', 'false')
  })

  it('opens the same detail from the home row', async () => {
    await open()
    await click(/정기예금 만기/)
    expect(heading('정기예금 만기')).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    await click('‹ 일정')
    expect(heading('일정')).toBeInTheDocument()
  })

  it('edits a related item and goes back when the event disappears', async () => {
    await openPlan()
    await click(/정기예금 만기/)
    await click(/^정기예금/)
    expect(dialog()).toHaveAccessibleName('예/적금 수정')
    await click('삭제')
    // 삭제가 반영된 뒤 effect로 돌아가므로 기다린다.
    expect(await screen.findByRole('heading', { level: 1, name: '일정' })).toBeInTheDocument()
    expect(main()).not.toHaveTextContent('정기예금')
  })
})

describe('schedule form', () => {
  it('adds a schedule with several related items and stays on the plan tab', async () => {
    const { repository, apply } = spied()
    await openPlan(repository)
    await click('일정 추가')
    expect(dialog()).toHaveAccessibleName('일정 추가')
    expect(within(dialog()).getByRole('button', { name: '명의 본인' })).toBeInTheDocument()
    await type('일정 이름', '  보험 갱신 ')
    fireEvent.change(screen.getByLabelText('날짜'), { target: { value: '2026-12-10' } })
    expect(screen.getByLabelText('날짜')).toHaveAttribute('type', 'date')
    await click('명의 본인')
    await userEvent.click(screen.getByRole('menuitemradio', { name: '공동' }))
    await type('메모(선택)', '자동 이체')
    await type('확인할 것(쉼표로 구분, 선택)', ' 비교하기, ,해지 여부 ')
    await userEvent.click(check(/생활비 통장/))
    await userEvent.click(check(/신용대출/))
    await click('저장')
    const [saved] = saves(apply)
    expect(saved).toEqual({
      type: 'saveSchedule',
      schedule: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        date: '2026-12-10',
        title: '보험 갱신',
        ownerId: 'owner-joint',
        memo: '자동 이체',
        todo: ['비교하기', '해지 여부'],
        refIds: ['asset-checking', 'loan-credit'],
      },
    })
    expect(heading('일정')).toBeInTheDocument()
    expect(main()).toHaveTextContent('보험 갱신2026.12.10 · 공동 · 직접 추가D-8')
    await click(/보험 갱신/)
    expect(main()).toHaveTextContent('자동 이체')
    expect(row(/생활비 통장/)).toBeInTheDocument()
    expect(row(/신용대출/)).toBeInTheDocument()
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  })

  it('uses the selected owner', async () => {
    await openPlan()
    await click('배우자')
    await click('일정 추가')
    expect(within(dialog()).getByRole('button', { name: '명의 배우자' })).toBeInTheDocument()
  })

  it('requires a name and a date', async () => {
    const { repository, apply } = spied()
    await openPlan(repository)
    await click('일정 추가')
    await type('일정 이름', '   ')
    await click('저장')
    expect(dialog()).toHaveTextContent('일정 이름을 입력해 주세요')
    expect(dialog()).toHaveTextContent('날짜를 입력해 주세요')
    expect(apply).not.toHaveBeenCalled()
  })

  it('saves once on a double tap and retries with the same id', async () => {
    const base = demo()
    let release: (() => void) | undefined
    let fail = true
    const apply = vi.fn(async (m: Mutation) => {
      await new Promise<void>((resolve) => (release = resolve))
      if (fail) throw new Error('x')
      return base.apply(m)
    })
    await openPlan({ ...base, apply })
    await click('일정 추가')
    await type('일정 이름', '세금')
    fireEvent.change(screen.getByLabelText('날짜'), { target: { value: '2026-12-10' } })
    const save = within(dialog()).getByRole('button', { name: '저장' })
    fireEvent.click(save)
    fireEvent.click(save)
    await vi.waitFor(() => expect(apply).toHaveBeenCalled())
    await act(async () => release!())
    expect(apply).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('저장하지 못했습니다')).toBeInTheDocument()
    expect(screen.getByLabelText('일정 이름')).toHaveValue('세금')
    fail = false
    await click('저장')
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(2))
    await act(async () => release!())
    const ids = apply.mock.calls.map(([m]) => (m as Extract<Mutation, { type: 'saveSchedule' }>).schedule.id)
    expect(ids[0]).toBe(ids[1])
    expect(main().textContent!.match(/세금/g)).toHaveLength(1)
  })

  it('is dirty only while the values differ', async () => {
    await openPlan()
    await click('일정 추가')
    await userEvent.click(check(/생활비 통장/))
    tapVeil()
    expect(dialog()).toBeInTheDocument()
    await userEvent.click(check(/생활비 통장/))
    await type('일정 이름', 'a')
    await type('일정 이름', '')
    tapVeil()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the schedule when a related item is deleted', async () => {
    await openPlan(withCustom())
    await click(/자동차세/)
    await userEvent.click(row(/신용대출/).closest('.swipe')!.querySelector<HTMLElement>('.swdel')!)
    expect(heading('자동차세 납부')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /신용대출/ })).toBeNull()
    expect(row(/생활비 통장/)).toBeInTheDocument()
  })

  it('edits a schedule, keeping hidden links and resetting checks only when the list changes', async () => {
    const base = demo({
      schedules: [{ ...custom, todo: ['서류, 도장', '납부하기'], refIds: ['gone', 'asset-checking'] }],
      checks: { 'sch-1:0': true },
    })
    const { repository, apply } = spied(base)
    await openPlan(repository)
    await click(/자동차세/)
    await click('일정 수정')
    expect(dialog()).toHaveAccessibleName('일정 수정')
    expect(screen.getByLabelText('일정 이름')).toHaveValue('자동차세 납부')
    expect(check(/생활비 통장/)).toHaveAttribute('aria-checked', 'true')
    await type('일정 이름', '자동차세')
    await click('저장')
    expect(saves(apply)[0]).toMatchObject({ existing: true, schedule: { id: 'sch-1', todo: ['서류, 도장', '납부하기'], refIds: ['gone', 'asset-checking'] } })
    expect(check('서류, 도장')).toHaveAttribute('aria-checked', 'true')
    await click('일정 수정')
    await type('확인할 것(쉼표로 구분, 선택)', '새 확인')
    await click('저장')
    expect(check('새 확인')).toHaveAttribute('aria-checked', 'false')
    expect(heading('자동차세')).toBeInTheDocument()
  })

  it('deletes from the edit sheet and restores the checks on undo', async () => {
    const { repository, apply } = spied(demo({ schedules: [custom], checks: { 'sch-1:1': true } }))
    await openPlan(repository)
    await click(/자동차세/)
    await click('일정 수정')
    await click('일정 삭제')
    expect(await screen.findByRole('heading', { level: 1, name: '일정' })).toBeInTheDocument()
    expect(main()).not.toHaveTextContent('자동차세')
    await click('실행 취소')
    await click(/자동차세/)
    expect(check('납부하기')).toHaveAttribute('aria-checked', 'true')
    expect(saves(apply).map((m) => m.type)).toEqual(['delete', 'saveSchedule', 'check'])
    expect(saves(apply)[1]).not.toHaveProperty('existing')
  })

  it('swipes a custom schedule away with undo', async () => {
    await openPlan(withCustom())
    await userEvent.click(swipeOf(/자동차세/)!.querySelector<HTMLElement>('.swdel')!)
    expect(main()).not.toHaveTextContent('자동차세')
    expect(screen.getByRole('status')).toHaveTextContent('자동차세 납부 삭제됨')
    await click('실행 취소')
    expect(main()).toHaveTextContent('자동차세')
  })
})

describe('viewer', () => {
  it('cannot add, edit, swipe or check', async () => {
    const base = withCustom()
    const apply = vi.fn(base.apply)
    const { container } = await open({ ...base, apply, role: viewer().role })
    await click('일정')
    expect(screen.queryByRole('button', { name: '일정 추가' })).toBeNull()
    expect(container.querySelector('.swdel')).toBeNull()
    await click(/자동차세/)
    expect(screen.queryByRole('button', { name: '일정 수정' })).toBeNull()
    expect(screen.queryByRole('button', { name: /생활비 통장/ })).toBeNull()
    await userEvent.click(check('고지서 확인'))
    expect(check('고지서 확인')).toHaveAttribute('aria-checked', 'false')
    expect(apply).not.toHaveBeenCalled()
  })
})
