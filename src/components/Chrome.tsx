import { literalInput } from '../utils/literalInput'
import { sessionIdOf } from '../utils/page'
import { openAI, showInline, showSettings } from '../stores/ai'
import { Sparkles } from 'lucide-react'
import { toggleFiles } from '../stores/files'
import { FolderOpen } from 'lucide-react'
import { useSnippets, useOps, insert, openDialog, stop } from '../stores/ops'
import { useMonitor } from '../stores/monitor'
import { fuzzy } from '../utils/layout'
import { start, sessionPage } from '../stores/sessions'
import { ArrowRightLeft, Radio, ListChecks, Columns2, Rows2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Tree } from './sessions/Tree'
import { useSessions } from '../stores/sessions'
import { blank } from '../types/session'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  Activity,
  AppWindow,
  Check,
  ChevronDown,
  Command,
  Copy,
  Plus,
  House,
  Keyboard,
  Minus,
  Monitor,
  PanelBottom,
  PanelLeft,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Square,
  SquareTerminal,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import { useWorkspace, usePreferences, osText } from '../stores/workspace'
import { desktop, fallbackOS } from '../utils/ipc'
import { perform } from '../hooks/useWorkspace'
import { bindings, keys, type Action } from '../utils/shortcuts'

export const pages = {
  welcome: { name: '欢迎页', icon: House },
  system: { name: '环境检查', icon: Activity },
  security: { name: '凭证安全', icon: ShieldCheck },
  shortcuts: { name: '快捷键', icon: Keyboard },
  settings: { name: '偏好设置', icon: Settings2 },
}
export const pageList = Object.keys(pages) as (keyof typeof pages)[]
export function useOS() {
  return useWorkspace((s) => s.env?.os ?? fallbackOS)
}
export function Keys({ action }: { action: Action }) {
  return (
    <span className="keys">
      {keys(
        useOS(),
        action,
        useWorkspace((s) => s.page.startsWith('ssh:')),
      ).map((key) => (
        <kbd key={key}>{key}</kbd>
      ))}
    </span>
  )
}
export function Tool({
  name,
  children,
  onClick,
  disabled = false,
  active = false,
}: {
  name: string
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  active?: boolean
}) {
  return (
    <button
      type="button"
      className={'tool ' + (active ? 'on' : '')}
      disabled={disabled}
      title={name}
      aria-label={name}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
function WindowControls() {
  const [max, setMax] = useState(false)
  const win = getCurrentWindow()
  useEffect(() => {
    const update = () => void win.isMaximized().then(setMax)
    update()
    const unlisten = win.onResized(update)
    return () => {
      void unlisten.then((fn) => fn())
    }
  }, [win.label])
  return (
    <div className="controls flex">
      <Tool name="最小化" onClick={() => void win.minimize()}>
        <Minus />
      </Tool>
      <Tool name={max ? '还原' : '最大化'} onClick={() => void win.toggleMaximize()}>
        {max ? <Copy /> : <Square />}
      </Tool>
      <Tool name="关闭窗口" onClick={() => void win.close()}>
        <X />
      </Tool>
    </div>
  )
}
export function TitleBar() {
  const { tabs, go, close, page } = useWorkspace()
  const { sessions, end, show } = useSessions()
  const os = useOS(),
    prefs = usePreferences()
  const casting = useOps((s) => s.broadcast.length > 0)
  const current = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const tab = current.current?.parentElement
    const strip = tab?.parentElement
    if (!strip || !tab) return
    // Keep the whole active tab in view when resizing the sidebar or window.
    const reveal = () => tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [page])
  const macOverlay = desktop && os === 'macos'
  return (
    <header
      className={'titlebar flex items-center ' + (macOverlay && !prefs.sidebar ? 'overlay' : '')}
      data-tauri-drag-region
    >
      {!prefs.sidebar && (
        <Tool name="切换侧栏" active={false} onClick={() => perform('sidebar')}>
          <PanelLeft />
        </Tool>
      )}
      <div className="tabs flex">
        {tabs.map((p) => {
          const session = sessions[sessionIdOf(p)]
          const { name, icon: Icon } = session
            ? { name: session.profile.name, icon: SquareTerminal }
            : (pages[p as keyof typeof pages] ?? pages.welcome)
          return (
            <div key={p} className={'tab flex items-center ' + (p === page ? 'selected' : '')}>
              <button
                aria-label={name}
                aria-current={p === page ? 'page' : undefined}
                title={name}
                ref={p === page ? current : null}
                onClick={() => go(p)}
              >
                {session ? (
                  <span
                    className="sessionDot"
                    style={{ color: session.profile.color || 'var(--accent)' }}
                    data-online={!session.offline && Object.values(session.states).includes('ready')}
                    aria-label={
                      session.offline
                        ? '已断开'
                        : Object.values(session.states).includes('ready')
                          ? '已连接'
                          : '未连接'
                    }
                    role="img"
                  />
                ) : (
                  <Icon />
                )}
                <span>{name}</span>
              </button>
              {p !== 'welcome' && (
                <Tool name={'关闭' + name} onClick={() => (session ? end(session.id) : close(p))}>
                  <X />
                </Tool>
              )}
            </div>
          )
        })}
      </div>
      <Tool name="添加 SSH 会话" onClick={() => show({ kind: 'form', profile: blank() })}>
        <Plus />
      </Tool>
      <div data-tauri-drag-region className="grow self-stretch min-w-6" />
      <button
        aria-label="命令面板"
        title="命令面板"
        className="command"
        onClick={() => perform('palette')}
      >
        <Command />
        命令面板
        <Keys action="palette" />
      </button>
      <div className="rule" />
      <Tool
        name={casting ? '停止广播' : '广播输入'}
        disabled={!sessions[sessionIdOf(page)]}
        active={casting}
        onClick={() => (casting ? stop() : openDialog({ kind: 'broadcast' }))}
      >
        <Radio />
      </Tool>
      <Tool
        name="快捷命令"
        active={prefs.snippets && !prefs.aiPanel}
        onClick={() => prefs.set({ snippets: !prefs.snippets || prefs.aiPanel, aiPanel: false })}
      >
        <ListChecks />
      </Tool>
      <Tool
        name="AI 助手"
        active={prefs.snippets && prefs.aiPanel}
        onClick={() => (prefs.snippets && prefs.aiPanel ? prefs.set({ snippets: false }) : openAI())}
      >
        <Sparkles />
      </Tool>
      <Tool name="切换活动日志" active={prefs.log} onClick={() => perform('log')}>
        <PanelBottom />
      </Tool>
      <Tool name="偏好设置" onClick={() => go('settings')}>
        <Settings2 />
      </Tool>
      {desktop && os !== 'macos' && <WindowControls />}
    </header>
  )
}
export function Sidebar() {
  const { go, page } = useWorkspace()
  const os = useOS()
  const macOverlay = desktop && os === 'macos'
  function item(p: keyof typeof pages) {
    const { icon: Icon, name } = pages[p]
    return (
      <button
        key={p}
        aria-current={page === p ? 'page' : undefined}
        className={'nav ' + (page === p ? 'selected' : '')}
        onClick={() => go(p)}
      >
        <Icon />
        {name}
        {(p === 'shortcuts' || p === 'settings') && <Keys action={p} />}
      </button>
    )
  }
  return (
    <aside className="flex flex-col">
      <div
        className={'sideTop flex items-center ' + (macOverlay ? 'overlay' : '')}
        data-tauri-drag-region
      >
        {!macOverlay && (
          <div className="brand compact" data-tauri-drag-region>
            <span>
              <Terminal />
            </span>
            ShellCraft
          </div>
        )}
        <div className="grow self-stretch" data-tauri-drag-region />
        <Tool name="切换侧栏" active onClick={() => perform('sidebar')}>
          <PanelLeft />
        </Tool>
      </div>
      {macOverlay && (
        <div className="brand" data-tauri-drag-region>
          <span>
            <Terminal />
          </span>
          ShellCraft
        </div>
      )}
      <div className="sideBody flex flex-col min-h-0 grow">
        {item('welcome')}
        <hr />
        <Tree />
        <hr />
        <div className="sideFoot">
          <button className="nav" onClick={() => openDialog({ kind: 'forwards' })}>
            <ArrowRightLeft />
            端口转发
          </button>
          {item('system')}
          {item('security')}
          {item('shortcuts')}
          {item('settings')}
        </div>
      </div>
    </aside>
  )
}
export function StatusBar() {
  const { env, go, busy } = useWorkspace()
  return (
    <footer className="flex items-center">
      <button onClick={() => go('system')}>
        <span className={'dot ' + (env ? 'ok' : '')} />
        {busy ? '检查中' : env ? '本机就绪' : desktop ? '等待本机响应' : '浏览器预览'}
      </button>
      <div className="rule" />
      <button onClick={() => perform('log')}>
        <Terminal />
        活动日志
      </button>
      <div className="grow" />
      {env && (
        <>
          <button onClick={() => go('system')}>
            <Monitor />
            {osText[env.os]} · {env.arch}
          </button>
          <div className="rule" />
          <span>v{env.version}</span>
        </>
      )}
    </footer>
  )
}
export function ActivityLog() {
  const { lines, clear, refresh, busy } = useWorkspace()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [lines])
  return (
    <section className="log flex flex-col">
      <div className="loghead flex items-center">
        <b>
          <AppWindow />
          活动日志
        </b>
        <div className="grow" />
        <Tool name="重新检查环境" disabled={busy || !desktop} onClick={() => void refresh()}>
          <RefreshCw />
        </Tool>
        <Tool name="清空日志" onClick={clear}>
          <Trash2 />
        </Tool>
        <Tool name="收起日志" onClick={() => perform('log')}>
          <ChevronDown />
        </Tool>
      </div>
      <div className="output" ref={ref} role="log">
        {lines.map(({ at, tag, text, error }, i) => (
          <div key={i} className={error ? 'bad' : ''}>
            <time>{at}</time>
            <span className="logTag">{tag}</span>
            <span className="logText">{text}</span>
          </div>
        ))}
        {!lines.length && <time>暂无活动</time>}
      </div>
    </section>
  )
}
export function Palette() {
  const { go, showPalette, page } = useWorkspace()
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState(''),
    [index, select] = useState(0)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const { book, sessions, show, split } = useSessions()
  const snippets = useSnippets((s) => s.items),
    prefs = usePreferences(),
    ops = useOps()
  const session = sessions[sessionIdOf(page)]
  const stats = useMonitor((s) => !!s.tracks[sessionIdOf(page)]?.stats)
  useEffect(() => {
    dialog.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  }, [index, query])
  function option(name: string, icon: typeof Activity, run: () => void, hint = '') {
    return {
      name,
      icon,
      run: () => {
        showPalette(false)
        run()
      },
      chosen: false,
      action: undefined,
      hint,
    }
  }
  const items = [
    option('新建 SSH 会话', Plus, () => show({ kind: 'form', profile: blank() })),
    option('切换快捷命令', ListChecks, () =>
      prefs.set({ snippets: !prefs.snippets || prefs.aiPanel, aiPanel: false }),
    ),
    option('AI 助手', Sparkles, openAI),
    option('配置 AI 模型服务', Settings2, () => showSettings()),
    option('端口转发 · Local / Remote / SOCKS5', ArrowRightLeft, () => openDialog({ kind: 'forwards' })),
    ...(session ? [option('AI 内联生成命令', Sparkles, showInline)] : []),
    ...(session
      ? [
          option('切换 SFTP 远程文件', FolderOpen, () => toggleFiles(session.id)),
          option(ops.broadcast.length ? '停止广播' : '广播输入', Radio, () =>
            ops.broadcast.length ? stop() : openDialog({ kind: 'broadcast' }),
          ),
          option('左右分屏', Columns2, () => split(session.id, session.focus, 'x')),
          option('上下分屏', Rows2, () => split(session.id, session.focus, 'y')),
          ...(stats
            ? [option('实时监控与进程', Activity, () => useOps.setState({ details: session.id }))]
            : []),
        ]
      : []),
    ...Object.values(sessions).map((s) =>
      option(
        '切换标签 · ' + s.profile.name,
        SquareTerminal,
        () => go(sessionPage(s.id)),
        s.profile.host,
      ),
    ),
    ...book.profiles.map((p) =>
      option('连接 · ' + p.name + ' · ' + p.user + '@' + p.host, Terminal, () => start(p), p.group),
    ),
    ...snippets.map((i) => option(i.group + ' · ' + i.name, ListChecks, () => insert(i), i.command)),
    ...pageList.map((p) => ({
      name: pages[p].name,
      icon: pages[p].icon,
      run: () => go(p),
      action: p === 'settings' || p === 'shortcuts' ? p : undefined,
      chosen: p === page,
    })),
    ...(['sidebar', 'log'] as const).map((action) => ({
      name: bindings[action][0],
      icon: action === 'sidebar' ? PanelLeft : PanelBottom,
      run: () => perform(action),
      action,
      chosen: false,
    })),
  ].filter((i) => fuzzy(i.name + ('hint' in i ? ' ' + i.hint : ''), query))
  return (
    <dialog
      ref={dialog}
      onCancel={() => showPalette(false)}
      onClick={(e) => {
        if (e.target === dialog.current) showPalette(false)
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || !items.length) return
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
          e.preventDefault()
          select((index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
        }
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault()
          items[index]?.run()
        }
      }}
    >
      <div className="palette">
        <label>
          <Search />
          <input
            {...literalInput}
            placeholder="搜索命令、会话、标签或工作区操作…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              select(0)
            }}
          />
          <kbd>Esc</kbd>
        </label>
        {items.map(({ name, icon: Icon, run, chosen, action }, i) => (
          <button
            className={'nav ' + (index === i ? 'selected' : '')}
            key={name + i}
            onMouseMove={() => select(i)}
            onClick={run}
          >
            <Icon />
            {name}
            {chosen && <Check />}
            {action && <Keys action={action} />}
          </button>
        ))}
        {!items.length && <p>未找到匹配的命令</p>}
      </div>
    </dialog>
  )
}
