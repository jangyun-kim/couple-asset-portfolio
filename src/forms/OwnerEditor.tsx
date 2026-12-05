import { useRef, useState } from 'react'
import { LoginError } from '../data/repository'
import { errorMessage, useStore } from '../state/store'
import { Field } from '../ui/Field'
import { List } from '../ui/List'
import { LoadingButton } from '../ui/LoadingButton'
import { Sheet } from '../ui/Sheet'
import { SwipeRow } from '../ui/SwipeRow'
import { useToast } from '../ui/Toast'

/** 바로 반영되는 창. 이름은 입력칸을 벗어나거나 창을 닫을 때 저장한다. */
export function OwnerEditor({ onClose }: { onClose(): void }) {
  const { data, mutate, remove, isOwner } = useStore()
  const toast = useToast()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const typed = useRef<Record<string, string>>({})
  const sending = useRef(new Map<string, string>())
  // 실패한 추가를 다시 눌러도 명의가 늘어나지 않게 id를 성공할 때까지 유지한다.
  const nextId = useRef<string>(undefined)

  const edit = (id: string, value: string) => {
    typed.current[id] = value
    setDrafts({ ...typed.current })
  }

  const discard = (id: string) => {
    delete typed.current[id]
    setDrafts({ ...typed.current })
  }

  const commit = async (id: string) => {
    const value = typed.current[id]
    const owner = data.owners.find((o) => o.id === id)
    if (value === undefined || !owner || sending.current.get(id) === value) return
    if (value.trim() === (sending.current.get(id) ?? owner.name).trim()) return discard(id)
    sending.current.set(id, value)
    try {
      await mutate({ type: 'saveOwner', owner: { id, name: value }, existing: true })
      toast('이름을 바꿨습니다')
    } catch (error) {
      toast(errorMessage(error, '저장하지 못했습니다'))
      // 로그인하지 못했으면 입력한 이름을 두고, 다시 벗어날 때 저장한다.
      if (error instanceof LoginError) return void sending.current.delete(id)
    }
    sending.current.delete(id)
    // 저장하는 동안 더 입력했으면 남겨 둔다.
    if (typed.current[id] === value) discard(id)
  }

  const add = async () => {
    let n = 1
    while (data.owners.some((o) => o.name === `새 명의 ${n}`)) n++
    nextId.current ??= crypto.randomUUID()
    try {
      await mutate({ type: 'saveOwner', owner: { id: nextId.current, name: `새 명의 ${n}` } })
      nextId.current = undefined
    } catch (error) {
      toast(errorMessage(error, '추가하지 못했습니다'))
    }
  }

  const release = async (ownerId: string) => {
    try {
      await mutate({ type: 'releaseOwner', ownerId })
      toast('연결을 풀었습니다')
    } catch (error) {
      toast(errorMessage(error, '저장하지 못했습니다'))
    }
  }

  const close = () => {
    Object.keys(typed.current).forEach(commit)
    onClose()
  }

  return (
    <Sheet title="명의 편집" onCancel={close}>
      <List>
        {data.owners.map((o, i) => (
          <SwipeRow
            key={o.id}
            onDelete={() => {
              discard(o.id)
              void remove('owner', o.id)
            }}
          >
            <div
              className="r namerow"
              onBlur={() => void commit(o.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) (e.target as HTMLElement).blur()
              }}
            >
              <div className="g">
                <Field label={`이름 ${i + 1}`} value={drafts[o.id] ?? o.name} onChange={(v) => edit(o.id, v)} />
                {isOwner && o.email && (
                  <div className="linked">
                    <span className="mu">{o.email}</span>
                    <LoadingButton className="link" loadingLabel="푸는 중" onPress={() => release(o.id)}>
                      연결 풀기
                    </LoadingButton>
                  </div>
                )}
              </div>
            </div>
          </SwipeRow>
        ))}
      </List>
      <LoadingButton className="del blue" loadingLabel="추가 중" onPress={add}>
        + 명의 추가
      </LoadingButton>
      <p className="mu hint">왼쪽으로 밀면 삭제할 수 있습니다</p>
    </Sheet>
  )
}
