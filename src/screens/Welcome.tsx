import { useEffect, useState } from 'react'
import { login, type TokenProvider } from '../data/google/auth'
import type { FoundSheet } from '../data/google/setup'
import { errorMessage } from '../state/store'
import { List, Row } from '../ui/List'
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

/** 로그인이 필요하면 받은 뒤 작업한다. 실패의 이유는 error에 남는다. 탭에서 부른다. */
function useSignedIn(tokens: TokenProvider) {
  const [error, setError] = useState<string>()
  const run = async (task: () => Promise<void>) => {
    // 로그인 창은 탭 안에서 기다림 없이 연다.
    const signedIn = tokens.peek() ? Promise.resolve() : login(tokens)
    setError(undefined)
    try {
      await signedIn
      await task()
    } catch (failure) {
      setError(errorMessage(failure, '시작하지 못했습니다. 다시 시도해 주세요.'))
    }
  }
  const alert = error && (
    <p className="up" role="alert">
      {error}
    </p>
  )
  return { run, alert }
}

/** 첫 화면. 로그인 없이 볼 수 있는 앱의 공개 홈 화면이기도 하다. */
export function Welcome({ configured, tokens, invited, onSignedIn, onDemo, onDisconnect }: WelcomeProps) {
  const { run, alert } = useSignedIn(tokens)

  return (
    <main className="screen soft welcome">
      <h1>우리 자산</h1>
      <p className="mu">
        주식, 예·적금, 전세자금, 현금, 대출을 한곳에 정리해 비중과 순자산의 흐름을 보는 자산관리 웹 앱이에요. 데이터는 내
        Google 시트에 저장되고, 원하면 가족을 초대해 함께 보고 고칠 수 있어요.
      </p>
      {invited && (
        <p>
          연결할 시트가 있어요. 그 시트를 만든 계정이나 초대받은 Google 계정으로 로그인해 주세요. 메신저 안에서 열었다면
          Safari에서 다시 열어 주세요. 초대받았다면 로그인한 뒤 처음 한 번 파일 선택에서 시트를 고르면 돼요.
        </p>
      )}
      <LoadingButton className="del blue" disabled={!configured} onPress={() => run(onSignedIn)}>
        {invited ? 'Google로 계속' : '시작하기'}
      </LoadingButton>
      {!configured && <p className="mu">이 배포에는 Google 연결 설정이 없어 지금은 체험하기만 할 수 있어요.</p>}
      {alert}
      {!invited && configured && <p className="mu">전에 만든 시트가 있으면 새로 만들지 않고 이어서 열어요.</p>}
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

const modified = (iso: string) => {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '마지막 수정 시각 없음'
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return `마지막 수정 ${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`
}

export type StartChoiceProps = {
  tokens: TokenProvider
  /** 파일 선택기를 미리 불러온다. */
  prepare(): void
  /** 공유받은 시트를 골라 연다. */
  onOpenShared(): Promise<void>
  onCreate(): Promise<void>
  onCancel(): void
}

/** 내 시트가 없을 때. 초대받은 사람이 모르고 빈 시트를 만들지 않게 먼저 묻는다. */
export function StartChoice({ tokens, prepare, onOpenShared, onCreate, onCancel }: StartChoiceProps) {
  const { run, alert } = useSignedIn(tokens)
  useEffect(() => prepare(), [])
  return (
    <main className="screen soft welcome">
      <h1>처음이신가요?</h1>
      <p>가족에게 초대받았다면 그 시트를 열어 주세요. 파일 선택에서 초대한 사람의 &quot;우리 자산&quot; 시트를 고르면 돼요.</p>
      <LoadingButton className="del blue primary" loadingLabel="여는 중" onPress={() => run(onOpenShared)}>
        초대받은 시트 열기
      </LoadingButton>
      <LoadingButton className="del blue" loadingLabel="만드는 중" onPress={() => run(onCreate)}>
        새로 만들기
      </LoadingButton>
      {alert}
      <button type="button" className="del" onClick={onCancel}>
        취소
      </button>
    </main>
  )
}

export type ChooseSheetProps = {
  sheets: FoundSheet[]
  tokens: TokenProvider
  onOpen(sheetId: string): void
  onCreate(): Promise<void>
  onCancel(): void
}

/** 전에 만든 시트가 여럿일 때 고른다. */
export function ChooseSheet({ sheets, tokens, onOpen, onCreate, onCancel }: ChooseSheetProps) {
  const { run, alert } = useSignedIn(tokens)
  return (
    <main className="screen soft">
      <h1>시트 고르기</h1>
      <p className="mu hint">전에 만든 시트가 여러 개 있어요. 보통은 가장 최근에 수정한 것이에요.</p>
      <List>
        {sheets.map((sheet) => (
          <Row key={sheet.id} title={sheet.name} sub={modified(sheet.modifiedAt)} onClick={() => onOpen(sheet.id)} />
        ))}
      </List>
      {alert}
      <button type="button" className="del blue" onClick={onCancel}>
        취소
      </button>
      <p className="mu hint">여기에 없는 새 시트가 필요할 때만 만들어 주세요.</p>
      <LoadingButton className="link" loadingLabel="만드는 중" onPress={() => run(onCreate)}>
        새로 만들기
      </LoadingButton>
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
