/**
 * 국토교통부 아파트 매매·전월세 실거래가. 브라우저가 직접 부르고, 시·군·구 코드와 계약 월, 인증키만 보낸다.
 * 인증키가 든 요청 주소는 오류에도 보관본에도 남기지 않는다.
 */
import type { Deal, RentDeal } from '../domain/trade'

const SERVICE = 'https://apis.data.go.kr/1613000/'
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

export interface TradeMonths<D = Deal> {
  deals: D[]
  /** 가장 오래된 응답을 받은 시각 */
  fetchedAt: number
}

export interface TradeSource {
  /** 매매. months는 YYYYMM, thisMonth는 오늘의 YYYYMM */
  months(sgg: string, months: readonly string[], thisMonth: string): Promise<TradeMonths>
  /** 전월세 */
  rents(sgg: string, months: readonly string[], thisMonth: string): Promise<TradeMonths<RentDeal>>
}

interface Kept<D = unknown> {
  at: number
  deals: D[]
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

/** 서비스마다 다른 것 */
interface Service<D> {
  path: string
  /** 보관본 이름의 앞부분 */
  prefix: string
  parse(node: Element): D | null
  /** 보관할 글. 오래된 것부터 지우므로 `{"at":시각`으로 시작한다. */
  pack(kept: Kept<D>): string
  /** 모양이 다르면 null이거나 던진다. */
  unpack(value: unknown): D[] | null
}

/** 자리를 덜 차지하게 거래를 값의 배열로 담는다. */
const packSales = ({ at, deals }: Kept<Deal>) =>
  JSON.stringify({
    at,
    rows: deals.map((d) => [d.dong, d.apt, d.area, d.floor, d.price, d.date, (d.direct ? DIRECT : 0) | (d.cancelled ? CANCELLED : 0)]),
  })

type Packed = [string, string, number, number | null, number, string, number]

function unpackSales(value: unknown): Deal[] | null {
  const { rows } = value as { rows?: unknown }
  if (!Array.isArray(rows)) return null
  return (rows as Packed[]).map(([dong, apt, area, floor, price, date, flags]) => ({
    dong,
    apt,
    area,
    floor,
    price,
    date,
    direct: (flags & DIRECT) !== 0,
    cancelled: (flags & CANCELLED) !== 0,
  }))
}

const CONTRACTS: readonly RentDeal['contract'][] = ['', 'new', 'renewal']

type PackedRent = [number, number, number | null, number, number, string, number]

/** 전월세는 거래가 많아 단지 이름을 한 번만 담고, 금액은 만원으로 담는다. */
function packRents({ at, deals }: Kept<RentDeal>) {
  const names = new Map<string, number>()
  const rows = deals.map((d): PackedRent => {
    const id = JSON.stringify([d.dong, d.apt])
    const name = names.get(id) ?? names.set(id, names.size).get(id)!
    return [name, d.area, d.floor, d.deposit / 10_000, d.monthly / 10_000, d.date.slice(2).replaceAll('-', ''), CONTRACTS.indexOf(d.contract)]
  })
  return JSON.stringify({ at, names: [...names.keys()].map((id) => JSON.parse(id) as unknown), rows })
}

function unpackRents(value: unknown): RentDeal[] | null {
  const { names, rows } = value as { names?: unknown; rows?: unknown }
  if (!Array.isArray(names) || !Array.isArray(rows)) return null
  return (rows as PackedRent[]).map(([name, area, floor, deposit, monthly, date, contract]) => {
    const [dong, apt] = (names as [string, string][])[name]!
    return {
      dong,
      apt,
      area,
      floor,
      deposit: deposit * 10_000,
      monthly: monthly * 10_000,
      date: `20${date.slice(0, 2)}-${date.slice(2, 4)}-${date.slice(4)}`,
      contract: CONTRACTS[contract]!,
    }
  })
}

function read<D>(name: string, service: Service<D>): Kept<D> | null {
  try {
    const value = JSON.parse(localStorage.getItem(name) ?? 'null') as { at?: unknown } | null
    if (!value || typeof value.at !== 'number') return null
    const deals = service.unpack(value)
    return deals && { at: value.at, deals }
  } catch {
    return null
  }
}

/** 새 보관본의 자리를 먼저 만들고 쓴다. 많이 쌓이면 오래된 것부터 지워 앱의 다른 저장 공간을 남긴다. */
function keep(name: string, text: string) {
  try {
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

const reader = (node: Element) => (tag: string) => node.getElementsByTagName(tag)[0]?.textContent?.trim() ?? ''

/** 만원 글을 원으로. 비었으면 NaN. */
const won = (text: string) => (text ? Number(text.replaceAll(',', '')) * 10_000 : NaN)

/** 두 서비스에 공통인 값. 모자라면 null. */
function parsePlace(text: (tag: string) => string) {
  const area = Number(text('excluUseAr'))
  const [year, month, day] = [text('dealYear'), text('dealMonth'), text('dealDay')]
  const apt = text('aptNm')
  if (!apt || !(area > 0) || !year || !month || !day) return null
  const floor = text('floor')
  return {
    dong: text('umdNm'),
    apt,
    area,
    floor: floor && Number.isFinite(Number(floor)) ? Number(floor) : null,
    date: `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`,
  }
}

function parseSale(node: Element): Deal | null {
  const text = reader(node)
  const place = parsePlace(text)
  const price = won(text('dealAmount'))
  if (!place || !(price > 0)) return null
  return { ...place, price, direct: text('dealingGbn') === '직거래', cancelled: text('cdealType') !== '' }
}

const CONTRACT_MARKS: Record<string, RentDeal['contract']> = { 신규: 'new', 갱신: 'renewal' }

function parseRent(node: Element): RentDeal | null {
  const text = reader(node)
  const place = parsePlace(text)
  const deposit = won(text('deposit'))
  const monthly = won(text('monthlyRent') || '0')
  if (!place || !(deposit >= 0) || !(monthly >= 0) || deposit + monthly === 0) return null
  return { ...place, deposit, monthly, contract: CONTRACT_MARKS[text('contractType')] ?? '' }
}

const SALES: Service<Deal> = {
  path: 'RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade',
  prefix: PREFIX,
  parse: parseSale,
  pack: packSales,
  unpack: unpackSales,
}

/** 보관본 이름이 PREFIX로 시작해 지우기와 크기 제한에 함께 든다. */
const RENTS: Service<RentDeal> = {
  path: 'RTMSDataSvcAptRent/getRTMSDataSvcAptRent',
  prefix: `${PREFIX}rent.`,
  parse: parseRent,
  pack: packRents,
  unpack: unpackRents,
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

  async function page<D>(service: Service<D>, sgg: string, month: string, number: number) {
    const params = new URLSearchParams({ serviceKey: key!, LAWD_CD: sgg, DEAL_YMD: month, numOfRows: String(PAGE), pageNo: String(number) })
    let body: string
    try {
      body = await slot(async () => (await fetchFn(`${SERVICE}${service.path}?${params}`)).text())
    } catch {
      throw new TradeError(TRADE_FAILED)
    }
    const doc = new DOMParser().parseFromString(body, 'text/xml')
    const value = (tag: string) => doc.getElementsByTagName(tag)[0]?.textContent?.trim()
    if (value('returnReasonCode') === '22') throw new TradeError(TRADE_QUOTA)
    const total = Number(value('totalCount'))
    if (!/^0+$/.test(value('resultCode') ?? '') || !Number.isFinite(total)) throw new TradeError(TRADE_FAILED)
    return { total, deals: Array.from(doc.getElementsByTagName('item'), service.parse).filter((d) => d !== null) }
  }

  async function download<D>(service: Service<D>, sgg: string, month: string): Promise<D[]> {
    const first = await page(service, sgg, month, 1)
    const deals = first.deals
    const pages = Math.min(Math.ceil(first.total / PAGE), MAX_PAGES)
    for (let number = 2; number <= pages; number++) deals.push(...(await page(service, sgg, month, number)).deals)
    return deals
  }

  const pending = new Map<string, Promise<Kept>>()

  function one<D>(service: Service<D>, sgg: string, month: string, thisMonth: string): Promise<Kept<D>> {
    const name = `${service.prefix}${sgg}.${month}`
    const kept = read(name, service)
    const fresh = monthIndex(thisMonth) - monthIndex(month) < RECENT_MONTHS ? FRESH_RECENT : FRESH_OLD
    const age = kept ? now() - kept.at : Infinity
    if (kept && age >= 0 && age < fresh) return Promise.resolve(kept)
    let job = pending.get(name) as Promise<Kept<D>> | undefined
    if (!job) {
      const since = epoch
      job = download(service, sgg, month)
        .then((deals) => {
          const value = { at: now(), deals }
          if (since === epoch) keep(name, service.pack(value))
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

  async function gather<D>(service: Service<D>, sgg: string, months: readonly string[], thisMonth: string): Promise<TradeMonths<D>> {
    const answers = await Promise.all(months.map((month) => one(service, sgg, month, thisMonth)))
    return { deals: answers.flatMap((a) => a.deals), fetchedAt: Math.min(...answers.map((a) => a.at)) }
  }

  return {
    months: (sgg, months, thisMonth) => gather(SALES, sgg, months, thisMonth),
    rents: (sgg, months, thisMonth) => gather(RENTS, sgg, months, thisMonth),
  }
}
