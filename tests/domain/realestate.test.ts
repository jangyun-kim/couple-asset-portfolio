import { describe, expect, it } from 'vitest'
import { realEstateQuery } from '../../src/domain/realestate'
import { KINDS } from '../../src/domain/types'

describe('real estate kinds', () => {
  it('offers the kinds to choose from', () => {
    expect(KINDS.realestate).toEqual(['아파트', '오피스텔', '원룸', '빌라', '상가', '토지', '기타'])
  })
})

describe('real estate price query', () => {
  it('joins region, name and kind', () => {
    expect(realEstateQuery({ region: '잠실', name: '엘스', kind: '아파트' })).toBe('잠실 엘스 아파트 시세')
  })

  it('does not repeat a kind the name already has', () => {
    expect(realEstateQuery({ name: '잠실 엘스 아파트', kind: '아파트' })).toBe('잠실 엘스 아파트 시세')
  })

  it('leaves out the 기타 kind', () => {
    expect(realEstateQuery({ region: '잠실', name: '예시 건물', kind: '기타' })).toBe('잠실 예시 건물 시세')
  })

  it('trims the parts and leaves out empty ones', () => {
    expect(realEstateQuery({ region: '  ', name: ' 엘스 ', kind: '' })).toBe('엘스 시세')
    expect(realEstateQuery({ region: ' 잠실 ', name: '', kind: '토지' })).toBe('잠실 토지 시세')
  })

  it('keeps a stored kind that is no longer offered', () => {
    expect(realEstateQuery({ name: '예시 집', kind: '주택' })).toBe('예시 집 주택 시세')
  })
})
