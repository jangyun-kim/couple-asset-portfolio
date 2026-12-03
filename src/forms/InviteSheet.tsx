import { useState } from 'react'
import { login } from '../data/google/auth'
import { INVALID_EMAIL, isEmail } from '../data/google/setup'
import { AuthRequiredError } from '../data/repository'
import { ShareLink } from '../screens/parts'
import type { Account } from '../state/account'
import { errorMessage } from '../state/store'
import { Field } from '../ui/Field'
import { LoadingButton } from '../ui/LoadingButton'
import { Sheet } from '../ui/Sheet'

/** 가족의 Google 계정에 보기 권한을 주고 초대 링크를 보낸다. */
export function InviteSheet({ account, onClose }: { account: Account; onClose(): void }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string>()
  const [link, setLink] = useState<string>()

  const send = async () => {
    if (!isEmail(email)) return setError(INVALID_EMAIL)
    // 로그인 창은 탭 안에서 기다림 없이 연다.
    const signedIn = account.tokens.peek() ? Promise.resolve() : login(account.tokens)
    setError(undefined)
    try {
      await signedIn
      setLink(await account.invite(email))
    } catch (failure) {
      setError(
        failure instanceof AuthRequiredError ? '로그인이 만료됐어요. 다시 눌러 주세요.' : errorMessage(failure, '초대하지 못했습니다'),
      )
    }
  }

  return (
    <Sheet title="가족 초대" onCancel={onClose}>
      <p className="mu hint">입력한 Google 계정은 이 시트를 보기만 할 수 있어요.</p>
      <div className="list">
        <Field
          label="Google 계정 이메일"
          type="email"
          value={email}
          error={error}
          onChange={(value) => {
            setEmail(value)
            setError(undefined)
            setLink(undefined)
          }}
        />
      </div>
      <LoadingButton className="del blue" loadingLabel="권한 주는 중" onPress={send}>
        보기 권한 주기
      </LoadingButton>
      {link && (
        <>
          <p>보기 권한을 줬어요. 아래 링크를 보내 주세요.</p>
          <ShareLink link={link} />
          <p className="mu hint">
            받은 사람은 아이폰 Safari에서 링크를 열고 초대한 Google 계정으로 로그인해요. 이어서 나오는 홈 화면에 추가 안내를 따라
            하고 계속을 누른 뒤, 처음 한 번 파일 선택에서 이 시트를 고르면 돼요.
          </p>
        </>
      )}
    </Sheet>
  )
}
