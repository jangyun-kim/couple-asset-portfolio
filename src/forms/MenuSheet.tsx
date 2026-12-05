import { useEffect, useState } from 'react'
import { PrivacyLink, ShareLink } from '../screens/parts'
import { useOpenForm } from '../state/forms'
import { errorMessage, useStore } from '../state/store'
import { LoadingButton } from '../ui/LoadingButton'
import { Sheet } from '../ui/Sheet'
import { AppLockSheet } from './AppLockSheet'
import { InviteSheet } from './InviteSheet'

/** 홈의 설정 창 */
export function MenuSheet({ onClose }: { onClose(): void }) {
  const { account, exit, role, isOwner, email, myOwner, mutate } = useStore()
  const openForm = useOpenForm()
  const [view, setView] = useState<'menu' | 'invite' | 'lock' | 'logout'>('menu')
  const [error, setError] = useState<string>()

  useEffect(() => account?.picker.prepare(), [account])

  const openShared = async () => {
    setError(undefined)
    try {
      // 로그인 창이 막히지 않게 탭 안에서 기다림 없이 부른다.
      // 지금 시트를 다시 골랐으면 바뀌는 것이 없으니 창을 닫는다.
      if (await account?.openShared()) onClose()
    } catch (failure) {
      setError(errorMessage(failure, '시트를 열지 못했어요. 다시 눌러 주세요.'))
    }
  }

  const disown = async (ownerId: string) => {
    setError(undefined)
    try {
      await mutate({ type: 'releaseOwner', ownerId })
    } catch (failure) {
      setError(errorMessage(failure, '저장하지 못했습니다'))
    }
  }

  if (view === 'invite' && account) return <InviteSheet account={account} onClose={onClose} />

  if (view === 'lock') return <AppLockSheet onClose={onClose} />

  if (view === 'logout' && account) {
    return (
      <Sheet key="logout" title="로그아웃" onCancel={onClose}>
        <p>이 기기에 저장한 로그인, 데이터, 시트 연결을 지워요. Google 시트는 그대로 남아요.</p>
        <p className="mu hint">
          내가 만든 시트는 같은 계정으로 시작하기를 누르면 다시 열려요. 초대받은 시트는 시작하기나 설정의 초대받은 시트 열기에서
          다시 고르거나 아래 링크로 열 수 있어요.
        </p>
        <ShareLink link={account.link()} />
        <button type="button" className="del" onClick={account.logout}>
          로그아웃하기
        </button>
      </Sheet>
    )
  }

  return (
    <Sheet title="설정" onCancel={onClose}>
      {account && email && (
        <>
          <p className="mu hint">{email}</p>
          {role === 'editor' && (
            <button type="button" className="del blue" onClick={() => openForm({ kind: 'name' })}>
              {myOwner ? '내 이름 바꾸기' : '내 이름 정하기'}
            </button>
          )}
          {role === 'editor' && myOwner && (
            <LoadingButton className="del" loadingLabel="푸는 중" onPress={() => disown(myOwner.id)}>
              내가 아니에요
            </LoadingButton>
          )}
        </>
      )}
      {account && role === 'editor' && isOwner && (
        <button type="button" className="del blue" onClick={() => setView('invite')}>
          가족 초대
        </button>
      )}
      {account && (
        <>
          <LoadingButton className="del blue" loadingLabel="여는 중" onPress={openShared}>
            초대받은 시트 열기
          </LoadingButton>
          {error && (
            <p className="up" role="alert">
              {error}
            </p>
          )}
        </>
      )}
      {account && (
        <button type="button" className="del blue" onClick={() => setView('lock')}>
          앱 잠금
        </button>
      )}
      <PrivacyLink className="del blue" />
      {account && (
        <button type="button" className="del" onClick={() => setView('logout')}>
          로그아웃
        </button>
      )}
      {exit && (
        <button type="button" className="del" onClick={exit}>
          체험 종료
        </button>
      )}
    </Sheet>
  )
}
