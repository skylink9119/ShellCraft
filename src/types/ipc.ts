export type OS = 'macos' | 'windows' | 'linux'
export type VaultState = 'absent' | 'locked' | 'unlocked'
export type Backend = 'native' | 'vault'
export interface Environment {
  os: OS
  arch: string
  version: string
  sshConfig: string | null
  configExists: boolean | null
  agent: 'reachable' | 'unavailable' | 'unconfigured'
  vault: VaultState
}
import type { Channel } from '@tauri-apps/api/core'
import type { Profile, Edit, Book } from './session'
export type Stats = {
  host: string | null
  kernel: string | null
  os: string | null
  uptime: string | null
  uptimeSec: number | null
  load: number[] | null
  cpuPct: number | null
  rxBps: number | null
  txBps: number | null
  memTotalBytes: number | null
  memUsedBytes: number | null
  swapTotalBytes: number | null
  swapUsedBytes: number | null
  mounts: { path: string; usedBytes: number; totalBytes: number; percent: number }[]
}
export type Sample = { sessionId: string; seq: number; atMs: number; stats: Stats | null }
export type ProcessRow = {
  pid: number
  user: string
  cpu: number
  mem: number
  rssKb: number
  name: string
}
import type { Listing, Entry, EditFile, Change, Job } from './files'
import type { Provider, Change as ConfigChange, Request as AIRequest, Advice } from './ai'
import type { Forward, ForwardSpec } from './session'
export interface Commands {
  forward_start: [{ sessionId: string; spec: ForwardSpec }, Forward]
  forward_stop: [{ sessionId: string; forwardId: string }, void]
  forward_list: [{ sessionId: string }, Forward[]]
  ai_config: [
    { edit: ConfigChange },
    { providers: Provider[]; savedId: string | null; cleanupPending: boolean },
  ]
  ai_start: [{ request: AIRequest }, void]
  ai_reset: [{ sessionId: string }, void]
  ai_cancel: [{ sessionId: string; requestId: string }, void]
  ai_review: [{ code: string }, Advice]
  sftp_resolve: [{ sessionId: string; path: string }, Entry]
  sftp_list: [{ sessionId: string; path: string }, Listing]
  sftp_modify: [{ sessionId: string; path: string; changeRequest: Change }, void]
  file_read: [{ sessionId: string; path: string }, EditFile]
  file_save: [{ sessionId: string; path: string; revision: string; text: string }, string]
  transfer_start: [{ job: Job }, void]
  transfer_cancel: [{ sessionId: string; transferId: string }, void]
  process_list: [{ sessionId: string }, ProcessRow[]]
  process_prepare: [{ sessionId: string; pid: number }, { token: string; name: string }]
  process_signal: [{ sessionId: string; token: string }, void]
  profiles: [{ edit: Edit }, Book]
  ssh_import: [undefined, Profile[]]
  ssh_connect: [
    { request: { profile: Profile; secret: string | null; trust: string | null; testOnly: boolean } },
    string,
  ]
  ssh_disconnect: [{ sessionId: string }, void]
  pty_open: [{ sessionId: string; cols: number; rows: number; output: Channel<ArrayBuffer> }, string]
  pty_resize: [{ paneId: string; rows: number; cols: number }, void]
  pty_ack: [{ paneId: string; bytes: number }, void]
  pty_close: [{ paneId: string }, void]
  environment: [undefined, Environment]
  credential_probe: [undefined, Backend]
  vault_unlock: [{ password: string; create: boolean }, VaultState]
  vault_lock: [undefined, VaultState]
}
