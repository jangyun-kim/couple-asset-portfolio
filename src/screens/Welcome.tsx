import { useState } from 'react'
import { login, type TokenProvider } from '../data/google/auth'
import { errorMessage } from '../state/store'
import { LoadingButton } from '../ui/LoadingButton'
import { PrivacyLink } from './parts'

export type WelcomeProps = {
  /** Google 클라이언트 ID가 설정돼 있는가 */
  configured: boolean
  tokens: TokenProvider
  /** 초대 링크나 이 기기에 연결할 시트가 있다. */
  invited: boolean
  /** 로그인한 뒤 시트를 만들거나 연다. */
  onSignedIn(): Promise<void>
  onDemo(): void
  /** 연결할 시트를 버린다. */
  onDisconnect(): void
}

/** 첫 화면. 로그인 없이 볼 수 있는 앱의 공개 홈 화면이기도 하다. */
export function Welcome({ configured, tokens, invited, onSignedIn, onDemo, onDisconnect }: WelcomeProps) {
  const [error, setError] = useState<string>()

  const start = async () => {
    // 로그인 창은 탭 안에서 기다림 없이 연다.
    const signedIn = tokens.peek() ? Promise.resolve() : login(tokens)
    setError(undefined)
    try {
      await signedIn
      await onSignedIn()
    } catch (failure) {
      setError(errorMessage(failure, '시작하지 못했습니다. 다시 시도해 주세요.'))
    }
  }

  return (
    <main className="screen soft welcome">
      <h1>우리 자산</h1>
      <p className="mu">
        주식, 예·적금, 전세자금, 현금, 대출을 한곳에 정리해 비중과 순자산의 흐름을 보는 자산관리 웹 앱이에요. 데이터는 내
        Google 시트에 저장되고, 원하면 가족에게 보기 권한을 줄 수 있어요.
      </p>
      {invited && (
        <p>
          연결할 시트가 있어요. 그 시트를 만든 계정이나 초대받은 Google 계정으로 로그인해 주세요. 메신저 안에서 열었다면
          Safari에서 다시 열어 주세요.
        </p>
      )}
      <LoadingButton className="del blue" disabled={!configured} onPress={start}>
        {invited ? 'Google로 계속' : '시작하기'}
      </LoadingButton>
      {!configured && <p className="mu">이 배포에는 Google 연결 설정이 없어 지금은 체험하기만 할 수 있어요.</p>}
      {error && (
        <p className="up" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="del blue" onClick={onDemo}>
        체험하기
      </button>
      <p className="mu">체험하기의 값은 모두 가짜 예시이며, 바꾼 내용은 새로고침하면 사라집니다.</p>
      {invited && (
        <button type="button" className="del" onClick={onDisconnect}>
          연결 해제
        </button>
      )}
      <p>
        <PrivacyLink />
      </p>
    </main>
  )
}

/** 초대 링크의 시트가 이 기기에 연결한 시트와 다를 때 */
export function SwitchSheet({ onSwitch, onKeep }: { onSwitch(): void; onKeep(): void }) {
  return (
    <main className="screen soft welcome">
      <h1>시트 바꾸기</h1>
      <p>이 링크는 지금 연결한 것과 다른 시트를 가리켜요. 새 시트로 바꿀까요?</p>
      <p className="mu">누가 보낸 링크인지 알 때만 바꿔 주세요. 지금 시트의 내용은 지워지지 않아요.</p>
      <button type="button" className="del blue" onClick={onSwitch}>
        새 시트로 바꾸기
      </button>
      <button type="button" className="del blue" onClick={onKeep}>
        지금 시트 유지
      </button>
    </main>
  )
}
