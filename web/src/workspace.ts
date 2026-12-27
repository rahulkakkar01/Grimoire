import { request } from './api'

export interface Task {
  id: string
  title: string
  done: boolean
  /** Id of the note it came from. */
  note: string | null
}

export interface Workspace {
  /** Null until the person has been asked. Empty if they skipped it. */
  name: string | null
  scratch: string
  tasks: Task[]
}

const url = '/api/workspace'

export const fetchWorkspace = () => request<Workspace>('GET', url)
export const saveName = (name: string) => request<Workspace>('PATCH', url, { name })
export const saveScratch = (scratch: string, keepalive = false) =>
  request<Workspace>('PATCH', url, { scratch }, { keepalive })
export const addTask = (title: string, note: string | null = null) =>
  request<Workspace>('POST', `${url}/tasks`, { title, note })
export const changeTask = (id: string, change: Partial<Pick<Task, 'title' | 'done'>>) =>
  request<Workspace>('PATCH', `${url}/tasks/${id}`, change)
export const removeTask = (id: string) => request<Workspace>('DELETE', `${url}/tasks/${id}`)
