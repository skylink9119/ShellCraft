import { useAppearance } from './themes/appearance'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { sessionIdOf } from './utils/page'
import { AIDialogs } from './components/ai/Assistant'
import Files from './components/files/Files'
import { useFiles } from './stores/files'
import { Monitor } from './components/ops/Monitor'
import { BroadcastBar, OpsDialog, Snippets } from './components/ops/Snippets'
import { useOps } from './stores/ops'
import { lazy, Suspense, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ActivityLog, Palette, Sidebar, StatusBar, TitleBar } from './components/Chrome'
import { Pages } from './components/Pages'
import { useBindings } from './hooks/useWorkspace'
import { usePreferences, useWorkspace } from './stores/workspace'
import { SessionDialog } from './components/sessions/Dialogs'
import { useSessions } from './stores/sessions'
import './themes/workspace.css'
import './themes/sessions.css'
import './themes/ops.css'
import './themes/files.css'
import './themes/ai.css'
const Terminals = lazy(() => import('./components/terminal/Terminals'))

function ResizeEdges() {
  const os = useWorkspace((s) => s.env?.os)
  if (!os || os === 'macos') return null
  return (
    ['North', 'South', 'East', 'West', 'NorthEast', 'NorthWest', 'SouthEast', 'SouthWest'] as const
  ).map((direction) => {
    const north = direction.includes('North'),
      south = direction.includes('South'),
      east = direction.includes('East'),
      west = direction.includes('West')
    const corner = (north || south) && (east || west)
    const size = corner ? 8 : 4
    return (
      <div
        key={direction}
        aria-hidden
        style={{
          position: 'fixed',
          zIndex: 10000,
          top: north ? 0 : south ? undefined : 8,
          bottom: south ? 0 : north ? undefined : 8,
          left: west ? 0 : east ? undefined : 8,
          right: east ? 0 : west ? undefined : 8,
          width: west || east ? size : undefined,
          height: north || south ? size : undefined,
          cursor: direction.replace(/[a-z]/g, '').toLowerCase() + '-resize',
        }}
        onPointerDown={(e) => {
          if (e.button === 0) {
            e.preventDefault()
            void getCurrentWindow()
              .startResizeDragging(direction)
              .catch(() => useWorkspace.getState().write('Window', '无法开始调整窗口大小', true))
          }
        }}
      />
    )
  })
}
function Splitter({ axis, limit }: { axis: 'width' | 'height'; limit: number }) {
  const prefs = usePreferences()
  const side = axis === 'width',
    min = side ? 188 : 94
  const adjust = (n: number) => prefs.set({ [axis]: Math.max(min, Math.min(limit, n)) })
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={side ? '侧栏宽度' : '日志高度'}
      aria-orientation={side ? 'vertical' : 'horizontal'}
      aria-valuemin={min}
      aria-valuemax={limit}
      aria-valuenow={Math.min(prefs[axis], limit)}
      className={'handle ' + axis}
      onPointerDown={(e) => {
        if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          adjust(side ? e.clientX : window.innerHeight - e.clientY - 26)
      }}
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowDown'].includes(e.key)) adjust(Math.min(limit, prefs[axis]) - 10)
        if (['ArrowRight', 'ArrowUp'].includes(e.key)) adjust(Math.min(limit, prefs[axis]) + 10)
      }}
    />
  )
}
function App() {
  useBindings()
  const prefs = usePreferences()
  const { theme, scheme, glass } = useAppearance()
  const hasTabs = useSessions((s) => Object.keys(s.sessions).length > 0)
  const palette = useWorkspace((s) => s.palette)
  const [size, setSize] = useState([window.innerWidth, window.innerHeight] as const)
  useEffect(() => {
    const resize = () => setSize([window.innerWidth, window.innerHeight])
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const expanded = useOps((s) => !!s.details)
  const casting = useOps((s) => s.broadcast.length > 0)
  const page = useWorkspace((s) => s.page)
  const ssh = page.startsWith('ssh:')
  const files = useFiles((s) => s.panels[sessionIdOf(page)]?.open)
  const log = prefs.log && !files
  const maxSide = Math.max(188, Math.min(370, size[0] - (prefs.snippets ? 620 : 560))),
    maxLog = Math.max(94, size[1] - (expanded ? 446 : 350) - (ssh ? 32 : 0))
  const maxRight = Math.max(
    212,
    Math.min(460, size[0] - (prefs.sidebar ? Math.min(maxSide, prefs.width) : 0) - 350),
  )
  // Leave one usable pane, including chrome and non-overlay scrollbars.
  const usable = size[1] - 270 - (casting ? 42 : 0)
  const maxFiles = Math.max(136, usable - (expanded ? 145 : 0))
  const maxMonitor = Math.max(
    96,
    usable -
      (files ? Math.min(maxFiles, prefs.fileHeight) : 32) -
      (log ? Math.min(maxLog, prefs.height) : 0),
  )
  const sideWidth = prefs.sidebar ? Math.max(188, Math.min(maxSide, prefs.width)) : 0
  return (
    <div
      className="shell"
      data-theme={theme}
      data-scheme={scheme}
      data-glass={glass}
      data-accent={prefs.accent}
    >
      <ResizeEdges />
      {prefs.sidebar && (
        <div className="side" style={{ width: sideWidth }}>
          <Sidebar />
          <Splitter axis="width" limit={maxSide} />
        </div>
      )}
      <div className="stage flex flex-col min-w-0 min-h-0 grow">
        <TitleBar />
        <BroadcastBar />
        <div className="flex min-h-0 grow">
          <div className="workspace flex flex-col min-w-0 grow">
            <Pages />
            {hasTabs && (
              <Suspense fallback={<div className="grow" />}>
                <Terminals />
              </Suspense>
            )}
            <Monitor max={maxMonitor} />
            <Files max={maxFiles} />
            {log && (
              <div className="bottom" style={{ height: Math.max(94, Math.min(maxLog, prefs.height)) }}>
                <Splitter axis="height" limit={maxLog} />
                <ActivityLog />
              </div>
            )}
          </div>
          <Snippets max={maxRight} />
        </div>
        <StatusBar />
      </div>
      <OpsDialog />
      <AIDialogs />
      <SessionDialog />
      {palette && <Palette />}
    </div>
  )
}
void useWorkspace.getState().refresh()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
