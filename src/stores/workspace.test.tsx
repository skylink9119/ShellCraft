import { beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { blank, type Session } from '../types/session'
import { reconnect, useSessions } from './sessions'
import { useFiles, browse, cancel, enqueue, panel, patchFile, cwd, refreshDirectory } from './files'
import { Queue } from '../components/files/Queue'
import { sessionIdOf } from '../utils/page'
import { needsConfirmation, visibleControls } from '../utils/controls'
import { subscribeOnce } from '../utils/subscription'
import { configure, selected, useAI } from './ai'
import { provider } from '../utils/ai'

const ipc = vi.hoisted(() => vi.fn())
vi.mock('../utils/ipc', () => ({ desktop: false, call: ipc, failure: String, fallbackOS: 'linux' }))
vi.mock('../components/Chrome', () => ({
  Tool: ({ name }: { name: string }) => <button>{name}</button>,
}))
const old = { ...blank(), id: 'saved', host: 'host', auth: 'agent' as const }
const session: Session = {
  id: 's',
  profile: old,
  focus: 'p',
  root: 'p',
  states: { p: 'closed' },
  offline: true,
}
const upload = { sessionId: 's', remote: '/dir', local: 'a', upload: true }
const listing = { path: '/dir', entries: [], skipped: 0 }
beforeEach(() => {
  ipc.mockReset()
  useSessions.setState({
    modal: null,
    sessions: { s: session },
    book: { profiles: [{ ...old, keepAlive: 55 }], pins: {}, groups: [] },
  })
  useFiles.setState({ panels: {} })
})
it('keeps the latest host settings and asks before changing destinations', async () => {
  const connect = vi.spyOn(useSessions.getState(), 'connect').mockResolvedValue(undefined)
  try {
    await reconnect('s', 'p')
    expect(connect.mock.calls[0]?.[0].keepAlive).toBe(55)
    useSessions.setState({
      sessions: { s: session },
      book: { profiles: [{ ...old, host: 'other' }], groups: [], pins: {} },
    })
    await reconnect('s', 'p')
    expect(useSessions.getState().modal).toMatchObject({ kind: 'login', profile: { host: 'other' } })
    expect(connect).toHaveBeenCalledTimes(1)
  } finally {
    connect.mockRestore()
  }
})
it('replaces only a closed pane when a sibling is still connected', async () => {
  const root = { id: 'split', axis: 'x' as const, ratio: 0.5, a: 'p', b: 'live' }
  useSessions.setState({
    sessions: { s: { ...session, offline: false, states: { p: 'closed', live: 'ready' }, root } },
  })
  await reconnect('s', 'p')
  const next = useSessions.getState().sessions.s!
  expect(next.states.live).toBe('ready')
  expect(next.states[next.focus]).toBe('opening')
  expect(next.states.p).toBeUndefined()
  expect(ipc).not.toHaveBeenCalled()
})
it('deduplicates pending subscriptions and retries failure', async () => {
  const bind = vi.fn().mockRejectedValueOnce('offline').mockResolvedValue(undefined)
  const ready = subscribeOnce(bind)
  const result = ready()
  expect(ready()).toBe(result)
  await expect(result).rejects.toBe('EVENTS')
  await ready()
  expect(bind).toHaveBeenCalledTimes(2)
})
it('refreshes the listing after an upload racing a directory read', async () => {
  let resume!: () => void
  ipc
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resume = () => resolve(listing)
        }),
    )
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(listing)
  const reading = browse('s', '/dir')
  await enqueue(upload)
  resume()
  await reading
  expect(ipc.mock.calls.map((c) => c[0])).toEqual(['sftp_list', 'transfer_start', 'sftp_list'])
})
it('does not let stale cancel events overwrite completion or restore the cancel button', async () => {
  let resolve!: () => void, reject!: (e: string) => void
  ipc
    .mockImplementationOnce(
      () =>
        new Promise<void>((ok) => {
          resolve = ok
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail
        }),
    )
  const task = enqueue(upload)
  const stale = panel('s').tasks[0]!
  const render = () => renderToStaticMarkup(<Queue id="s" tasks={panel('s').tasks} />)
  expect(render()).toContain('取消传输')
  const cancelling = cancel(stale)
  expect(render()).toContain('取消中')
  await cancel(stale)
  resolve()
  await task
  reject('IO')
  await cancelling
  await cancel(stale)
  expect(render()).toContain('已完成')
  expect(render()).not.toContain('取消传输')
  expect(ipc).toHaveBeenCalledTimes(2)
})
it('clears finished entries without discarding active entries', () => {
  const done = {
    ...upload,
    transferId: 'x',
    bytes: 0,
    total: 0,
    bytesPerSec: 0,
    state: 'done' as const,
    error: '',
  }
  const tasks = [done, { ...done, transferId: 'y', state: 'queued' as const }]
  patchFile('s', { tasks })
  const view = Queue({ id: 's', tasks })
  view.props.children[0].props.children[2].props.onClick()
  expect(panel('s').tasks.map((t) => t.transferId)).toEqual(['y'])
})
it('selects the explicit saved id even when editing the first model', async () => {
  const first = { ...provider(), id: 'one' }
  useAI.setState({ providers: [], chosen: '' })
  ipc.mockResolvedValueOnce({
    providers: [first, { ...first, id: 'two' }],
    savedId: 'one',
    cleanupPending: false,
  })
  await configure({ op: 'save', spec: first, key: null, clear: false })
  expect(selected()?.id).toBe('one')
})
it('makes hidden link and paste characters visible and scopes session ids', () => {
  for (const char of ['\u009b', '\r', '\n', '\u2028', '\u202e', '\u2066', '\u061c', '\ufeff']) {
    expect(needsConfirmation('x' + char)).toBe(true)
    expect(visibleControls('x' + char)).toContain('⟨U+')
  }
  expect(needsConfirmation('正常文本')).toBe(false)
  expect(sessionIdOf('homeabc')).toBe('')
  expect(sessionIdOf('ssh:abc')).toBe('abc')
})

it('discards stale cwd reports when a pane closes or is replaced', () => {
  const root = { id: 'split', axis: 'x' as const, ratio: 0.5, a: 'p', b: 'other' }
  useSessions.setState({
    sessions: { s: { ...session, zoomed: true, states: { p: 'ready', other: 'ready' }, root } },
  })
  cwd('s', 'p', '/previous')
  cwd('s', 'other', '/live')
  useSessions.getState().remove('s', 'p')
  cwd('s', 'p', '/stale')
  expect(panel('s').cwd).toEqual({ other: '/live' })
  expect(useSessions.getState().sessions.s).toMatchObject({ zoomed: false, focus: 'other' })
})

it('does not navigate back on a late SFTP mutation or start a second conflicting listing', async () => {
  patchFile('s', { ...listing })
  refreshDirectory('s', '/old')
  expect(ipc).not.toHaveBeenCalled()
  ipc.mockResolvedValueOnce({ ...listing, path: '/new' })
  const next = browse('s', '/new')
  refreshDirectory('s', '/dir')
  await next
  expect(panel('s').path).toBe('/new')
  expect(ipc).toHaveBeenCalledTimes(1)
  expect(panel('s').pendingRefresh).toEqual([])
})

it('retains the original shell when splitting a maximized pane', () => {
  useSessions.setState({ sessions: { s: { ...session, zoomed: true, states: { p: 'ready' } } } })
  useSessions.getState().split('s', 'p', 'x')
  const current = useSessions.getState().sessions.s!
  expect(current.zoomed).toBe(false)
  expect(current.states.p).toBe('ready')
  expect(current.states[current.focus]).toBe('opening')
  expect(current.root).toMatchObject({ a: 'p', b: current.focus })
})
