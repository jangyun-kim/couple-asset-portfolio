import { useState } from 'react'
import { PrivacyLink, ShareLink } from '../screens/parts'
import { useStore } from '../state/store'
import { Sheet } from '../ui/Sheet'
import { InviteSheet } from './InviteSheet'

/** 홈의 설정 창 */
export function MenuSheet({ onClose }: { onClose(): void }) {
  const { account, exit, role } = useStore()
  const [view, setView] = useState<'menu' | 'invite' | 'logout'>('menu')

  if (view === 'invite' && account) return <InviteSheet account={account} onClose={onClose} />

  if (view === 'logout' && account) {
    return (
      <Sheet key="logout" title="로그아웃" onCancel={onClose}>
        <p>이 기기에 저장한 로그인, 데이터, 시트 연결을 지워요. Google 시트는 그대로 남아요.</p>
        <p className="mu hint">같은 시트를 다시 열려면 아래 링크가 필요해요. 지우기 전에 보관해 두세요.</p>
        <ShareLink link={account.link()} />
        <button type="button" className="del" onClick={account.logout}>
          로그아웃하기
        </button>
      </Sheet>
    )
  }

  return (
    <Sheet title="설정" onCancel={onClose}>
      {account && role === 'editor' && (
        <button type="button" className="del blue" onClick={() => setView('invite')}>
          가족 초대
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
