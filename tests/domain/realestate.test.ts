import { describe, expect, it } from 'vitest'
import { realEstateQuery, realEstateUrl } from '../../src/domain/realestate'
import { KINDS } from '../../src/domain/types'

describe('real estate kinds', () => {
  it('offers the kinds to choose from', () => {
    expect(KINDS.realestate).toEqual(['아파트', '오피스텔', '원룸', '빌라', '상가', '토지', '기타'])
  })
})

describe('real estate price query', () => {
  it('searches the region and the name only', () => {
    expect(realEstateQuery({ region: '잠실', name: '엘스' })).toBe('잠실 엘스')
  })

  it('does not repeat a region the name already has', () => {
    expect(realEstateQuery({ region: '잠실', name: '잠실 엘스' })).toBe('잠실 엘스')
  })

  it('keeps a slash out of the address path', () => {
    expect(realEstateUrl({ region: '잠실', name: '엘스 1/2차' })).toBe(`https://m.land.naver.com/search/result/${encodeURIComponent('잠실 엘스 1 2차')}`)
  })

  it('trims the parts and leaves out empty ones', () => {
    expect(realEstateQuery({ region: '  ', name: ' 엘스 ' })).toBe('엘스')
    expect(realEstateQuery({ region: ' 잠실 ', name: '' })).toBe('잠실')
  })
})
