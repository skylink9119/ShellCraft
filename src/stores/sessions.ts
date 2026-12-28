import { bindMonitor } from './monitor'
import { subscribeOnce } from '../utils/subscription'
import { listen } from '@tauri-apps/api/event'
import { create } from 'zustand'
import type { Book, Edit, Modal, Profile, Session, Layout } from '../types/session'
import { useWorkspace, type Page } from './workspace'
import { call, desktop, failure } from '../utils/ipc'
import { change, geometry, renew } from '../utils/layout'

type Model = {
  book: Book
  serial: number
  modal: Modal | null
  error: string
  sessions: Record<string, Session>
  show: (modal: Modal | null) => void
  edit: (edit: Edit) => Promise<Book>
  connect: (
    profile: Profile,
    secret: string | null,
    trust: string | null,
    testOnly: boolean,
    replaceId?: string,
  ) => Promise<void>
  end: (id: string) => void
  patch: (id: string, fn: (s: Session) => Partial<Session>) => void
  split: (id: string, pane: string, axis: 'x' | 'y') => void
  remove: (id: string, pane: string) => void
}
export const sessionPage = (id: string): Page => `ssh:${id}`
export const uuid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
export const useSessions = create<Model>((set, get) => ({
  book: { profiles: [], groups: [], pins: {} },
  serial: 0,
  modal: null,
  error: '',
  sessions: {},
  show: (modal) => set((s) => ({ modal, serial: s.serial + 1 })),
  edit: async (edit) => {
    try {
      const book = await call('profiles', { edit })
      set({ book, error: '' })
      return book
    } catch (e) {
      set({ error: failure(e) })
      if (e === 'SECRET_CLEANUP')
        void get()
          .edit({ op: 'list' })
          .catch(() => {})
      throw e
    }
  },
  connect: async (profile, secret, trust, testOnly, replaceId) => {
    if (desktop && !testOnly) await Promise.all([sessionsReady(), monitorReady()])
    const id = await call('ssh_connect', { request: { profile, secret, trust, testOnly } })
    void get()
      .edit({ op: 'list' })
      .catch(() => {})
    if (testOnly) return
    const old = replaceId ? get().sessions[replaceId] : undefined
    if (replaceId && !old) {
      await call('ssh_disconnect', { sessionId: id })
      return
    }
    const layout = renew(old?.root ?? 'initial', old?.focus ?? 'initial', uuid)
    const session: Session = {
      id,
      profile,
      ...layout,
      forwards:
        old?.forwards?.map((f) => ({ ...f, clientId: f.clientId || f.id || uuid(), id: '' })) ?? [],
    }
    set((s) => {
      const sessions = { ...s.sessions, [id]: session }
      if (old) delete sessions[old.id]
      return {
        sessions,
        modal:
          !old || (s.modal && 'replaceId' in s.modal && s.modal.replaceId === old.id) ? null : s.modal,
      }
    })
    if (old) {
      const page = sessionPage(old.id)
      useWorkspace.setState((w) => ({
        tabs: w.tabs.map((t) => (t === page ? sessionPage(id) : t)),
        page: w.page === page ? sessionPage(id) : w.page,
      }))
      void call('ssh_disconnect', { sessionId: old.id }).catch(() => {})
    } else useWorkspace.getState().go(sessionPage(id))
    useWorkspace
      .getState()
      .write('SSH', profile.name + (old ? ' 已重新连接，隧道需手动启动' : ' 已通过认证'))
  },
  end: (id) => {
    const sessions = { ...get().sessions }
    if (!sessions[id]) return
    const name = sessions[id].profile.name
    delete sessions[id]
    useWorkspace.getState().close(sessionPage(id))
    set({ sessions })
    void call('ssh_disconnect', { sessionId: id }).catch(() => {})
    useWorkspace.getState().write('SSH', name + ' 已关闭')
  },
  patch: (id, fn) =>
    set((s) => {
      const current = s.sessions[id]
      if (!current) return s
      return { sessions: { ...s.sessions, [id]: { ...current, ...fn(current) } } }
    }),
  split: (id, pane, axis) =>
    get().patch(id, (s) => {
      const next = uuid()
      const root = change(s.root, pane, (old) => ({ id: uuid(), axis, ratio: 0.5, a: old, b: next }))!
      return { root, zoomed: false, focus: next, states: { ...s.states, [next]: 'opening' } }
    }),
  remove: (id, pane) => {
    const s = get().sessions[id]
    if (!s) return
    const root = change(s.root, pane, () => null)
    if (!root) {
      get().end(id)
      return
    }
    const states = { ...s.states }
    delete states[pane]
    get().patch(id, () => ({
      root,
      zoomed: false,
      states,
      focus: s.focus === pane ? geometry(root).panes[0]!.id : s.focus,
    }))
  },
}))
export function updateRatio(root: Layout, split: string, ratio: number) {
  return change(root, split, (n) =>
    typeof n === 'string' ? n : { ...n, ratio: Math.max(0.12, Math.min(0.88, ratio)) },
  )!
}
export function start(profile: Profile) {
  useSessions.getState().show({ kind: 'login', profile })
}
export function runEdit(edit: Edit) {
  void useSessions
    .getState()
    .edit(edit)
    .catch(() => {})
}
if (desktop) runEdit({ op: 'list' })

export async function reconnect(id: string, leaf: string) {
  const store = useSessions.getState()
  const old = store.sessions[id]
  if (!old || old.retrying || old.states[leaf] !== 'closed') return
  if (!old.offline && Object.values(old.states).includes('ready')) {
    const newId = uuid()
    const states = { ...old.states, [newId]: 'opening' as const }
    delete states[leaf]
    store.patch(id, () => ({ root: change(old.root, leaf, () => newId)!, states, focus: newId }))
    return
  }
  const latest = store.book.profiles.find((p) => p.id && p.id === old.profile.id)
  const profile = latest ?? old.profile
  const changed = (
    ['host', 'port', 'user', 'proxyJump', 'auth', 'identityFile', 'forwardAgent'] as const
  ).some((k) => profile[k] !== old.profile[k])
  const login = () => store.show({ kind: 'login', profile, replaceId: id })
  if (changed || (!latest && !!old.profile.id) || (profile.auth === 'password' && !profile.hasSecret)) {
    login()
    return
  }
  store.patch(id, () => ({ retrying: true, reconnectError: '' }))
  try {
    await store.connect(profile, null, null, false, id)
  } catch (e) {
    if (!useSessions.getState().sessions[id]) return
    store.patch(id, () => ({ retrying: false, reconnectError: failure(String(e).split('|')[0]) }))
    if (
      [
        'MISSING_SECRET',
        'AUTH_FAILED',
        'KEY_DECODE',
        'UNTRUSTED',
        'HOST_CHANGED',
        'LOCKED',
        'SECRET_TARGET',
      ].includes(String(e).split('|')[0]!) &&
      useWorkspace.getState().page === sessionPage(id) &&
      !useSessions.getState().modal
    )
      login()
  }
}

const sessionsReady = subscribeOnce(() =>
  listen<string>('ssh:closed', ({ payload: id }) => {
    const store = useSessions.getState()
    const session = store.sessions[id]
    if (!session) return
    store.patch(id, (s) => ({
      offline: true,
      states: Object.fromEntries(Object.keys(s.states).map((id) => [id, 'closed' as const])),
      forwards: s.forwards?.map((f) => ({ ...f, clientId: f.clientId || f.id || uuid(), id: '' })) ?? [],
    }))
    useWorkspace.getState().write('SSH', session.profile.name + ' 连接已断开，端口转发已停止', true)
  }),
)

const monitorReady = bindMonitor(useSessions)
