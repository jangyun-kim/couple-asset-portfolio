import { describe, expect, it } from 'vitest'
import { buildLink, parseTicker, projectNumber, readSheetId } from '../../spike/lib'

const ID = 'fake-sheet-id_000000000000'

describe('parseTicker', () => {
  it('거래소 접두어가 있는 종목코드를 대문자로 돌려준다', () => {
    expect(parseTicker(' krx:005930 ')).toBe('KRX:005930')
    expect(parseTicker('BRK.B')).toBe('BRK.B')
  })

  it('수식을 깨뜨릴 수 있는 입력은 거부한다', () => {
    expect(parseTicker('A","price")&IMPORTDATA("x')).toBeNull()
    expect(parseTicker('=1+1')).toBeNull()
    expect(parseTicker('')).toBeNull()
  })
})

describe('초대 링크', () => {
  it('만든 링크의 해시에서 같은 시트 ID를 읽는다', () => {
    const link = buildLink('https://example.com/app/spike/#s=old', ID)
    expect(link).toBe(`https://example.com/app/spike/#s=${ID}`)
    expect(readSheetId(new URL(link).hash)).toBe(ID)
  })

  it('형식이 아닌 값은 읽지 않는다', () => {
    expect(readSheetId('#s=../etc')).toBeNull()
    expect(readSheetId('')).toBeNull()
  })
})

describe('projectNumber', () => {
  it('클라이언트 ID의 앞 숫자를 돌려준다', () => {
    expect(projectNumber('123456-abc.apps.googleusercontent.com')).toBe('123456')
    expect(projectNumber('abc')).toBe('')
  })
})
