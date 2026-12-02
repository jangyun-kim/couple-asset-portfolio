/** 로그인, 오프라인, 시트 접근 문제를 알리고 풀 수 있게 하는 화면 조각 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { login } from '../data/google/auth'
import { LoginError } from '../data/repository'
import type { Account } from '../state/account'
import { LoadingButton } from '../ui/LoadingButton'
import { useToast } from '../ui/Toast'

export interface Problem {
  /** access는 시트를 열 권한이 없는 것, offline은 그 밖의 불러오기 실패 */
  kind: 'access' | 'offline'
  message: string
}

export interface ConnectionNoticeProps {
  account: Account | undefined
  needsAuth: boolean
  problem: Problem | null
  online: boolean
  stale: boolean
  /** 보여주는 데이터를 읽은 시각. 보여줄 데이터가 없으면 비운다. */
  fetchedAt?: string
  refresh(): Promise<void>
}

const two = (n: number) => String(n).padStart(2, '0')

function readAt(fetchedAt: string | undefined): string {
  const date = new Date(fetchedAt ?? '')
  return Number.isNaN(date.getTime())
    ? ''
    : `${date.getMonth() + 1}월 ${date.getDate()}일 ${two(date.getHours())}:${two(date.getMinutes())} 기준 `
}

export function ConnectionNotice({ account, needsAuth, problem, online, stale, fetchedAt, refresh }: ConnectionNoticeProps) {
  const toast = useToast()
  const access = problem?.kind === 'access'

  useEffect(() => {
    if (access) account?.picker.prepare()
  }, [access, account])

  if (!account || (online && !problem && !needsAuth && !stale)) return null
  const { tokens, picker } = account

  // 불러오기의 실패 이유는 이 알림에 남으므로 로그인 실패만 따로 알린다.
  const reload = () =>
    refresh().catch((error: unknown) => {
      if (error instanceof LoginError) toast(error.message)
    })

  const failed = (error: unknown) => toast(error instanceof Error ? error.message : '다시 시도해 주세요')

  const pickFile = async () => {
    const current = tokens.peek()
    const signedIn = current ? Promise.resolve(current) : login(tokens)
    try {
      if (await picker.pick(await signedIn)) await reload()
    } catch (error) {
      failed(error)
    }
  }

  const switchAccount = async () => {
    tokens.signOut()
    const signedIn = login(tokens, { selectAccount: true })
    try {
      await signedIn
    } catch (error) {
      return failed(error)
    }
    await reload()
  }

  const readOnly = !online || problem?.kind === 'offline'
  // 링크로 받은 시트를 한 번도 읽지 못했다. 공유받은 파일은 골라야 열리므로 실패가 아니라 다음 단계다.
  const firstPick = access && account.invited && !fetchedAt

  if (online && firstPick) {
    return (
      <div className="card status" role="status">
        <p>
          <b>처음 한 번 파일 선택에서 이 시트를 골라 주세요.</b>
        </p>
        <p className="mu">한 번 고르면 다음부터는 바로 열려요.</p>
        <LoadingButton className="del blue primary" onPress={pickFile}>
          파일 선택
        </LoadingButton>
        <p className="mu">시트가 보이지 않거나 골라도 열리지 않으면 초대받은 Google 계정으로 로그인했는지 확인해 주세요.</p>
        <LoadingButton className="del blue" onPress={switchAccount}>
          다른 계정으로 로그인
        </LoadingButton>
        <LoadingButton className="link" loadingLabel="불러오는 중" onPress={reload}>
          {needsAuth ? 'Google로 계속' : '다시 시도'}
        </LoadingButton>
      </div>
    )
  }

  return (
    <div className="card status" role="status">
      {stale && <p>{readAt(fetchedAt)}저장해 둔 데이터예요.</p>}
      {!online && <p>인터넷에 연결되지 않았어요.</p>}
      {online && problem && <p>{problem.message}</p>}
      {online && !problem && needsAuth && <p>로그인하면 최신 데이터를 불러와요.</p>}
      {readOnly && fetchedAt && <p className="mu">지금은 수정할 수 없어요.</p>}
      {online && access && (
        <>
          <LoadingButton className="del blue" onPress={pickFile}>
            파일 선택
          </LoadingButton>
          <LoadingButton className="del blue" onPress={switchAccount}>
            다른 계정으로 로그인
          </LoadingButton>
        </>
      )}
      {online && (problem || needsAuth) && (
        <LoadingButton className="link" loadingLabel="불러오는 중" onPress={reload}>
          {needsAuth ? 'Google로 계속' : '다시 시도'}
        </LoadingButton>
      )}
    </div>
  )
}

/** 저장 중에 로그인이 만료됐을 때. 아래의 입력 창은 그대로 두고, 로그인하면 이어서 저장한다. */
export function LoginPrompt({ signIn, onDone, onCancel }: { signIn(): Promise<unknown>; onDone(): void; onCancel(): void }) {
  const [error, setError] = useState<string>()

  const resume = async () => {
    const signedIn = signIn()
    try {
      await signedIn
    } catch (failure) {
      return setError(failure instanceof Error ? failure.message : '로그인하지 못했어요.')
    }
    onDone()
  }

  return createPortal(
    <div className="veil relogin">
      <div className="sheet" role="dialog" aria-modal="true" aria-label="다시 로그인">
        <div className="body">
          <p>로그인이 만료됐어요. 입력한 내용은 그대로이며, 로그인하면 이어서 저장해요.</p>
          {error && (
            <p className="up" role="alert">
              {error}
            </p>
          )}
          <LoadingButton className="del blue" onPress={resume}>
            Google로 계속
          </LoadingButton>
          <button type="button" className="del" onClick={onCancel}>
            취소
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
