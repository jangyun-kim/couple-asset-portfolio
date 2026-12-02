import { useEffect, useState } from 'react'
import { normalizeTicker } from '../data/google/schema'
import type { QuoteLookup, Repository } from '../data/repository'
import { searchTickers, type TickerEntry } from '../data/tickers'
import type { Market } from '../domain/types'
import { Field } from '../ui/Field'
import { Row } from '../ui/List'
import { kindOfMarket } from './validate'

/** 대표 종목을 이름이나 코드로 찾아 고른다. 입력 창의 목록(.list) 안에 둔다. */
export function TickerSearch({ onPick }: { onPick: (entry: TickerEntry) => void }) {
  const [query, setQuery] = useState('')
  const results = searchTickers(query)
  return (
    <>
      <Field label="종목 이름 검색" value={query} onChange={setQuery} />
      {query.trim() !== '' &&
        (results.length > 0 ? (
          <div className="found" role="group" aria-label="검색 결과">
            {results.map((entry) => (
              <Row
                key={`${entry.market}:${entry.ticker}`}
                title={entry.name}
                sub={`${kindOfMarket(entry.market)} · ${entry.ticker}`}
                chevron={false}
                onClick={() => {
                  setQuery('')
                  onPick(entry)
                }}
              />
            ))}
          </div>
        ) : (
          <p className="mu found none">목록에 없어요. 구분을 고르고 아래에 종목코드(해외는 티커)를 직접 입력해 주세요.</p>
        ))}
    </>
  )
}

/** 입력이 멎은 뒤 조회하기까지의 시간(ms) */
const SETTLE = 600

const NOTHING: QuoteLookup = { price: null, name: null }

const formatPrice = (market: Market, price: number) =>
  market === 'OVERSEAS' ? `$${price.toLocaleString('en-US')}` : `${price.toLocaleString('en-US')}원`

/** 국내 코드는 6자리를 다 쳐야 하고, 해외 티커는 입력이 멎으면 조회한다. */
export function QuoteCheck({ market, ticker, lookup }: { market: Market; ticker: string; lookup: NonNullable<Repository['lookupQuote']> }) {
  const code = normalizeTicker(market, ticker)
  const key = code === null ? null : `${market}:${code}`
  const [answer, setAnswer] = useState<{ key: string; quote: QuoteLookup } | null>(null)

  useEffect(() => {
    if (code === null) return
    let stale = false
    const timer = setTimeout(() => {
      lookup(market, code)
        .catch(() => NOTHING)
        .then((quote) => !stale && setAnswer({ key: `${market}:${code}`, quote }))
    }, SETTLE)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [market, code, lookup])

  if (key === null) return null
  const quote = answer?.key === key ? answer.quote : null
  let message = '시세를 확인하는 중이에요.'
  if (quote?.price != null) message = `조회된 종목: ${quote.name ?? code} · 현재가 ${formatPrice(market, quote.price)}`
  else if (quote) {
    const named = quote.name ? ` (${quote.name})` : ''
    message = `시세 없음${named}. 코드와 구분을 확인해 주세요. 그대로 저장하고 현재가를 직접 입력할 수 있어요.`
  }
  return (
    <p className="mu hint" aria-live="polite">
      {message}
    </p>
  )
}
