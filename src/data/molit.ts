/**
 * 국토교통부 아파트 매매 실거래가. 브라우저가 직접 부르고, 시·군·구 코드와 계약 월, 인증키만 보낸다.
 * 인증키가 든 요청 주소는 오류에도 보관본에도 남기지 않는다.
 */
import type { Deal } from '../domain/trade'

const ENDPOINT = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade'
const PAGE = 1000
const MAX_PAGES = 20
/** 동시에 부르는 수 */
const PARALLEL = 4
const PREFIX = 'fund.trade.'
const MAX_KEPT = 40
/** 보관본 전체의 글자 수. 아이폰의 저장 공간(약 250만 자)에서 앱의 다른 저장이 쓸 자리를 남긴다. */
const MAX_CHARS = 1_000_000
const HOUR = 3_600_000
/** 신고와 해제가 늦게 올라오는 최근 달은 자주 다시 읽는다. */
const FRESH_RECENT = 12 * HOUR
const FRESH_OLD = 7 * 24 * HOUR
const RECENT_MONTHS = 3

export const TRADE_FAILED = '실거래가를 불러오지 못했어요.'
export const TRADE_QUOTA = '오늘 조회 한도를 다 썼어요.'

export class TradeError extends Error {}

export interface TradeMonths {
  deals: Deal[]
  /** 가장 오래된 응답을 받은 시각 */
  fetchedAt: number
}

export interface TradeSource {
  /** months는 YYYYMM, thisMonth는 오늘의 YYYYMM */
  months(sgg: string, months: readonly string[], thisMonth: string): Promise<TradeMonths>
}

interface Kept {
  at: number
  deals: Deal[]
}

/** 지울 때마다 늘어난다. 지우기 전에 시작한 조회의 답은 보관하지 않는다. */
let epoch = 0

const keptNames = () => Object.keys(localStorage).filter((k) => k.startsWith(PREFIX))

/** 어느 지역을 봤는지 남지 않게 보관본을 모두 지운다. */
export function clearTrades(): void {
  epoch += 1
  clearKept()
}

function clearKept() {
  try {
    keptNames().forEach((k) => localStorage.removeItem(k))
  } catch {
    // 저장소를 쓸 수 없으면 지울 것도 없다.
  }
}

const DIRECT = 1
const CANCELLED = 2

/** 자리를 덜 차지하게 거래를 값의 배열로 담는다. */
const pack = ({ at, deals }: Kept) =>
  JSON.stringify({
    at,
    rows: deals.map((d) => [d.dong, d.apt, d.area, d.floor, d.price, d.date, (d.direct ? DIRECT : 0) | (d.cancelled ? CANCELLED : 0)]),
  })

type Packed = [string, string, number, number | null, number, string, number]

function read(name: string): Kept | null {
  try {
    const value = JSON.parse(localStorage.getItem(name) ?? 'null') as { at?: unknown; rows?: unknown } | null
    if (!value || typeof value.at !== 'number' || !Array.isArray(value.rows)) return null
    const deals = (value.rows as Packed[]).map(([dong, apt, area, floor, price, date, flags]) => ({
      dong,
      apt,
      area,
      floor,
      price,
      date,
      direct: (flags & DIRECT) !== 0,
      cancelled: (flags & CANCELLED) !== 0,
    }))
    return { at: value.at, deals }
  } catch {
    return null
  }
}

/** 새 보관본의 자리를 먼저 만들고 쓴다. 많이 쌓이면 오래된 것부터 지워 앱의 다른 저장 공간을 남긴다. */
function keep(name: string, value: Kept) {
  try {
    const text = pack(value)
    localStorage.removeItem(name)
    const others = keptNames()
      .map((k) => {
        const stored = localStorage.getItem(k) ?? ''
        return { k, size: k.length + stored.length, at: Number(/^\{"at":(\d+)/.exec(stored)?.[1] ?? 0) }
      })
      .sort((a, b) => a.at - b.at)
    let total = name.length + text.length + others.reduce((sum, o) => sum + o.size, 0)
    let count = others.length + 1
    for (const o of others) {
      if (total <= MAX_CHARS && count <= MAX_KEPT) break
      localStorage.removeItem(o.k)
      total -= o.size
      count -= 1
    }
    if (total <= MAX_CHARS) localStorage.setItem(name, text)
  } catch {
    // 저장 공간이 찼으면 보관본을 모두 내놓아 로그인과 화면 보관, 앱 잠금이 쓸 수 있게 한다.
    clearKept()
  }
}

const monthIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(4))

function parseDeal(node: Element): Deal | null {
  const text = (tag: string) => node.getElementsByTagName(tag)[0]?.textContent?.trim() ?? ''
  const price = Number(text('dealAmount').replaceAll(',', '')) * 10_000
  const area = Number(text('excluUseAr'))
  const [year, month, day] = [text('dealYear'), text('dealMonth'), text('dealDay')]
  const apt = text('aptNm')
  if (!apt || !(price > 0) || !(area > 0) || !year || !month || !day) return null
  const floor = text('floor')
  return {
    dong: text('umdNm'),
    apt,
    area,
    floor: floor && Number.isFinite(Number(floor)) ? Number(floor) : null,
    price,
    date: `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`,
    direct: text('dealingGbn') === '직거래',
    cancelled: text('cdealType') !== '',
  }
}

export function createTradeSource({
  key,
  fetchFn = (...args) => fetch(...args),
  now = () => Date.now(),
}: {
  key: string | undefined
  fetchFn?: typeof fetch
  now?: () => number
}): TradeSource | null {
  if (!key) return null

  let running = 0
  const waiting: (() => void)[] = []
  async function slot<T>(job: () => Promise<T>): Promise<T> {
    while (running >= PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve))
    running += 1
    try {
      return await job()
    } finally {
      running -= 1
      waiting.shift()?.()
    }
  }

  async function page(sgg: string, month: string, number: number) {
    const params = new URLSearchParams({ serviceKey: key!, LAWD_CD: sgg, DEAL_YMD: month, numOfRows: String(PAGE), pageNo: String(number) })
    let body: string
    try {
      body = await slot(async () => (await fetchFn(`${ENDPOINT}?${params}`)).text())
    } catch {
      throw new TradeError(TRADE_FAILED)
    }
    const doc = new DOMParser().parseFromString(body, 'text/xml')
    const value = (tag: string) => doc.getElementsByTagName(tag)[0]?.textContent?.trim()
    if (value('returnReasonCode') === '22') throw new TradeError(TRADE_QUOTA)
    const total = Number(value('totalCount'))
    if (!/^0+$/.test(value('resultCode') ?? '') || !Number.isFinite(total)) throw new TradeError(TRADE_FAILED)
    return { total, deals: Array.from(doc.getElementsByTagName('item'), parseDeal).filter((d) => d !== null) }
  }

  async function download(sgg: string, month: string): Promise<Deal[]> {
    const first = await page(sgg, month, 1)
    const deals = first.deals
    const pages = Math.min(Math.ceil(first.total / PAGE), MAX_PAGES)
    for (let number = 2; number <= pages; number++) deals.push(...(await page(sgg, month, number)).deals)
    return deals
  }

  const pending = new Map<string, Promise<Kept>>()

  function one(sgg: string, month: string, thisMonth: string): Promise<Kept> {
    const name = `${PREFIX}${sgg}.${month}`
    const kept = read(name)
    const fresh = monthIndex(thisMonth) - monthIndex(month) < RECENT_MONTHS ? FRESH_RECENT : FRESH_OLD
    const age = kept ? now() - kept.at : Infinity
    if (kept && age >= 0 && age < fresh) return Promise.resolve(kept)
    let job = pending.get(name)
    if (!job) {
      const since = epoch
      job = download(sgg, month)
        .then((deals) => {
          const value = { at: now(), deals }
          if (since === epoch) keep(name, value)
          return value
        })
        .catch((error: unknown) => {
          if (kept) return kept
          throw error
        })
        .finally(() => pending.delete(name))
      pending.set(name, job)
    }
    return job
  }

  return {
    async months(sgg, months, thisMonth) {
      const answers = await Promise.all(months.map((month) => one(sgg, month, thisMonth)))
      return { deals: answers.flatMap((a) => a.deals), fetchedAt: Math.min(...answers.map((a) => a.at)) }
    },
  }
}
