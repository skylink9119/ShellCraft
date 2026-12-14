export type Kind = 'openai' | 'anthropic' | 'gemini' | 'ollama'
export type Provider = {
  id: string
  name: string
  kind: Kind
  baseUrl: string
  model: string
  temperature: number
  systemProxy: boolean
  system: string
  hasKey: boolean
}
export type Change =
  | { op: 'list' }
  | { op: 'save'; spec: Provider; key: string | null; clear: boolean }
  | { op: 'delete'; id: string }
export type Mode = 'inline' | 'explain' | 'fix' | 'chat' | 'test'
export type Context = {
  os: string | null
  cwd: string | null
  history: string | null
  selection: string | null
}
export type Request = Context & {
  sessionId: string
  providerId: string
  requestId: string
  threadId: string
  mode: Mode
  prompt: string
}
export type Advice = { code: string; reasons: string[]; blocked: boolean }
export type Events = {
  'ai:delta': { text: string }
  'ai:risk': { blockId: number; advice: Advice }
  'ai:done': { reason: 'stop' | 'cancelled' | 'limit' }
  'ai:error': { code: string; retryable: boolean }
}
export type Envelope = { sessionId: string; requestId: string; seq: number }
export type Answer = {
  id: string
  leaf: string
  mode: Mode
  prompt: string
  text: string
  cards: Advice[]
  seq: number
  state: 'busy' | 'done' | 'failed' | 'cancelled'
  error: string
  model: string
  scope: string
}
