import { useEffect, useRef, useState } from 'react'
import { checkKey, dLabel, events, type PlanEvent } from '../domain/events'
import { useOpenForm } from '../state/forms'
import { errorMessage, useStore } from '../state/store'
import { List } from '../ui/List'
import { useToast } from '../ui/Toast'
import { dotDate } from './meta'
import { BackNav, ItemList, Tick } from './parts'

export function EventDetail({ id }: { id: string }) {
  const { data, today, role, back } = useStore()
  const openForm = useOpenForm()
  // 명의 선택과 관계없이 찾는다.
  const event = events(data, 'all', today).find((e) => e.id === id)
  const missing = !event

  // 일정이 삭제되거나, 만든 항목의 만기가 바뀌면 목록으로 돌아간다.
  useEffect(() => {
    if (missing) back()
  }, [missing, back])

  if (!event) return null
  const custom = event.kind === 'custom'
  const memo = custom ? data.schedules.find((s) => s.id === id)?.memo : ''
  const owner = data.owners.find((o) => o.id === event.ownerId)?.name

  return (
    <>
      <BackNav />
      <h1 className="long">{event.title}</h1>
      <div className="card dday">
        <div className="big">{dLabel(event.daysLeft)}</div>
        <div className="mu">{[dotDate(event.date), owner].filter(Boolean).join(' · ')}</div>
      </div>
      {memo && <div className="card">{memo}</div>}
      {event.refIds.length > 0 && (
        <>
          <h2 className="hd">관련 항목</h2>
          <ItemList ids={event.refIds} />
        </>
      )}
      {event.todo.length > 0 && <Todos event={event} />}
      {custom && role === 'editor' && (
        <button type="button" className="del blue" onClick={() => openForm({ kind: 'schedule', id })}>
          일정 수정
        </button>
      )}
    </>
  )
}

/** 확인할 것. 누르면 바로 표시하고 저장하며, 실패하면 저장된 상태로 돌아간다. */
function Todos({ event }: { event: PlanEvent }) {
  const { data, role, mutate } = useStore()
  const toast = useToast()
  const [wanted, setWanted] = useState<Record<string, boolean>>({})
  const taps = useRef<Record<string, number>>({})

  const set = async (key: string, value: boolean) => {
    const tap = (taps.current[key] ?? 0) + 1
    taps.current[key] = tap
    setWanted((w) => ({ ...w, [key]: value }))
    try {
      await mutate({ type: 'check', key, value })
    } catch (error) {
      toast(errorMessage(error, '저장하지 못했습니다'))
    }
    // 그 사이에 다시 눌렀으면 마지막 저장이 끝날 때 맞춘다.
    if (taps.current[key] === tap) setWanted(({ [key]: _, ...rest }) => rest)
  }

  return (
    <>
      <h2 className="hd">확인할 것</h2>
      <List>
        {event.todo.map((text, i) => {
          const key = checkKey(event, i)
          const on = wanted[key] ?? data.checks[key] ?? false
          const content = (
            <>
              <Tick on={on} />
              <span className="g">{text}</span>
            </>
          )
          return role === 'editor' ? (
            <button type="button" className="r" role="checkbox" aria-checked={on} key={key} onClick={() => void set(key, !on)}>
              {content}
            </button>
          ) : (
            <div className="r" role="checkbox" aria-checked={on} aria-readonly="true" aria-label={text} key={key}>
              {content}
            </div>
          )
        })}
      </List>
    </>
  )
}
