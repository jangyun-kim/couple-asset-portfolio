import { useState } from 'react'
import { sameEmail } from '../domain/email'
import { JOINT_OWNER_ID } from '../domain/mutations'
import { Tick } from '../screens/parts'
import { nameLater } from '../state/me'
import { EMAIL_UNKNOWN, errorMessage, useStore } from '../state/store'
import { Field } from '../ui/Field'
import { List } from '../ui/List'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/Toast'

const NEW = 'new'

/** 새 시트의 자리표시 이름. 고르면 이름 칸을 비워 둔다. */
const PLACEHOLDERS = ['본인', '배우자']

/** 로그인한 계정의 명의를 고르고 이름을 정한다. 바깥을 눌러서는 닫히지 않는다. */
export function NameSheet({ onClose }: { onClose(): void }) {
  const { data, account, email, myOwner, mutate } = useStore()
  const toast = useToast()
  /** 주인이 없는 명의와 지금의 내 명의 */
  const candidates = data.owners.filter((o) => o.id !== JOINT_OWNER_ID && (!o.email || sameEmail(o.email, email)))
  const [picked, setPicked] = useState(() => myOwner?.id ?? (candidates.length === 0 ? NEW : undefined))
  /** 직접 입력한 이름. 입력하기 전에는 고른 명의의 이름을 보여준다. */
  const [typed, setTyped] = useState<string>()
  // 실패한 추가를 다시 저장해도 명의가 늘어나지 않게 id를 유지한다.
  const [newId] = useState(() => crypto.randomUUID())

  const owner = candidates.find((o) => o.id === picked)
  const chosen = picked === NEW ? newId : owner?.id
  const name = typed ?? (owner && !PLACEHOLDERS.includes(owner.name) ? owner.name : '')

  const later = () => {
    if (account) nameLater.set(account.sheetId)
    onClose()
  }

  const save = async () => {
    // 로그인한 계정을 확인하지 못했으면 연결하지 않고 알린다.
    if (!email) return toast(EMAIL_UNKNOWN)
    if (!chosen) return toast('명의를 골라 주세요.')
    try {
      await mutate({ type: 'claimOwner', ownerId: chosen, name, email })
    } catch (failure) {
      toast(errorMessage(failure, '저장하지 못했습니다'))
      return
    }
    onClose()
    toast('저장했습니다')
  }

  const option = (id: string, title: string, note?: string) => (
    <button type="button" className="r" role="radio" aria-checked={picked === id} key={id} onClick={() => setPicked(id)}>
      <Tick on={picked === id} />
      <span className="g">{title}</span>
      {note && <span className="mu">{note}</span>}
    </button>
  )

  return (
    <Sheet title="이름을 알려 주세요" cancelLabel="나중에" onCancel={later} onSave={save} dirty>
      <div role="radiogroup" aria-label="명의">
        <List>
          {candidates.map((o) => option(o.id, o.name, '이게 나예요'))}
          {option(NEW, '새 명의')}
        </List>
      </div>
      <div className="list">
        <Field label="이름" value={name} onChange={setTyped} />
      </div>
    </Sheet>
  )
}
