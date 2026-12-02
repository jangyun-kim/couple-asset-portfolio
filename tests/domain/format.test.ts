import { describe, expect, it } from 'vitest'
import { formatWon, parseAmount } from '../../src/domain/format'

describe('formatWon', () => {
  it('억과 만원 단위로 표시한다', () => {
    expect(formatWon(218_000_000)).toBe('2억 1,800만원')
    expect(formatWon(300_000_000)).toBe('3억원')
    expect(formatWon(-190_000_000)).toBe('−1억 9,000만원')
    expect(formatWon(9_000)).toBe('9,000원')
    expect(formatWon(0)).toBe('0원')
  })

  it('1만원 이상은 만원 단위로 반올림한다', () => {
    expect(formatWon(12_345)).toBe('1만원')
    expect(formatWon(15_000)).toBe('2만원')
    expect(formatWon(-15_000)).toBe('−2만원')
    expect(formatWon(99_995_000)).toBe('1억원')
  })

  it('1만원 미만은 원 단위로 반올림한다', () => {
    expect(formatWon(9_999.6)).toBe('1만원')
    expect(formatWon(-0.4)).toBe('0원')
    expect(formatWon(-9_000)).toBe('−9,000원')
  })

  it('금액 숨기기', () => {
    expect(formatWon(1, { hidden: true })).toBe('••••••')
  })
})

describe('parseAmount', () => {
  it('쉼표를 허용하고 원 단위로 돌려준다', () => {
    expect(parseAmount('1,200', 10000)).toBe(12_000_000)
    expect(parseAmount('0', 10000)).toBe(0)
    expect(parseAmount(' 1.5 ', 10000)).toBe(15_000)
    expect(parseAmount('72,300', 1)).toBe(72_300)
  })

  it('빈칸, 음수, 숫자가 아닌 입력은 null', () => {
    for (const bad of ['', '  ', '-5', 'abc', '1e3x', ',', '1e3', '0x10', 'Infinity', '1.2.3', '9'.repeat(400)])
      expect(parseAmount(bad, 10000)).toBeNull()
  })
})
