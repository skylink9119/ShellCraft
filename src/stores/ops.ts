import { canFocusTerminal } from '../utils/literalInput'
import { sessionIdOf } from '../utils/page'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useSessions } from './sessions'
import { useWorkspace } from './workspace'
import { defaults, type Snippet } from '../utils/snippets'
import { validTargets, sameTargets, keyboardInput } from '../utils/route'

export const useSnippets = create<{ items: Snippet[] }>()(
  persist(() => ({ items: defaults }), { name: 'shellcraft.snippets.v1' }),
)
type Dialog =
  | { kind: 'forwards' }
  | { kind: 'broadcast' }
  | { kind: 'edit'; item: Snippet }
  | { kind: 'insert'; item: Snippet; targets: string[] }
type Ops = { broadcast: string[]; dialog: Dialog | null; details: string }
export const useOps = create<Ops>(() => ({ broadcast: [], dialog: null, details: '' }))
export const openDialog = (dialog: Dialog | null) => useOps.setState({ dialog })
export const active = () => useSessions.getState().sessions[sessionIdOf(useWorkspace.getState().page)]
type Endpoint = {
  history: (n: number) => string
  send: (data: Uint8Array) => void
  focus: () => void
  paste: (text: string) => void
}
const terminals = new Map<string, Endpoint>()
export function register(id: string, endpoint: Endpoint) {
  terminals.set(id, endpoint)
  return () => {
    if (terminals.get(id) === endpoint) {
      terminals.delete(id)
      check()
    }
  }
}
export function stop() {
  useOps.setState({ broadcast: [] })
}
function ready(id: string) {
  return (
    terminals.has(id) &&
    Object.values(useSessions.getState().sessions).some((s) => s.states[id] === 'ready')
  )
}
export function broadcast(ids: string[]) {
  if (!validTargets(ids, active()?.focus ?? '', ready)) return false
  useOps.setState({ broadcast: [...ids], dialog: null })
  focusTerminal()
  return true
}
function check() {
  const { broadcast: ids, details } = useOps.getState()
  if (ids.length && !validTargets(ids, active()?.focus ?? '', ready)) stop()
  if (details && active()?.id !== details) useOps.setState({ details: '' })
}
useSessions.subscribe(check)
useWorkspace.subscribe((s, prev) => {
  if (s.page !== prev.page) check()
})
export function focusTerminal() {
  const id = active()?.focus
  if (!id) return
  const endpoint = terminals.get(id)
  requestAnimationFrame(() => {
    if (active()?.focus === id && terminals.get(id) === endpoint && canFocusTerminal()) endpoint?.focus()
  })
}
export function targets() {
  const { broadcast } = useOps.getState(),
    current = active()?.focus
  return current && ready(current) ? (broadcast.length ? broadcast : [current]) : []
}
export function describe(ids: string[]) {
  return Object.values(useSessions.getState().sessions)
    .flatMap((s) => {
      const count = ids.filter((id) => s.states[id] === 'ready').length,
        p = s.profile
      return count ? [p.name + ' · ' + p.user + '@' + p.host + ':' + p.port + ' × ' + count] : []
    })
    .join('  /  ')
}
export function insert(item: Snippet) {
  openDialog({ kind: 'insert', item, targets: targets() })
}
export function dispatch(ids: string[], text: string, execute = false) {
  if (!ids.length || !sameTargets(ids, targets()) || !ids.every(ready)) return false
  for (const id of ids) {
    const term = terminals.get(id)!
    term.paste(text)
    if (execute) term.send(new Uint8Array([13]))
  }
  focusTerminal()
  return true
}
export function input(source: string, text: string, bytes: Uint8Array) {
  const { broadcast: ids } = useOps.getState()
  if (ids.length && source === active()?.focus && ids.includes(source) && keyboardInput(text)) {
    for (const id of ids) terminals.get(id)?.send(bytes)
  } else terminals.get(source)?.send(bytes)
}

export function recent(leaf: string, n: number) {
  return terminals.get(leaf)?.history(n) ?? ''
}
