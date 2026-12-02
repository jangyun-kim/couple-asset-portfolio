import type { Portfolio } from '../domain/types'

const ME = 'owner-me'
const SPOUSE = 'owner-spouse'
const JOINT = 'owner-joint'

/** 체험 모드와 테스트에 쓰는 가짜 데이터 */
export const DEMO: Portfolio = {
  owners: [
    { id: ME, name: '본인' },
    { id: SPOUSE, name: '배우자' },
    { id: JOINT, name: '공동' },
  ],
  assets: [
    { id: 'asset-samsung', category: 'stock', kind: '코스피', name: '삼성전자', ownerId: ME, memo: '', market: 'KOSPI', ticker: '005930', quantity: 200, avgPrice: 65_000 },
    { id: 'asset-tiger200', category: 'stock', kind: '코스피', name: 'TIGER 200', ownerId: SPOUSE, memo: '', market: 'KOSPI', ticker: '102110', quantity: 300, avgPrice: 36_000 },
    { id: 'asset-aapl', category: 'stock', kind: '해외', name: 'Apple', ownerId: ME, memo: '', market: 'OVERSEAS', ticker: 'AAPL', quantity: 40, avgPrice: 190 },
    { id: 'asset-voo', category: 'stock', kind: '해외', name: 'VOO', ownerId: SPOUSE, memo: '', market: 'OVERSEAS', ticker: 'VOO', quantity: 25, avgPrice: 520 },
    { id: 'asset-deposit', category: 'savings', kind: '예금', name: '정기예금', ownerId: ME, memo: '', amount: 25_000_000, rate: 3.4, maturity: '2027-01-15' },
    { id: 'asset-installment', category: 'savings', kind: '적금', name: '자유적금', ownerId: SPOUSE, memo: '월 50만원', amount: 13_000_000, maturity: '2027-06-20' },
    { id: 'asset-subscription', category: 'savings', kind: '청약통장', name: '주택청약', ownerId: SPOUSE, memo: '', amount: 6_000_000 },
    { id: 'asset-jeonse', category: 'jeonse', kind: '전세보증금', name: '우리집 전세보증금', ownerId: JOINT, memo: '', amount: 300_000_000, maturity: '2027-09-30' },
    { id: 'asset-checking', category: 'cash', kind: '입출금', name: '생활비 통장', ownerId: JOINT, memo: '', amount: 6_000_000 },
    { id: 'asset-emergency', category: 'cash', kind: '보유 현금', name: '비상금', ownerId: ME, memo: '', amount: 2_000_000 },
    { id: 'asset-pension-fund', category: 'pension', kind: '연금저축', name: '연금저축펀드', ownerId: ME, memo: '', amount: 14_000_000, principal: 12_000_000 },
    { id: 'asset-irp', category: 'pension', kind: 'IRP', name: '개인형 IRP', ownerId: SPOUSE, memo: '', amount: 6_000_000, principal: 5_500_000 },
    { id: 'asset-index-fund', category: 'invest', kind: '펀드', name: '인덱스 펀드', ownerId: SPOUSE, memo: '', amount: 5_000_000, principal: 4_600_000 },
    { id: 'asset-gold', category: 'invest', kind: '금', name: '금 현물', ownerId: JOINT, memo: '', amount: 3_000_000, principal: 2_500_000 },
  ],
  loans: [
    { id: 'loan-jeonse', ownerId: JOINT, name: '전세자금대출', kind: '전세대출', memo: '', balance: 180_000_000, rate: 3.8, maturity: '2027-09-30', assetId: 'asset-jeonse' },
    { id: 'loan-credit', ownerId: ME, name: '신용대출', kind: '신용', memo: '', balance: 10_000_000, rate: 5.2, maturity: '2027-03-10' },
  ],
  goals: [
    { id: 'goal-net', type: 'net', name: '순자산 3억 만들기', target: 300_000_000, targetMonth: '2028-12', scope: 'all', memo: '' },
    { id: 'goal-cash', type: 'category', category: 'cash', name: '비상자금 2,000만원', target: 20_000_000, targetMonth: '2027-12', scope: 'all', memo: '' },
    { id: 'goal-credit', type: 'loan', refId: 'loan-credit', name: '신용대출 다 갚기', target: 20_000_000, targetMonth: '2027-03', scope: ME, memo: '' },
  ],
  schedules: [],
  checks: {},
  settings: { monthlyExpense: 3_500_000 },
  snapshots: [
    { month: '2026-01', net: 204_000_000 },
    { month: '2026-02', net: 208_000_000 },
    { month: '2026-03', net: 213_000_000 },
    { month: '2026-04', net: 217_000_000 },
    { month: '2026-05', net: 221_000_000 },
    { month: '2026-06', net: 226_000_000 },
    { month: '2026-07', net: 230_000_000 },
    { month: '2026-08', net: 229_000_000 },
    { month: '2026-09', net: 237_000_000 },
    { month: '2026-10', net: 241_000_000 },
    { month: '2026-11', net: 246_000_000 },
  ],
  quotes: {
    'asset-samsung': 75_000,
    'asset-tiger200': 40_000,
    'asset-aapl': 250,
    'asset-voo': 600,
  },
  quoteNames: {
    'asset-samsung': '삼성전자',
    'asset-tiger200': 'TIGER 200',
    'asset-aapl': 'Apple Inc',
    'asset-voo': 'Vanguard S&P 500 ETF',
  },
  fx: 1400,
  fetchedAt: '2026-12-02T00:00:00.000Z',
}
