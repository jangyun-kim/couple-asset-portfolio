/** 이 기기의 앱 잠금. 비밀번호는 저장하지 않고 salt와 해시만 둔다. 화면을 가리는 잠금이며 데이터를 암호화하지 않는다. */

const KEY = 'fund.lock'
const ITERATIONS = 200_000
/** 이만큼 연달아 틀리면 기다리게 한다. */
const FREE = 5
const FIRST_WAIT_MS = 30_000
const MAX_WAIT_MS = 300_000

interface Record {
  salt: string
  hash: string
  /** 연달아 틀린 횟수 */
  fails: number
  /** 이 시각까지는 확인하지 않는다. */
  until: number
}

export type LockState = 'off' | 'on' | 'broken'
export type CheckResult = 'ok' | 'wrong' | 'wait' | 'unavailable'

const HEX = /^(?:[0-9a-f]{2})+$/

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16))

/** 저장한 글. 없거나 저장소를 쓸 수 없으면 null. */
function stored(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

function parse(raw: string | null): Record | null {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<Record> | null
    if (!v || typeof v.salt !== 'string' || !HEX.test(v.salt) || typeof v.hash !== 'string' || !HEX.test(v.hash)) return null
    if (!Number.isInteger(v.fails) || !Number.isFinite(v.until)) return null
    return v as Record
  } catch {
    return null
  }
}

function keep(record: Record): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

async function derive(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const params = { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: ITERATIONS }
  return toHex(new Uint8Array(await crypto.subtle.deriveBits(params, key, 256)))
}

/** 이만큼 연달아 틀렸을 때 기다려야 하는 시간 */
const owed = (fails: number) => (fails < FREE ? 0 : Math.min(FIRST_WAIT_MS * 2 ** (fails - FREE), MAX_WAIT_MS))

/** 남은 대기. 기기 시계가 뒤로 가서 남은 시간이 늘었으면 지금부터 원래의 대기만 다시 센다. */
function remaining(record: Record): number {
  const left = record.until - Date.now()
  const most = owed(record.fails)
  if (left <= most) return Math.max(left, 0)
  keep({ ...record, until: Date.now() + most })
  return most
}

async function verify(pin: string): Promise<CheckResult> {
  const record = parse(stored())
  if (!record) return 'unavailable'
  if (remaining(record) > 0) return 'wait'
  let hash: string
  try {
    hash = await derive(pin, record.salt)
  } catch {
    return 'unavailable'
  }
  if (hash === record.hash) {
    keep({ ...record, fails: 0, until: 0 })
    return 'ok'
  }
  const fails = record.fails + 1
  const wait = owed(fails)
  keep({ ...record, fails, until: wait ? Date.now() + wait : 0 })
  return 'wrong'
}

/** 겹친 확인이 같은 실패 횟수를 읽지 않게 차례로 처리한다. */
let queue: Promise<unknown> = Promise.resolve()

export const appLock = {
  state(): LockState {
    const raw = stored()
    if (raw === null) return 'off'
    return parse(raw) ? 'on' : 'broken'
  },
  /** 6자리 숫자로 켠다. 해시하거나 저장하지 못하면 false. */
  async set(pin: string): Promise<boolean> {
    if (!/^\d{6}$/.test(pin)) return false
    try {
      const salt = toHex(crypto.getRandomValues(new Uint8Array(16)))
      return keep({ salt, hash: await derive(pin, salt), fails: 0, until: 0 })
    } catch {
      return false
    }
  },
  check(pin: string): Promise<CheckResult> {
    const result = queue.then(() => verify(pin))
    queue = result.catch(() => {})
    return result
  },
  waitMs(): number {
    const record = parse(stored())
    return record ? remaining(record) : 0
  },
  clear(): void {
    try {
      localStorage.removeItem(KEY)
    } catch {
      // 저장소를 쓸 수 없으면 지울 것도 없다.
    }
  },
}
