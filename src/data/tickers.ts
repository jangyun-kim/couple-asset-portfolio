/**
 * 종목 이름 검색에 쓰는 대표 종목 목록. 직접 작성했으며 항목마다 공개 페이지에서 코드와 이름을 확인했다(2026-12-02).
 * 확인하지 못한 종목은 넣지 않는다. data.go.kr 등 재배포가 제한된 목록은 복사하지 않는다.
 *
 *   코스피 주식        https://en.wikipedia.org/wiki/KOSPI_200 의 구성 종목 표
 *   코스닥 주식        https://www.tradingview.com/symbols/KRX-KOSDAQ/components/ 의 공개 구간,
 *                      https://stockanalysis.com/quote/kosdaq/<코드>/
 *   국내 상장 ETF      https://stockanalysis.com/quote/krx/<코드>/
 *   미국 주식          https://en.wikipedia.org/wiki/List_of_S%26P_500_companies 의 표
 *   미국 ETF           https://stockanalysis.com/etf/<티커>/
 *
 * 국내 상장 ETF는 시장이 KOSPI다. 시장 이전이나 이름 변경이 있으면 다시 확인해 고친다.
 */
import type { Market } from '../domain/types'

export interface TickerEntry {
  market: Market
  ticker: string
  name: string
  aliases?: string[]
}

type Row = [ticker: string, name: string, ...aliases: string[]]

const list = (market: Market, rows: Row[]): TickerEntry[] =>
  rows.map(([ticker, name, ...aliases]) => ({ market, ticker, name, ...(aliases.length > 0 ? { aliases } : {}) }))

export const TICKERS: readonly TickerEntry[] = [
  // 코스피
  ...list('KOSPI', [
    ['005930', '삼성전자', 'Samsung Electronics'],
    ['000660', 'SK하이닉스', 'SK hynix', '에스케이하이닉스'],
    ['373220', 'LG에너지솔루션', 'LG Energy Solution', '엘지에너지솔루션'],
    ['207940', '삼성바이오로직스', 'Samsung Biologics'],
    ['005380', '현대차', '현대자동차', 'Hyundai Motor'],
    ['000270', '기아', '기아차', 'Kia'],
    ['068270', '셀트리온', 'Celltrion'],
    ['105560', 'KB금융', 'KB Financial'],
    ['055550', '신한지주', '신한금융지주', 'Shinhan Financial'],
    ['035420', 'NAVER', '네이버'],
    ['035720', '카카오', 'Kakao'],
    ['005490', 'POSCO홀딩스', '포스코홀딩스'],
    ['051910', 'LG화학', 'LG Chem', '엘지화학'],
    ['006400', '삼성SDI', 'Samsung SDI', '삼성에스디아이'],
    ['012330', '현대모비스', 'Hyundai Mobis'],
    ['028260', '삼성물산', 'Samsung C&T'],
    ['066570', 'LG전자', 'LG Electronics', '엘지전자'],
    ['032830', '삼성생명', 'Samsung Life'],
    ['086790', '하나금융지주', 'Hana Financial'],
    ['015760', '한국전력', '한전', 'KEPCO'],
    ['034020', '두산에너빌리티', 'Doosan Enerbility'],
    ['012450', '한화에어로스페이스', 'Hanwha Aerospace'],
    ['329180', 'HD현대중공업', 'HD Hyundai Heavy Industries'],
    ['042660', '한화오션', 'Hanwha Ocean'],
    ['009540', 'HD한국조선해양', 'HD KSOE'],
    ['010140', '삼성중공업', 'Samsung Heavy Industries'],
    ['003670', '포스코퓨처엠', 'POSCO Future M'],
    ['096770', 'SK이노베이션', 'SK Innovation'],
    ['034730', 'SK', '에스케이'],
    ['017670', 'SK텔레콤', 'SK Telecom'],
    ['030200', 'KT', '케이티'],
    ['032640', 'LG유플러스', 'LG Uplus', '엘지유플러스'],
    ['033780', 'KT&G', '케이티앤지'],
    ['316140', '우리금융지주', 'Woori Financial'],
    ['138040', '메리츠금융지주', 'Meritz Financial'],
    ['000810', '삼성화재', 'Samsung Fire & Marine'],
    ['009150', '삼성전기', 'Samsung Electro-Mechanics'],
    ['018260', '삼성에스디에스', '삼성SDS', 'Samsung SDS'],
    ['003550', 'LG', '엘지'],
    ['011200', 'HMM', '에이치엠엠'],
    ['003490', '대한항공', 'Korean Air'],
    ['259960', '크래프톤', 'Krafton'],
    ['323410', '카카오뱅크', 'KakaoBank'],
    ['352820', '하이브', 'Hybe'],
    ['010130', '고려아연', 'Korea Zinc'],
    ['064350', '현대로템', 'Hyundai Rotem'],
    ['042700', '한미반도체', 'Hanmi Semiconductor'],
  ]),
  // 코스닥
  ...list('KOSDAQ', [
    ['196170', '알테오젠', 'Alteogen'],
    ['277810', '레인보우로보틱스', 'Rainbow Robotics'],
    ['247540', '에코프로비엠', 'Ecopro BM'],
    ['086520', '에코프로', 'Ecopro'],
    ['036930', '주성엔지니어링', 'Jusung Engineering'],
    ['000250', '삼천당제약', 'Sam Chun Dang Pharm'],
    ['222800', '심텍', 'Simmtech'],
    ['108490', '로보티즈', 'ROBOTIS'],
    ['058470', '리노공업', 'Leeno Industrial'],
    ['028300', 'HLB', '에이치엘비'],
    ['068760', '셀트리온제약', 'Celltrion Pharm'],
    ['035900', 'JYP Ent.', 'JYP Entertainment', '제이와이피'],
    ['041510', '에스엠', 'SM Entertainment', 'SM'],
    ['263750', '펄어비스', 'Pearl Abyss'],
    ['293490', '카카오게임즈', 'Kakao Games'],
    ['357780', '솔브레인', 'Soulbrain'],
    ['240810', '원익IPS', 'Wonik IPS', '원익아이피에스'],
    ['039030', '이오테크닉스', 'EO Technics'],
    ['145020', '휴젤', 'Hugel'],
    ['214150', '클래시스', 'Classys'],
    ['214450', '파마리서치', 'PharmaResearch'],
  ]),
  // 국내 상장 ETF
  ...list('KOSPI', [
    ['069500', 'KODEX 200', '코덱스 200'],
    ['102110', 'TIGER 200', '타이거 200'],
    ['122630', 'KODEX 레버리지', '코덱스 레버리지'],
    ['114800', 'KODEX 인버스', '코덱스 인버스'],
    ['252670', 'KODEX 200선물인버스2X', '코덱스 곱버스'],
    ['229200', 'KODEX 코스닥150', '코덱스 코스닥150'],
    ['233740', 'KODEX 코스닥150레버리지', '코덱스 코스닥150 레버리지'],
    ['360750', 'TIGER 미국S&P500', '타이거 미국S&P500'],
    ['133690', 'TIGER 미국나스닥100', '타이거 미국나스닥100'],
    ['379800', 'KODEX 미국S&P500', '코덱스 미국S&P500'],
    ['379810', 'KODEX 미국나스닥100', '코덱스 미국나스닥100'],
    ['360200', 'ACE 미국S&P500', '에이스 미국S&P500'],
    ['458730', 'TIGER 미국배당다우존스', '타이거 미국배당다우존스'],
    ['381180', 'TIGER 미국필라델피아반도체나스닥', '타이거 미국반도체'],
    ['381170', 'TIGER 미국테크TOP10', '타이거 미국테크'],
    ['091160', 'KODEX 반도체', '코덱스 반도체'],
    ['305720', 'KODEX 2차전지산업', '코덱스 2차전지'],
    ['305540', 'TIGER 2차전지테마', '타이거 2차전지'],
    ['132030', 'KODEX 골드선물(H)', '코덱스 골드선물'],
    ['411060', 'ACE KRX금현물', '에이스 금현물'],
  ]),
  // 미국 주식
  ...list('OVERSEAS', [
    ['AAPL', '애플', 'Apple'],
    ['MSFT', '마이크로소프트', 'Microsoft'],
    ['NVDA', '엔비디아', 'Nvidia'],
    ['AMZN', '아마존', 'Amazon'],
    ['GOOGL', '알파벳 A', '구글', 'Alphabet', 'Google'],
    ['GOOG', '알파벳 C', '구글', 'Alphabet', 'Google'],
    ['META', '메타', 'Meta Platforms', '페이스북'],
    ['TSLA', '테슬라', 'Tesla'],
    ['AVGO', '브로드컴', 'Broadcom'],
    ['BRK.B', '버크셔 해서웨이 B', 'Berkshire Hathaway'],
    ['JPM', 'JP모건체이스', 'JPMorgan Chase', '제이피모건'],
    ['V', '비자', 'Visa'],
    ['MA', '마스터카드', 'Mastercard'],
    ['UNH', '유나이티드헬스', 'UnitedHealth'],
    ['XOM', '엑슨모빌', 'ExxonMobil'],
    ['LLY', '일라이 릴리', 'Eli Lilly'],
    ['JNJ', '존슨앤드존슨', 'Johnson & Johnson', '존슨앤존슨'],
    ['WMT', '월마트', 'Walmart'],
    ['COST', '코스트코', 'Costco'],
    ['PG', '프록터앤드갬블', 'Procter & Gamble', 'P&G'],
    ['HD', '홈디포', 'Home Depot'],
    ['KO', '코카콜라', 'Coca-Cola'],
    ['PEP', '펩시코', 'PepsiCo', '펩시'],
    ['MCD', '맥도날드', "McDonald's"],
    ['SBUX', '스타벅스', 'Starbucks'],
    ['NKE', '나이키', 'Nike'],
    ['DIS', '월트 디즈니', 'Walt Disney', '디즈니'],
    ['NFLX', '넷플릭스', 'Netflix'],
    ['AMD', 'AMD', 'Advanced Micro Devices', '에이엠디'],
    ['INTC', '인텔', 'Intel'],
    ['QCOM', '퀄컴', 'Qualcomm'],
    ['MU', '마이크론', 'Micron Technology'],
    ['ADBE', '어도비', 'Adobe'],
    ['CRM', '세일즈포스', 'Salesforce'],
    ['ORCL', '오라클', 'Oracle'],
    ['CSCO', '시스코', 'Cisco'],
    ['IBM', 'IBM', '아이비엠'],
    ['PYPL', '페이팔', 'PayPal'],
    ['UBER', '우버', 'Uber'],
    ['ABNB', '에어비앤비', 'Airbnb'],
    ['BA', '보잉', 'Boeing'],
    ['PLTR', '팔란티어', 'Palantir'],
    ['PFE', '화이자', 'Pfizer'],
    ['MRK', '머크', 'Merck'],
    ['ABBV', '애브비', 'AbbVie'],
    ['BAC', '뱅크오브아메리카', 'Bank of America'],
    ['T', 'AT&T', '에이티앤티'],
    ['VZ', '버라이즌', 'Verizon'],
    ['CVX', '셰브론', 'Chevron'],
    ['O', '리얼티 인컴', 'Realty Income'],
  ]),
  // 미국 ETF
  ...list('OVERSEAS', [
    ['SPY', 'SPDR S&P 500 ETF', 'S&P500'],
    ['VOO', 'Vanguard S&P 500 ETF', '뱅가드 S&P500'],
    ['IVV', 'iShares Core S&P 500 ETF', '아이셰어즈 S&P500'],
    ['QQQ', 'Invesco QQQ', '나스닥100'],
    ['QQQM', 'Invesco NASDAQ 100 ETF', '나스닥100'],
    ['VTI', 'Vanguard Morningstar Total Stock Market ETF', '뱅가드 미국 전체'],
    ['SCHD', 'Schwab US Dividend Equity ETF', '슈왑 배당'],
    ['JEPI', 'JPMorgan Equity Premium Income ETF', '제피'],
    ['JEPQ', 'JPMorgan NASDAQ Equity Premium Income ETF', '제피큐'],
    ['SOXL', 'Direxion Daily Semiconductor Bull 3X', '속슬'],
    ['TQQQ', 'ProShares UltraPro QQQ', '티큐'],
    ['SMH', 'VanEck Semiconductor ETF', '반도체'],
  ]),
]

const fold = (text: string) => text.replace(/\s/g, '').toLowerCase()

/** 0 똑같음, 1 앞부분 일치, 2 이름·별칭의 중간 일치. 코드는 앞부분만 본다. */
function rank(entry: TickerEntry, query: string): number | undefined {
  const code = fold(entry.ticker)
  const names = [entry.name, ...(entry.aliases ?? [])].map(fold)
  if (code === query || names.includes(query)) return 0
  if (code.startsWith(query) || names.some((n) => n.startsWith(query))) return 1
  return names.some((n) => n.includes(query)) ? 2 : undefined
}

/** 이름·별칭·코드로 찾는다. 공백과 대소문자는 무시하고, 같은 순위는 목록의 순서를 따른다. */
export function searchTickers(query: string, limit = 8): TickerEntry[] {
  const wanted = fold(cleanTickerInput(query).ticker)
  if (!wanted) return []
  return TICKERS.flatMap((entry) => {
    const score = rank(entry, wanted)
    return score === undefined ? [] : [{ entry, score }]
  })
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((x) => x.entry)
}

export const findTicker = (market: Market, ticker: string): TickerEntry | undefined => {
  const wanted = ticker.trim().toUpperCase()
  return TICKERS.find((t) => t.market === market && t.ticker === wanted)
}

const PREFIX_MARKET: Record<string, Market> = {
  KRX: 'KOSPI',
  KOSPI: 'KOSPI',
  KOSDAQ: 'KOSDAQ',
  NASDAQ: 'OVERSEAS',
  NYSE: 'OVERSEAS',
  NYSEARCA: 'OVERSEAS',
  NYSEAMERICAN: 'OVERSEAS',
  AMEX: 'OVERSEAS',
  BATS: 'OVERSEAS',
}

/** 입력하거나 붙여넣은 종목코드를 대문자로 다듬는다. 아는 거래소 접두어는 떼고 그 시장을 알려준다. */
export function cleanTickerInput(raw: string): { ticker: string; market?: Market } {
  const value = raw.trim().toUpperCase()
  const match = /^([A-Z]+)\s*:\s*(.+)$/.exec(value)
  const market = match ? PREFIX_MARKET[match[1]!] : undefined
  return market ? { ticker: match![2]!, market } : { ticker: value }
}
