import { useState } from 'react'
import { titleOf, type NoteMeta } from './library'
import { Icon, IconButton } from './ui'
import type { Task } from './workspace'

export interface TaskActions {
  notes: NoteMeta[]
  onOpenNote: (id: string) => void
  onAdd: (title: string) => Promise<void>
  onToggle: (task: Task) => void
  onRemove: (task: Task) => void
}

export function TaskList({ tasks, actions }: { tasks: Task[]; actions: TaskActions }) {
  const [title, setTitle] = useState('')
  const add = async () => {
    const next = title.trim()
    if (!next) return
    setTitle('')
    await actions.onAdd(next).catch(() => setTitle(next)) // give the text back if it wasn't saved
  }
  return (
    <ul className="tasks">
      {tasks.map((task) => {
        const note = actions.notes.find((n) => n.id === task.note)
        return (
          <li key={task.id} className={task.done ? 'task task-done' : 'task'}>
            <button
              type="button"
              className="task-check"
              role="checkbox"
              aria-checked={task.done}
              aria-label={task.title}
              onClick={() => actions.onToggle(task)}
            >
              {task.done && <Icon name="check" />}
            </button>
            <div>
              <p>{task.title}</p>
              {note && (
                <small>
                  from:{' '}
                  <button type="button" onClick={() => actions.onOpenNote(note.id)}>
                    {titleOf(note)}
                  </button>
                </small>
              )}
            </div>
            <IconButton icon="close" label={`Remove ${task.title}`} onClick={() => actions.onRemove(task)} />
          </li>
        )
      })}
      <li className="task task-new">
        <span className="task-check" aria-hidden="true" />
        <input
          aria-label="Add task"
          placeholder="Add task"
          maxLength={300}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void add()}
          onBlur={add}
        />
      </li>
    </ul>
  )
}
