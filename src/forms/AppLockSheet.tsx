import { useState } from 'react'
import { PinPad, useLockCheck } from '../screens/PinPad'
import { appLock } from '../state/appLock'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/Toast'

type Step =
  | { name: 'menu' }
  | { name: 'current'; then: 'change' | 'off' }
  | { name: 'new'; mismatch?: boolean }
  | { name: 'again'; first: string }

const NOT_SAME = '두 번 입력한 숫자가 달라요. 처음부터 다시 입력해 주세요.'

/** 이 기기의 앱 잠금을 켜고 끄고 바꾼다. */
export function AppLockSheet({ onClose }: { onClose(): void }) {
  const toast = useToast()
  const [wasOn] = useState(() => appLock.state() !== 'off')
  const [step, setStep] = useState<Step>(() => (wasOn ? { name: 'menu' } : { name: 'new' }))
  const [saving, setSaving] = useState(false)

  const confirmed = (then: 'change' | 'off') => {
    if (then === 'change') return setStep({ name: 'new' })
    appLock.clear()
    toast('앱 잠금을 껐어요')
    onClose()
  }

  const save = async (first: string, second: string) => {
    if (first !== second) return setStep({ name: 'new', mismatch: true })
    setSaving(true)
    const saved = await appLock.set(second)
    toast(saved ? (wasOn ? '비밀번호를 바꿨어요' : '앱 잠금을 켰어요') : '이 기기에는 저장할 수 없어 잠금을 켜지 못했어요.')
    onClose()
  }

  return (
    <Sheet title="앱 잠금" onCancel={onClose}>
      {!wasOn && (
        <p className="mu hint">
          이 기기에서 앱을 열 때 6자리 숫자를 입력해요. Safari에서 새로 로그인하거나 Google 드라이브에서 시트를 여는 것은 막지
          못해요.
        </p>
      )}
      {step.name === 'menu' && (
        <>
          <button type="button" className="del blue" onClick={() => setStep({ name: 'current', then: 'change' })}>
            비밀번호 바꾸기
          </button>
          <button type="button" className="del" onClick={() => setStep({ name: 'current', then: 'off' })}>
            잠금 끄기
          </button>
        </>
      )}
      {step.name === 'current' && <Current onOk={() => confirmed(step.then)} />}
      {step.name === 'new' && (
        <PinPad
          key="new"
          title="새 비밀번호"
          error={step.mismatch ? NOT_SAME : undefined}
          onDone={(first) => setStep({ name: 'again', first })}
        />
      )}
      {step.name === 'again' && (
        <PinPad key="again" title="한 번 더 입력하세요" disabled={saving} onDone={(second) => save(step.first, second)} />
      )}
    </Sheet>
  )
}

function Current({ onOk }: { onOk(): void }) {
  const check = useLockCheck(onOk)
  return <PinPad title="지금 비밀번호" error={check.error} disabled={check.disabled} onDone={check.submit} />
}
