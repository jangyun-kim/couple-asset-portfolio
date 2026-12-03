/**
 * 월별 순자산 기록 (Google Apps Script).
 *
 * 앱이 만든 시트에서 확장 프로그램 → Apps Script를 열고 이 파일 전체를 붙여넣은 뒤 install을 한 번 실행한다.
 * 그 뒤로 매일 한 번 이번 달의 순자산을 snapshots 탭에 덮어쓴다. 다른 탭에는 쓰지 않는다.
 * 시세가 없고 직접 입력한 현재가도 없는 종목이 있으면 그날은 기록하지 않는다.
 *
 * 탭·열 구조와 평가 방식은 앱(src/data/google/schema.ts, sheetsRepository.ts, src/domain/valuation.ts)과 같아야 하므로
 * 바꾸면 둘 다 고친다. 이름이 _로 끝나는 함수는 실행 목록에 보이지 않는 내부 함수다.
 *
 * @OnlyCurrentDoc
 */

const COLUMNS_ = {
  assets: ['id', 'ownerId', 'category', 'name', 'kind', 'memo', 'maturity', 'market', 'ticker', 'quantity', 'avgPrice', 'manualPrice', 'amount', 'principal', 'rate'],
  loans: ['id', 'ownerId', 'name', 'kind', 'memo', 'balance', 'rate', 'maturity', 'assetId'],
  quotes: ['assetId', 'price', 'name'],
  snapshots: ['month', 'net'],
}

const CATEGORIES_ = ['stock', 'invest', 'savings', 'pension', 'jeonse', 'realestate', 'cash', 'etc']
const SYMBOL_PREFIX_ = { KOSPI: 'KRX:', KOSDAQ: 'KOSDAQ:', OVERSEAS: '' }
const FX_KEY_ = '$fx'

/** 매일 한 번 recordSnapshot을 실행하는 트리거를 만든다. 이미 있으면 만들지 않는다. */
function install() {
  if (ScriptApp.getProjectTriggers().some((trigger) => trigger.getHandlerFunction() === 'recordSnapshot')) return
  ScriptApp.newTrigger('recordSnapshot')
    .timeBased()
    .everyDays(1)
    .atHour(22)
    .inTimezone(SpreadsheetApp.getActive().getSpreadsheetTimeZone())
    .create()
}

/** 이번 달 행에 지금의 순자산을 적는다. 행이 없으면 더한다. */
function recordSnapshot() {
  const book = SpreadsheetApp.getActive()
  const sheets = {}
  for (const tab of Object.keys(COLUMNS_)) {
    sheets[tab] = book.getSheetByName(tab)
    if (!sheets[tab]) return skip_(tab + ' 탭이 없어요.')
  }
  const read = (tab) => sheets[tab].getDataRange().getValues()

  const net = computeNet({
    assets: read('assets'),
    loans: read('loans'),
    quotes: read('quotes'),
    quoteFormulas: sheets.quotes.getDataRange().getFormulas(),
  })
  if (net === null) return skip_('평가할 수 없는 종목(시세와 직접 입력한 현재가가 모두 없음)이 있거나 assets·loans 탭의 머리글이 달라요.')

  const sheet = sheets.snapshots
  const rows = read('snapshots')
  if (!headerMatches_('snapshots', rows)) return skip_('snapshots 탭의 머리글이 달라요.')

  const zone = book.getSpreadsheetTimeZone()
  const month = Utilities.formatDate(new Date(), zone, 'yyyy-MM')
  const empty = rows.every(isBlankRow_)
  if (empty) COLUMNS_.snapshots.forEach((name, i) => sheet.getRange(1, i + 1).setValue(name))

  const found = rows.findIndex((row, i) => i > 0 && monthOf_(row[0], zone) === month)
  const target = found > 0 ? found + 1 : empty ? 2 : rows.length + 1
  if (target > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), target - sheet.getMaxRows())
  // 일반 텍스트로 정한 뒤에 써야 날짜로 바뀌지 않는다.
  sheet.getRange(target, 1).setNumberFormat('@').setValue(month)
  sheet.getRange(target, 2).setValue(net)
  console.log(month + ' 순자산을 기록했어요.')
}

/**
 * 앱이 보여주는 전체 순자산. 평가할 수 없는 종목이 있거나 assets·loans 탭을 읽을 수 없으면 null.
 * rows는 { assets, loans, quotes, quoteFormulas }이고 머리글을 포함한 행이다. quotes는 계산값, quoteFormulas는 같은 탭의 식이다.
 */
function computeNet(rows) {
  if (!headerMatches_('assets', rows.assets || []) || !headerMatches_('loans', rows.loans || [])) return null
  const assets = records_('assets', rows.assets, readAsset_)
  const loans = records_('loans', rows.loans, readLoan_)
  const quotes = records_('quotes', rows.quotes, readQuote_)
  const priceOf = new Map(quotes.map((quote) => [quote.id, quote.price]))
  const formulaOf = new Map()
  const formulas = rows.quoteFormulas || []
  formulas.forEach((row, r) => {
    // getFormulas는 식이 아닌 칸을 비워 두므로 id는 값에서 읽는다.
    const id = String(row[0] || (rows.quotes && rows.quotes[r] && rows.quotes[r][0]) || '')
    if (!formulaOf.has(id)) formulaOf.set(id, normalizeFormula_(row[1]))
  })
  const fx = priceOf.get(FX_KEY_)

  let total = 0
  for (const asset of assets) {
    let value = asset.amount
    if (asset.stock) {
      // 지금의 종목을 조회하는 식의 시세만 믿는다.
      const expected = priceFormula_(asset)
      const quoted = expected !== null && formulaOf.get(asset.id) === normalizeFormula_(expected) ? priceOf.get(asset.id) : undefined
      const price = quoted !== undefined ? quoted : asset.manualPrice
      const rate = asset.market === 'OVERSEAS' ? fx : 1
      if (price === undefined || rate === undefined) return null
      value = asset.quantity * price * rate
      if (!Number.isFinite(value)) return null
    }
    total += value
  }
  const net = total - loans.reduce((sum, loan) => sum + loan.balance, 0)
  return Number.isFinite(net) ? net : null
}

function skip_(reason) {
  console.log('오늘은 순자산을 기록하지 않았어요. ' + reason)
}

function isBlank_(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
}

function isBlankRow_(row) {
  return row.every(isBlank_)
}

function text_(v) {
  return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''
}

function required_(v) {
  const value = text_(v)
  return value.trim() ? value : undefined
}

/** 유한한 수. 문자열은 천 단위 쉼표까지 허용한다. 아니면 undefined. */
function number_(v) {
  const raw = typeof v === 'string' ? v.trim() : v
  const written = /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?([eE][+-]?\d+)?$/
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && written.test(raw) ? Number(raw.replace(/,/g, '')) : NaN
  return Number.isFinite(value) ? value : undefined
}

function amount_(v) {
  const value = number_(v)
  return value !== undefined && value >= 0 ? value : undefined
}

function price_(v) {
  const value = number_(v)
  return value !== undefined && value > 0 ? value : undefined
}

/** 아무것도 없는 탭이거나, 1행이 정해진 열 이름으로 시작한다. */
function headerMatches_(tab, rows) {
  return rows.every(isBlankRow_) || COLUMNS_[tab].every((column, i) => text_(rows[0] && rows[0][i]).trim() === column)
}

/** 머리글 아래에서 읽을 수 있는 행. 앱처럼 머리글이 다른 탭은 읽지 않고, id가 겹치면 앞의 것만 쓴다. */
function records_(tab, rows, read) {
  if (!rows || !headerMatches_(tab, rows)) return []
  const found = new Map()
  for (const row of rows.slice(1)) {
    if (isBlankRow_(row)) continue
    const item = read((column) => row[COLUMNS_[tab].indexOf(column)])
    if (item && !found.has(item.id)) found.set(item.id, item)
  }
  return Array.from(found.values())
}

function readAsset_(cell) {
  const id = required_(cell('id'))
  const category = cell('category')
  if (!id || !required_(cell('ownerId')) || CATEGORIES_.indexOf(category) < 0) return undefined
  if (category !== 'stock') {
    const amount = amount_(cell('amount'))
    return amount === undefined ? undefined : { id, stock: false, amount }
  }
  const market = cell('market')
  if (!Object.keys(SYMBOL_PREFIX_).includes(market)) return undefined
  const ticker = readTicker_(market, cell('ticker'))
  const quantity = amount_(cell('quantity'))
  if (!ticker || quantity === undefined || amount_(cell('avgPrice')) === undefined) return undefined
  return { id, stock: true, market, ticker, quantity, manualPrice: price_(cell('manualPrice')) }
}

/** 손으로 고쳐 숫자가 된 국내 종목코드는 앞의 0을 되살린다. */
function readTicker_(market, v) {
  if (typeof v === 'number' && market !== 'OVERSEAS') return Number.isInteger(v) && v >= 0 ? String(v).padStart(6, '0') : undefined
  return required_(v)
}

function readLoan_(cell) {
  const id = required_(cell('id'))
  const balance = amount_(cell('balance'))
  if (!id || !required_(cell('ownerId')) || balance === undefined || amount_(cell('rate')) === undefined) return undefined
  return { id, balance }
}

function readQuote_(cell) {
  const id = required_(cell('assetId'))
  return id ? { id, price: price_(cell('price')) } : undefined
}

/** 앱이 quotes 탭에 쓰는 가격 식. 앱이 식을 만들지 않는 id나 종목코드면 null. */
function priceFormula_(asset) {
  const plainId = /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(asset.id) && /[A-Za-z]/.test(asset.id) && Number.isNaN(Number(asset.id))
  const ticker = asset.ticker.trim().toUpperCase()
  const safe = asset.market === 'OVERSEAS' ? /^[A-Z0-9.:\-]{1,15}$/ : /^[0-9A-Z]{6}$/
  if (!plainId || !safe.test(ticker)) return null
  return '=IFERROR(GOOGLEFINANCE("' + SYMBOL_PREFIX_[asset.market] + ticker + '","price"),"")'
}

function normalizeFormula_(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/\s/g, '')
    .toUpperCase()
}

/** 월 칸의 YYYY-MM. 손으로 고쳐 날짜가 된 칸도 알아본다. */
function monthOf_(v, zone) {
  return Object.prototype.toString.call(v) === '[object Date]' ? Utilities.formatDate(v, zone, 'yyyy-MM') : text_(v).trim()
}

if (typeof module !== 'undefined') module.exports = { computeNet, recordSnapshot, install }
