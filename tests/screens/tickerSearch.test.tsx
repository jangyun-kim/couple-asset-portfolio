import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Repository } from '../../src/data/repository'
import type { Mutation } from '../../src/domain/mutations'
import { click, demo, dialog, open, openCategory, pick, type } from './helpers'

function spy(lookupQuote?: Repository['lookupQuote']) {
  const base = demo()
  const apply = vi.fn(base.apply)
  const repository: Repository = { ...base, apply, ...(lookupQuote ? { lookupQuote } : {}) }
  const saved = () => apply.mock.calls.map(([m]: [Mutation]) => m)
  return { repository, saved }
}

const found = (name: RegExp) => userEvent.click(within(screen.getByRole('group', { name: '검색 결과' })).getByRole('button', { name }))

const status = (text: RegExp) => screen.findByText(text, {}, { timeout: 3000 })

describe('ticker search in the asset form', () => {
  it('fills market, code and name from a picked entry', async () => {
    const { repository, saved } = spy()
    await open(repository)
    await click('자산 추가')
    await type('종목 이름 검색', '애플')
    await found(/^Apple|^애플/)
    expect(screen.getByRole('button', { name: '구분 해외' })).toBeInTheDocument()
    expect(screen.getByLabelText('티커')).toHaveValue('AAPL')
    expect(screen.getByLabelText('종목명(선택)')).toHaveValue('애플')
    expect(screen.getByLabelText('종목 이름 검색')).toHaveValue('')
    expect(screen.queryByRole('group', { name: '검색 결과' })).toBeNull()
    await type('보유 수량', '1')
    await type('평균 매수가($)', '200')
    await click('저장')
    expect(saved()).toMatchObject([{ asset: { market: 'OVERSEAS', ticker: 'AAPL', name: '애플' } }])
  })

  it('saves a code that is not in the list', async () => {
    const { repository, saved } = spy()
    await open(repository)
    await click('자산 추가')
    await type('종목 이름 검색', '없는회사')
    expect(dialog()).toHaveTextContent('목록에 없어요')
    await type('종목코드', '999999')
    await type('보유 수량', '1')
    await type('평균 매수가(원)', '100')
    await click('저장')
    expect(saved()).toMatchObject([{ asset: { market: 'KOSPI', ticker: '999999', name: '' } }])
  })

  it('drops a filled name when the code is changed by hand', async () => {
    await open()
    await click('자산 추가')
    await type('종목 이름 검색', '삼성전자')
    await found(/^삼성전자/)
    await type('종목코드', '000660')
    expect(screen.getByLabelText('종목명(선택)')).toHaveValue('')
  })

  it('strips a pasted prefix and picks the market', async () => {
    await open()
    await click('자산 추가')
    await userEvent.click(screen.getByLabelText('종목코드'))
    await userEvent.paste(' nasdaq:msft ')
    expect(screen.getByRole('button', { name: '구분 해외' })).toBeInTheDocument()
    expect(screen.getByLabelText('티커')).toHaveValue('MSFT')
  })

  it('explains how to find a code and what 시세 없음 means', async () => {
    await open()
    await click('자산 추가')
    expect(dialog()).toHaveTextContent('6자리')
    expect(dialog()).toHaveTextContent('시세 없음')
  })

  it('does not keep won prices when a stock becomes overseas', async () => {
    const { repository, saved } = spy()
    await open(repository)
    await openCategory('주식')
    await click(/삼성전자.*200주/)
    await type('현재가(원, 선택)', '70000')
    await pick('구분', '해외')
    expect(screen.getByLabelText('평균 매수가($)')).toHaveValue('')
    expect(screen.getByLabelText('현재가($, 선택)')).toHaveValue('')
    await click('저장')
    expect(saved()).toEqual([])
    await pick('구분', '코스피')
    expect(screen.getByLabelText('평균 매수가(원)')).toHaveValue('65,000')
    expect(screen.getByLabelText('현재가(원, 선택)')).toHaveValue('70000')
  })

  it('also empties the prices when a search result changes the currency', async () => {
    await open()
    await click('자산 추가')
    await type('평균 매수가(원)', '65000')
    await type('종목 이름 검색', '애플')
    await found(/애플/)
    expect(screen.getByLabelText('평균 매수가($)')).toHaveValue('')
  })
})

describe('quote check before saving', () => {
  it('shows the looked up name and price', async () => {
    const lookup = vi.fn(async () => ({ price: 190_000, name: 'SK hynix' }))
    await open(spy(lookup).repository)
    await click('자산 추가')
    await type('종목코드', '000660')
    expect(await status(/SK hynix.*190,000원/)).toBeInTheDocument()
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(lookup).toHaveBeenCalledWith('KOSPI', '000660')
  })

  it('shows 시세 없음 and still saves when the lookup fails', async () => {
    const { repository, saved } = spy(() => Promise.reject(new Error('x')))
    await open(repository)
    await click('자산 추가')
    await type('종목코드', '000660')
    expect(await status(/^시세 없음/)).toBeInTheDocument()
    await type('보유 수량', '1')
    await type('평균 매수가(원)', '100')
    await click('저장')
    expect(saved()).toHaveLength(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not look up an unchanged stock or an incomplete code', async () => {
    const lookup = vi.fn(async () => ({ price: null, name: null }))
    await open(spy(lookup).repository)
    await openCategory('주식')
    await click(/삼성전자.*200주/)
    await act(() => new Promise((resolve) => setTimeout(resolve, 800)))
    await type('종목코드', '0059')
    await act(() => new Promise((resolve) => setTimeout(resolve, 800)))
    expect(lookup).not.toHaveBeenCalled()
  })
})
