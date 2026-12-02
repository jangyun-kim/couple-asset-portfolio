import { events } from '../domain/events'
import { useStore } from '../state/store'
import { List } from '../ui/List'
import { EventRow, OwnerBar } from './parts'

export function Plan() {
  const { data, scope, today } = useStore()
  const list = events(data, scope, today)

  return (
    <>
      <div className="nav" />
      <h1>일정</h1>
      <OwnerBar />
      <List>
        {list.map((event) => (
          <EventRow key={event.id} event={event} />
        ))}
        {list.length === 0 && <div className="r mu">예정된 일정이 없습니다</div>}
      </List>
    </>
  )
}
