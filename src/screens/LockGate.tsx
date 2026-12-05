import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { appLock } from '../state/appLock'
import { veil } from '../ui/veil'
import { PinPad, useLockCheck } from './PinPad'

/** 뒤에 갔다가 이보다 오래 지나 돌아오면 잠근다. 로그인 창이나 공유를 다녀오는 동안은 잠기지 않는다. */
export const LOCK_AFTER_MS = 60_000

/** 앱 잠금을 켠 기기에서, 새로 열 때와 오래 자리를 비운 뒤에 비밀번호를 받는다. */
export function LockGate({ onReset, children }: { onReset(): void; children: ReactNode }) {
  const [locked, setLocked] = useState(() => appLock.state() !== 'off')
  const isLocked = useRef(locked)

  useLayoutEffect(() => {
    isLocked.current = locked
    // 확인이 끝나기 전에 앱이 뒤로 갔으면 풀려도 돌아올 때까지 가려 둔다.
    veil(locked || (document.visibilityState === 'hidden' && appLock.state() !== 'off'))
    if (locked) (document.activeElement as HTMLElement | null)?.blur()
    return () => veil(false)
  }, [locked])

  useEffect(() => {
    let hiddenAt: number | null = null
    const change = () => {
      if (document.visibilityState === 'hidden') {
        if (appLock.state() === 'off') return
        // 앱 전환 화면에 남지 않게 다시 그리기를 기다리지 않고 가린다.
        veil(true)
        hiddenAt ??= Date.now()
        return
      }
      if (hiddenAt === null) return
      const away = Date.now() - hiddenAt
      hiddenAt = null
      if (appLock.state() !== 'off' && (away > LOCK_AFTER_MS || away < 0)) setLocked(true)
      else if (!isLocked.current) veil(false)
    }
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])

  return (
    <>
      {children}
      {locked &&
        createPortal(
          <LockScreen
            onUnlock={() => setLocked(false)}
            onReset={() => {
              appLock.clear()
              onReset()
              setLocked(false)
            }}
          />,
          document.body,
        )}
    </>
  )
}

function LockScreen({ onUnlock, onReset }: { onUnlock(): void; onReset(): void }) {
  const [forgot, setForgot] = useState(false)
  const [broken] = useState(() => appLock.state() === 'broken')
  const check = useLockCheck(onUnlock)

  return (
    <div className="lockscreen" role="dialog" aria-modal="true" aria-label="잠금 화면">
      {forgot ? (
        <>
          <p>
            이 기기의 잠금, 로그인, 저장해 둔 화면, 시트 연결을 지워요. Google 시트는 그대로 남아요. 초대받은 시트는
            &quot;초대받은 시트 열기&quot;로 다시 열어요.
          </p>
          <button type="button" className="del" onClick={onReset}>
            지우고 처음부터
          </button>
          <button type="button" className="del blue" onClick={() => setForgot(false)}>
            돌아가기
          </button>
        </>
      ) : (
        <>
          {broken ? (
            <p>잠금 기록을 읽지 못했어요.</p>
          ) : (
            <PinPad title="비밀번호를 입력하세요" error={check.error} disabled={check.disabled} onDone={check.submit} />
          )}
          <button type="button" className="link" onClick={() => setForgot(true)}>
            비밀번호를 잊었어요
          </button>
        </>
      )}
    </div>
  )
}
