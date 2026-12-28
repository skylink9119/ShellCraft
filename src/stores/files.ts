import { subscribeOnce } from '../utils/subscription'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { listen } from '@tauri-apps/api/event'
import { call, desktop, failure } from '../utils/ipc'
import { uuid, useSessions } from './sessions'
import type { Listing, Task, Job, Progress } from '../types/files'

export type Panel = Listing & {
  open: boolean
  loading: boolean
  error: string
  pendingRefresh?: string[]
  request: number
  follow: boolean
  hidden: boolean
  cwd: Record<string, string>
  tasks: Task[]
  queue: boolean
}
const empty: Panel = {
  open: false,
  loading: false,
  error: '',
  request: 0,
  follow: false,
  hidden: false,
  path: '',
  entries: [],
  skipped: 0,
  cwd: {},
  tasks: [],
  queue: false,
}
export const useFiles = create<{ panels: Record<string, Panel> }>(() => ({ panels: {} }))
export const useStars = create<{ byHost: Record<string, string[]> }>()(
  persist(() => ({ byHost: {} }), { name: 'shellcraft.paths.v1' }),
)
export const panel = (id: string) => useFiles.getState().panels[id] ?? empty
export function patchFile(id: string, delta: Partial<Panel>) {
  if (!useSessions.getState().sessions[id]) return
  useFiles.setState(({ panels }) => ({ panels: { ...panels, [id]: { ...panel(id), ...delta } } }))
}
export async function browse(sessionId: string, path = panel(sessionId).path, manual = true) {
  const request = panel(sessionId).request + 1
  patchFile(sessionId, {
    request,
    error: '',
    loading: true,
    ...(manual ? { follow: false, queue: false } : {}),
  })
  try {
    const result = await call('sftp_list', { sessionId, path })
    if (panel(sessionId).request === request) patchFile(sessionId, { ...result, loading: false })
  } catch (e) {
    if (panel(sessionId).request === request) patchFile(sessionId, { error: failure(e), loading: false })
  } finally {
    const current = panel(sessionId)
    if (current.request === request && current.pendingRefresh?.length) {
      patchFile(sessionId, { pendingRefresh: [] })
      if (current.pendingRefresh.includes(current.path)) void browse(sessionId, current.path, false)
    }
  }
}
// A completed mutation must not send the user back to a directory they left.
export function refreshDirectory(id: string, path: string) {
  const current = panel(id)
  if (current.loading) {
    patchFile(id, { pendingRefresh: [...new Set([...(current.pendingRefresh ?? []), path])] })
  } else if (current.path === path && useSessions.getState().sessions[id]) {
    void browse(id, path, false)
  }
}
export function toggleFiles(id: string) {
  const p = panel(id)
  patchFile(id, { open: !p.open })
  if (!p.open) {
    const focus = useSessions.getState().sessions[id]?.focus
    void browse(id, (p.follow && focus && p.cwd[focus]) || p.path, false)
  }
}
export function cwd(id: string, leaf: string, path: string) {
  const p = panel(id)
  if (!useSessions.getState().sessions[id]?.states[leaf] || p.cwd[leaf] === path) return
  patchFile(id, { cwd: { ...p.cwd, [leaf]: path } })
  if (p.open && p.follow && useSessions.getState().sessions[id]?.focus === leaf)
    void browse(id, path, false)
}
useSessions.subscribe(({ sessions }, prev) => {
  if (sessions === prev.sessions) return
  for (const [id, p] of Object.entries(useFiles.getState().panels)) {
    const session = sessions[id]
    if (!session) {
      const panels = { ...useFiles.getState().panels }
      delete panels[id]
      useFiles.setState({ panels })
      continue
    }
    if (Object.keys(p.cwd).some((leaf) => !session.states[leaf]))
      patchFile(id, {
        cwd: Object.fromEntries(Object.entries(p.cwd).filter(([leaf]) => session.states[leaf])),
      })
    if (session.focus !== prev.sessions[id]?.focus && p.follow && p.open && p.cwd[session.focus]) {
      void browse(id, p.cwd[session.focus], false)
    }
  }
})
function update(id: string, key: string, fields: Partial<Task>) {
  patchFile(id, { tasks: panel(id).tasks.map((t) => (t.transferId === key ? { ...t, ...fields } : t)) })
}
const filesReady = subscribeOnce(() =>
  listen<Progress>('sftp:progress', ({ payload: p }) => {
    const t = panel(p.sessionId).tasks.find((t) => t.transferId === p.transferId)
    if (t && (t.state === 'queued' || t.state === 'running'))
      update(p.sessionId, p.transferId, { ...p, state: 'running' })
  }),
)
export const activeTask = (t: Task) => ['running', 'queued', 'cancelling'].includes(t.state)
export async function enqueue(job: Omit<Job, 'transferId'>) {
  const { sessionId: id, upload, remote, local } = job
  const transferId = uuid()
  const task: Task = {
    sessionId: id,
    upload,
    remote,
    local,
    transferId,
    total: 0,
    bytes: 0,
    bytesPerSec: 0,
    state: 'queued',
    error: '',
  }
  patchFile(id, { tasks: [task, ...panel(id).tasks], queue: true })
  try {
    if (desktop) await filesReady()
    const live = panel(id).tasks.find((t) => t.transferId === transferId)
    if (!live) return
    if (live.state === 'cancelling') {
      update(id, transferId, { state: 'cancelled' })
      return
    }
    await call('transfer_start', { job: { sessionId: id, upload, remote, local, transferId } })
    update(id, transferId, { state: 'done' })
    if (upload) refreshDirectory(id, remote)
  } catch (e) {
    update(
      id,
      transferId,
      e === 'CANCELLED' ? { state: 'cancelled' } : { state: 'failed', error: failure(e) },
    )
  }
}
export async function cancel(t: Task) {
  const live = () => panel(t.sessionId).tasks.find((row) => row.transferId === t.transferId)
  const before = live()
  if (!before || !activeTask(before) || before.state === 'cancelling') return
  update(t.sessionId, t.transferId, { state: 'cancelling' })
  try {
    await call('transfer_cancel', { sessionId: t.sessionId, transferId: t.transferId })
  } catch (e) {
    if (live()?.state === 'cancelling') {
      update(t.sessionId, t.transferId, { state: before.state })
      patchFile(t.sessionId, { error: failure(e) })
    }
  }
}
