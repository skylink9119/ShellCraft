import { subscribeOnce } from '../utils/subscription'
import { create } from 'zustand'
import { listen } from '@tauri-apps/api/event'
import { desktop, call, failure } from '../utils/ipc'
import { active, targets, dispatch, useOps } from './ops'
import { uuid, useSessions } from './sessions'
import { usePreferences, useWorkspace } from './workspace'
import { applyEvent, safeLine, type EventBody } from '../utils/ai'
import type { Events, Answer, Provider, Change, Request, Mode, Context } from '../types/ai'

type Draft = { selection: string; mode: 'explain' | 'fix'; leaf: string }
type Conversation = {
  thread: string
  messages: Answer[]
  inline: Answer | null
  draft: Draft | null
  input: string
}
type Model = {
  providers: Provider[]
  chosen: string
  config: boolean
  inline: string
  chats: Record<string, Conversation>
  error: string
}
export const useAI = create<Model>(() => ({
  providers: [],
  chosen: '',
  config: false,
  inline: '',
  chats: {},
  error: '',
}))
export const ai = useAI.getState
const fresh = (): Conversation => ({
  thread: uuid(),
  messages: [],
  inline: null,
  draft: null,
  input: '',
})
export function chat(id: string) {
  return ai().chats[id]
}
export function patch(id: string, values: Partial<Conversation>) {
  if (id !== 'test' && !useSessions.getState().sessions[id]) return
  useAI.setState(({ chats }) => ({
    chats: { ...chats, [id]: { ...(chats[id] ?? fresh()), ...values } },
  }))
}
export function running(c: Conversation | undefined) {
  return [c?.inline, c?.messages.at(-1)].find((a) => a?.state === 'busy')
}
export const selected = () => ai().providers.find((p) => p.id === ai().chosen)
export const showSettings = (config = true) => useAI.setState({ config })
export function openAI() {
  usePreferences.getState().set({ snippets: true, aiPanel: true })
}
export function showInline() {
  const s = active()
  if (!s || !selected()) {
    openAI()
    if (!selected()) showSettings()
    return
  }
  useAI.setState({ inline: s.id })
}
export function diagnose(id: string, leaf: string, selection: string, mode: Draft['mode']) {
  if (!selection || active()?.id !== id) return
  patch(id, {
    draft: { leaf, selection, mode },
    input: mode === 'fix' ? '请排查这段报错，给出修复和验证步骤。' : '请解释这段输出及可能原因。',
  })
  openAI()
}
export function resetChat(id: string) {
  const c = chat(id)
  if (running(c)) return
  patch(id, fresh())
  if (desktop) void call('ai_reset', { sessionId: id }).catch(() => {})
}
export function choose(id: string) {
  if (id === ai().chosen) return
  const first = !ai().chosen
  useAI.setState({ chosen: id })
  usePreferences.getState().set({ aiProvider: id })
  if (!running(chat('test'))) patch('test', { messages: [] })
  if (first) return
  for (const sid of Object.keys(ai().chats)) if (sid !== 'test' && !running(chat(sid))) resetChat(sid)
}
export async function configure(edit: Change) {
  const { providers: list, savedId, cleanupPending } = await call('ai_config', { edit })
  const chosen =
    edit.op === 'save'
      ? savedId
      : (list.find((p) => p.id === (ai().chosen || usePreferences.getState().aiProvider))?.id ??
        list[0]?.id)
  useAI.setState({
    providers: list,
    error: cleanupPending ? '旧密钥待清理，解锁凭据库后请重新加载模型列表。' : '',
  })
  if (edit.op === 'save' && chosen === ai().chosen) {
    for (const id of Object.keys(ai().chats)) if (id !== 'test') resetChat(id)
  }
  choose(chosen ?? '')
  return list
}
export function receive(e: EventBody) {
  const id = e.sessionId,
    c = chat(id),
    a = running(c)
  if (!c || !a) return
  const answer = applyEvent(a, e, 'code' in e ? failure(e.code) : '')
  if (answer === a) return
  if (answer.state !== 'busy') cancelled.delete(e.requestId)
  patch(
    id,
    a.mode === 'inline' ? { inline: answer } : { messages: [...c.messages.slice(0, -1), answer] },
  )
}
const aiReady = subscribeOnce(async () => {
  const names: (keyof Events)[] = ['ai:delta', 'ai:risk', 'ai:done', 'ai:error']
  const off: (() => void)[] = []
  try {
    for (const name of names) off.push(await listen<EventBody>(name, (e) => receive(e.payload)))
  } catch (e) {
    for (const stop of off) stop()
    throw e
  }
})
const cancelled = new Set<string>()
if (desktop) void configure({ op: 'list' }).catch((e) => useAI.setState({ error: failure(e) }))
export async function ask(
  id: string,
  mode: Mode,
  prompt: string,
  context: Context,
  scope: string,
  provider = selected(),
) {
  if (!provider || running(chat(id)) || (!prompt.trim() && mode !== 'test')) return
  const leaf = active()?.focus ?? ''
  const c = chat(id) ?? fresh()
  const request: Request = {
    ...context,
    mode,
    prompt,
    requestId: uuid(),
    providerId: provider.id,
    sessionId: id,
    threadId: c.thread,
  }
  const answer: Answer = {
    id: request.requestId,
    leaf,
    mode,
    prompt,
    text: '',
    cards: [],
    seq: 0,
    state: 'busy',
    error: '',
    model: provider.name + ' · ' + provider.model,
    scope,
  }
  patch(
    id,
    mode === 'inline'
      ? { thread: c.thread, inline: answer }
      : { thread: c.thread, draft: null, input: '', messages: [...c.messages.slice(-23), answer] },
  )
  try {
    if (!desktop) throw 'NO_DESKTOP'
    await aiReady().catch(() => {
      throw 'AI_EVENTS'
    })
    if (cancelled.delete(answer.id)) {
      receive({ sessionId: id, requestId: answer.id, seq: 1, reason: 'cancelled' })
      return
    }
    if (running(chat(id))?.id !== answer.id) return
    await call('ai_start', { request })
    if (cancelled.delete(answer.id)) {
      void call('ai_cancel', { sessionId: id, requestId: answer.id }).catch(() => {})
    }
  } catch (e) {
    cancelled.delete(answer.id)
    receive({
      sessionId: id,
      requestId: answer.id,
      seq: (running(chat(id))?.seq ?? 0) + 1,
      code: typeof e === 'string' ? e : 'AI_CONNECT',
      retryable: true,
    })
  }
}
export function cancelAI(id: string) {
  const a = running(chat(id))
  if (a) {
    cancelled.add(a.id)
    void call('ai_cancel', { sessionId: id, requestId: a.id }).catch(() => {})
  }
}
export function fillAI(leaf: string, line: string) {
  const ids = targets()
  if (ids.length !== 1 || ids[0] !== leaf || !safeLine(line) || useOps.getState().broadcast.length)
    return false
  return dispatch(ids, line, false)
}
useSessions.subscribe(({ sessions }, prev) => {
  if (sessions === prev.sessions) return
  for (const id of Object.keys(ai().chats)) {
    if (id !== 'test' && !sessions[id]) {
      const pending = running(chat(id))
      if (pending) cancelled.delete(pending.id)
      const chats = { ...ai().chats }
      delete chats[id]
      useAI.setState({ chats })
    }
  }
})
useWorkspace.subscribe((next, prev) => {
  if (next.page !== prev.page && ai().inline) useAI.setState({ inline: '' })
})
