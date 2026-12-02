const MAN = 10_000
const MAN_PER_EOK = 10_000

const group = (n: number) => n.toLocaleString('ko-KR')

/** 원 단위 금액을 표시한다. 1만원 이상은 만원 단위로 반올림한다. */
export function formatWon(v: number, opts: { hidden?: boolean } = {}): string {
  if (opts.hidden) return '••••••'

  const abs = Math.abs(v)
  const won = Math.round(abs)
  const sign = v < 0 && won > 0 ? '−' : ''
  if (won < MAN) return `${sign}${group(won)}원`

  const totalMan = Math.round(abs / MAN)
  const eok = Math.floor(totalMan / MAN_PER_EOK)
  const man = totalMan % MAN_PER_EOK
  if (eok === 0) return `${sign}${group(man)}만원`
  if (man === 0) return `${sign}${group(eok)}억원`
  return `${sign}${group(eok)}억 ${group(man)}만원`
}

/** 기기 시간대의 날짜를 YYYY-MM-DD로 만든다. */
export function localToday(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** 입력 문자열을 원 단위 금액으로 바꾼다. 빈칸, 음수, 숫자가 아닌 입력은 null. */
export function parseAmount(input: string, unit: 1 | 10000): number | null {
  const text = input.trim().replaceAll(',', '')
  if (!/^\d+(\.\d+)?$/.test(text)) return null

  const won = Number(text) * unit
  return Number.isFinite(won) ? won : null
}
