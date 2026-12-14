export type Entry = {
  name: string
  path: string
  kind: 'file' | 'dir' | 'link' | 'other'
  mode: number | null
  size: number | null
  modified: number | null
}
export type Listing = { path: string; entries: Entry[]; skipped: number }
export type EditFile = {
  text: string
  revision: string
  endings: 'LF' | 'CRLF'
  bom: boolean
  atomic: boolean
}
export type Change =
  | { op: 'mkdir' | 'touch'; name: string }
  | { op: 'rename'; name: string; to: string }
  | { op: 'delete'; name: string; confirmed: string }
  | { op: 'chmod'; name: string; mode: number }
export type Job = {
  sessionId: string
  transferId: string
  local: string
  remote: string
  upload: boolean
}
export type Progress = {
  sessionId: string
  transferId: string
  total: number
  bytes: number
  bytesPerSec: number
}
export type Task = Job &
  Progress & {
    state: 'queued' | 'running' | 'cancelling' | 'done' | 'cancelled' | 'failed'
    error: string
  }
