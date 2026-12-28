export type Profile = {
  id: string
  name: string
  group: string
  color: string
  host: string
  port: number
  user: string
  favorite: boolean
  lastUsed: number
  identityFile: string
  auth: 'password' | 'key' | 'agent'
  forwardAgent: boolean
  keepAlive: number
  proxyJump: string
  hasSecret: boolean
}
export type Book = { profiles: Profile[]; groups: string[]; pins: Record<string, string> }
export type Edit =
  | { op: 'list' }
  | { op: 'group'; old: string; new: string }
  | { op: 'favorite' | 'delete'; id: string }
  | { op: 'save'; profile: Profile; secret: string | null; clear: boolean }
  | { op: 'import'; profiles: Profile[] }
  | { op: 'forget'; endpoint: string }
export type Split = { id: string; axis: 'x' | 'y'; ratio: number; a: Layout; b: Layout }
export type Layout = string | Split
export type ForwardSpec = {
  kind: 'local' | 'remote' | 'dynamic'
  port: number
  host: string
  targetPort: number
}
export type Forward = ForwardSpec & { id: string; clientId?: string }
export type Session = {
  zoomed?: boolean
  offline?: boolean
  retrying?: boolean
  reconnectError?: string
  forwards?: Forward[]
  id: string
  profile: Profile
  root: Layout
  focus: string
  states: Record<string, 'opening' | 'ready' | 'closed'>
}
export type Modal =
  | { kind: 'form' | 'login'; profile: Profile; replaceId?: string }
  | { kind: 'group'; old: string; path: string }
  | { kind: 'import' }
  | { kind: 'delete'; profile: Profile }
export const blank = (group = ''): Profile => ({
  id: '',
  name: '',
  group,
  color: '#69e3bc',
  favorite: false,
  lastUsed: 0,
  host: '',
  port: 22,
  user: '',
  auth: 'password',
  identityFile: '',
  proxyJump: '',
  hasSecret: false,
  keepAlive: 30,
  forwardAgent: false,
})
