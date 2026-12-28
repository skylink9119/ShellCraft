import { subscribeOnce } from '../utils/subscription'
import { listen } from '@tauri-apps/api/event'
import { create } from 'zustand'
import type { Sample } from '../types/ipc'
import type { useSessions } from './sessions'
type Track = Sample & { history: number[]; misses: number }
export const useMonitor = create<{ tracks: Record<string, Track> }>(() => ({ tracks: {} }))
export function bindMonitor(sessionsStore: typeof useSessions) {
  sessionsStore.subscribe(({ sessions }, prev) => {
    if (prev.sessions === sessions) return
    const { tracks } = useMonitor.getState()
    const keep = (k: string) => sessions[k] && Object.values(sessions[k]!.states).includes('ready')
    if (Object.keys(tracks).some((k) => !keep(k)))
      useMonitor.setState({
        tracks: Object.fromEntries(Object.entries(tracks).filter(([id]) => keep(id))),
      })
  })

  return subscribeOnce(() =>
    listen<Sample>('monitor:sample', ({ payload: p }) => {
      const id = p.sessionId
      const session = sessionsStore.getState().sessions[id]
      if (!session || !Object.values(session.states).includes('ready')) return
      const { tracks } = useMonitor.getState(),
        prev = tracks[id]
      if (prev && p.seq <= prev.seq) return
      if (!p.stats) {
        if (!prev) return
        const misses = prev.misses + 1
        useMonitor.setState({
          tracks: {
            ...tracks,
            [id]: { ...prev, seq: p.seq, misses, stats: misses >= 3 ? null : prev.stats },
          },
        })
        return
      }
      const history = prev?.history.slice(-59) ?? []
      if (p.stats.cpuPct != null) history.push(p.stats.cpuPct)
      useMonitor.setState({ tracks: { ...tracks, [id]: { ...p, history, misses: 0 } } })
    }),
  )
}
