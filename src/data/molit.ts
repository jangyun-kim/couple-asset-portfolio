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
  try {
    keptNames().forEach((k) => localStorage.removeItem(k))
  } catch {
    // 저장소를 쓸 수 없으면 지울 것도 없다.
  }
}

function read(name: string): Kept | null {
  try {
    const value = JSON.parse(localStorage.getItem(name) ?? 'null') as Partial<Kept> | null
    return value && typeof value.at === 'number' && Array.isArray(value.deals) ? (value as Kept) : null
  } catch {
    return null
  }
}

/** 많이 쌓이면 오래된 것부터 지워 앱의 다른 저장 공간을 남긴다. */
function keep(name: string, value: Kept) {
  try {
    localStorage.setItem(name, JSON.stringify(value))
    const names = keptNames()
    if (names.length <= MAX_KEPT) return
    names
      .map((k) => [k, read(k)?.at ?? 0] as const)
      .sort((a, b) => a[1] - b[1])
      .slice(0, names.length - MAX_KEPT)
      .forEach(([k]) => localStorage.removeItem(k))
  } catch {
    // 보관은 호출을 줄이는 기능이다.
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
