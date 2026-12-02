import { describe, expect, it } from 'vitest'
import { normalizeTicker } from '../../src/data/google/schema'
import { cleanTickerInput, searchTickers, TICKERS } from '../../src/data/tickers'

describe('ticker list', () => {
  it('holds 80 to 150 valid, unique entries', () => {
    expect(TICKERS.length).toBeGreaterThanOrEqual(80)
    expect(TICKERS.length).toBeLessThanOrEqual(150)
    for (const t of TICKERS) {
      expect(normalizeTicker(t.market, t.ticker), t.name).toBe(t.ticker)
      expect(t.name.trim()).not.toBe('')
      expect(t.ticker).not.toContain(':')
    }
    expect(new Set(TICKERS.map((t) => `${t.market}:${t.ticker}`)).size).toBe(TICKERS.length)
  })
})

describe('searchTickers', () => {
  it('finds by name, alias and code', () => {
    expect(searchTickers('삼성전')[0]!.ticker).toBe('005930')
    expect(searchTickers('애플')[0]!.ticker).toBe('AAPL')
    expect(searchTickers('apple')[0]!.ticker).toBe('AAPL')
    expect(searchTickers('0006')[0]!.ticker).toBe('000660')
    expect(searchTickers('aap')[0]!.ticker).toBe('AAPL')
  })

  it('ignores spaces and case', () => {
    expect(searchTickers(' sk 하이닉스 ')[0]!.ticker).toBe('000660')
    expect(searchTickers('kodex200')[0]!.ticker).toBe('069500')
  })

  it('puts exact and leading matches first', () => {
    expect(searchTickers('KT')[0]!.ticker).toBe('030200')
    const found = searchTickers('전자', 20)
    expect(found.length).toBeGreaterThan(1)
    const samsung = searchTickers('삼성', 50)
    const firstInner = samsung.findIndex((t) => !t.name.startsWith('삼성'))
    if (firstInner >= 0) expect(samsung.slice(firstInner).some((t) => t.name.startsWith('삼성'))).toBe(false)
  })

  it('limits the results and returns nothing for blank or unknown queries', () => {
    expect(searchTickers('a')).toHaveLength(8)
    expect(searchTickers('a', 3)).toHaveLength(3)
    expect(searchTickers('  ')).toEqual([])
    expect(searchTickers('없는종목이름')).toEqual([])
  })

  it('accepts a pasted prefix', () => {
    expect(searchTickers('KRX:005930')[0]!.ticker).toBe('005930')
  })
})

describe('cleanTickerInput', () => {
  it.each([
    [' krx:005930 ', { ticker: '005930', market: 'KOSPI' }],
    ['KOSDAQ:247540', { ticker: '247540', market: 'KOSDAQ' }],
    ['NASDAQ:AAPL', { ticker: 'AAPL', market: 'OVERSEAS' }],
    ['nyse : brk.b', { ticker: 'BRK.B', market: 'OVERSEAS' }],
    ['NYSEARCA:VOO', { ticker: 'VOO', market: 'OVERSEAS' }],
    [' aapl ', { ticker: 'AAPL' }],
    ['LON:VOD', { ticker: 'LON:VOD' }],
    ['', { ticker: '' }],
  ])('%s', (raw, expected) => expect(cleanTickerInput(raw)).toEqual(expected))
})
