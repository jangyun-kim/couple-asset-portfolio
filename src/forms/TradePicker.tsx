import { useState } from 'react'
import type { TradeSource } from '../data/molit'
import { REGIONS } from '../data/regions'
import { complexesOf, recentMonths, type Complex, type TradeLink } from '../domain/trade'
import { SEARCH_MONTHS, tradeName } from '../screens/TradeCard'
import { useStore } from '../state/store'
import { useLoad } from '../state/useLoad'
import { Dropdown } from '../ui/Dropdown'
import { Field } from '../ui/Field'
import { List, Row } from '../ui/List'

const SHOWN = 30
const NONE = ['', '고르기'] as const

type Props = {
  source: TradeSource
  /** 전세·월세는 전월세 거래에서 단지를 찾는다. */
  rent: boolean
  value: TradeLink | undefined
  onChange(link: TradeLink | undefined): void
}

/** 부동산 입력 창에서 실거래가를 볼 단지와 면적을 고른다. */
export function TradePicker({ source, rent, value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const found = REGIONS.find(([, list]) => list.some(([code]) => code === value?.sgg))
  const [sido, setSido] = useState(found?.[0] ?? '')
  const [sgg, setSgg] = useState(found ? value!.sgg : '')

  if (!open) {
    return (
      <>
        {value && <p className="mu hint">실거래가: {tradeName(value)}</p>}
        <button type="button" className="del blue" onClick={() => setOpen(true)}>
          {value ? '단지 다시 고르기' : '실거래가 연결(선택)'}
        </button>
        {value && (
          <button type="button" className="del" onClick={() => onChange(undefined)}>
            연결 해제
          </button>
        )}
      </>
    )
  }

  const districts = REGIONS.find(([name]) => name === sido)?.[1] ?? []
  return (
    <>
      <List>
        <Dropdown
          label="시·도"
          value={sido}
          options={[NONE, ...REGIONS.map(([name]) => name)]}
          onChange={(next) => {
            if (next === sido) return
            setSido(next)
            setSgg('')
          }}
        />
        {sido && <Dropdown label="시·군·구" value={sgg} options={[NONE, ...districts]} onChange={setSgg} />}
      </List>
      {sgg && (
        <Complexes
          key={`${sgg}${rent}`}
          source={source}
          rent={rent}
          sgg={sgg}
          onPick={(link) => {
            onChange(link)
            setOpen(false)
          }}
        />
      )}
      <button type="button" className="del blue" onClick={() => setOpen(false)}>
        고르기 닫기
      </button>
      <p className="mu hint">아파트만 조회해요. 단지와 면적은 최근 {SEARCH_MONTHS}개월에 거래가 있어야 목록에 나와요.</p>
    </>
  )
}

function Complexes({ source, rent, sgg, onPick }: { source: TradeSource; rent: boolean; sgg: string; onPick(link: TradeLink): void }) {
  const { today } = useStore()
  const [query, setQuery] = useState('')
  const [complex, setComplex] = useState<Complex>()
  const [result, retry] = useLoad(`${sgg}${rent}${today}`, async () => {
    const months = recentMonths(today, SEARCH_MONTHS)
    const thisMonth = today.slice(0, 4) + today.slice(5, 7)
    const sales = async (fallback: boolean) => ({ complexes: complexesOf((await source.months(sgg, months, thisMonth)).deals), fallback })
    if (!rent) return sales(false)
    try {
      return { complexes: complexesOf((await source.rents(sgg, months, thisMonth)).deals), fallback: false }
    } catch {
      // 전월세를 못 읽어도 매매 거래의 단지로 연결은 할 수 있다.
      return sales(true)
    }
  })

  if (result.state === 'loading') return <p className="mu hint">단지 목록을 불러오는 중이에요.</p>
  if (result.state === 'failed') {
    return (
      <>
        <p className="mu hint">{result.message}</p>
        <button type="button" className="del blue" onClick={retry}>
          다시 시도
        </button>
      </>
    )
  }
  const { complexes, fallback } = result.value
  const note = fallback && <p className="mu hint">전월세 목록을 불러오지 못해 매매 거래의 단지를 보여드려요.</p>
  if (complexes.length === 0) {
    return (
      <>
        {note}
        <p className="mu hint">최근 {SEARCH_MONTHS}개월 거래가 있는 단지가 없어요.</p>
      </>
    )
  }

  if (complex) {
    return (
      <>
        <p className="mu hint">
          {complex.apt} · {complex.dong}
        </p>
        <List>
          {complex.areas.map((area) => (
            <Row key={area} title={`전용 ${area}㎡`} onClick={() => onPick({ sgg, dong: complex.dong, apt: complex.apt, area })} />
          ))}
        </List>
        <button type="button" className="del blue" onClick={() => setComplex(undefined)}>
          다른 단지
        </button>
      </>
    )
  }

  // 띄어 쓴 방식이 달라도 찾는다.
  const plain = (text: string) => text.replace(/\s/g, '').toLowerCase()
  const wanted = plain(query)
  const matches = complexes.filter((c) => plain(`${c.dong}${c.apt}`).includes(wanted) || plain(c.apt).includes(wanted))
  return (
    <>
      {note}
      <List>
        <Field label="단지 검색" value={query} onChange={setQuery} />
        {matches.slice(0, SHOWN).map((c) => (
          <Row key={`${c.dong}/${c.apt}`} title={c.apt} sub={c.dong} onClick={() => setComplex(c)} />
        ))}
      </List>
      {matches.length === 0 && <p className="mu hint">최근 {SEARCH_MONTHS}개월 거래에서 찾지 못했어요.</p>}
      {matches.length > SHOWN && <p className="mu hint">검색어를 더 입력해 주세요.</p>}
    </>
  )
}
