import { useEffect, useRef, useState } from 'react'
import { appLock } from '../state/appLock'

export const PIN_LENGTH = 6

export type PinPadProps = {
  title: string
  error?: string
  disabled?: boolean
  /** 6자리가 되면 한 번 부른다. */
  onDone(pin: string): void
}

/** 숫자 비밀번호를 받는 숫자판. 누른 숫자는 보이지 않는다. */
export function PinPad({ title, error, disabled = false, onDone }: PinPadProps) {
  const [length, setLength] = useState(0)
  /** 다시 그려지기 전에 이어 누른 숫자도 받는다. */
  const pin = useRef('')

  const set = (next: string) => {
    pin.current = next
    setLength(next.length)
  }

  const press = (digit: string) => {
    const next = pin.current + digit
    if (next.length < PIN_LENGTH) return set(next)
    set('')
    onDone(next)
  }

  const key = (digit: string) => (
    <button type="button" key={digit} disabled={disabled} onClick={() => press(digit)}>
      {digit}
    </button>
  )

  return (
    <div className="pin">
      <p className="pintitle">{title}</p>
      <div className="dots" role="img" aria-label={`${length}자리 입력`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <i key={i} className={i < length ? 'on' : undefined} />
        ))}
      </div>
      <div className="pinerror">
        {error && (
          <p className="up" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="keys" role="group" aria-label="숫자판">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(key)}
        <span />
        {key('0')}
        <button type="button" className="erase" disabled={disabled} onClick={() => set(pin.current.slice(0, -1))}>
          지우기
        </button>
      </div>
    </div>
  )
}

/** 입력한 비밀번호를 확인한다. 연달아 틀리면 남은 시간을 알리고 입력을 막는다. */
export function useLockCheck(onOk: () => void) {
  const [wait, setWait] = useState(() => appLock.waitMs())
  const [checking, setChecking] = useState(false)
  const [failure, setFailure] = useState<string>()
  const waiting = wait > 0

  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => setWait(appLock.waitMs()), 1000)
    return () => clearInterval(timer)
  }, [waiting])

  const submit = async (pin: string) => {
    setChecking(true)
    setFailure(undefined)
    const result = await appLock.check(pin)
    setChecking(false)
    const left = appLock.waitMs()
    setWait(left)
    if (result === 'ok') return onOk()
    // 기다려야 하면 남은 시간이 대신 보이고, 다 기다리면 안내를 남기지 않는다.
    if (result === 'wrong' && left === 0) setFailure('비밀번호가 맞지 않아요.')
    if (result === 'unavailable') setFailure('이 기기에서는 비밀번호를 확인할 수 없어요.')
  }

  return {
    submit,
    disabled: checking || waiting,
    error: waiting ? `${Math.ceil(wait / 1000)}초 뒤에 다시 입력해 주세요.` : failure,
  }
}
