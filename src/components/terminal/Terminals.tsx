import { SelectionTools } from './SelectionTools'
import { canFocusTerminal, literalInput } from '../../utils/literalInput'
import { visibleControls } from '../../utils/controls'
import { diagnose, showInline } from '../../stores/ai'
import { Sparkles } from 'lucide-react'
import { describe, targets } from '../../stores/ops'
import { useRef, useEffect, useLayoutEffect, useState, type CSSProperties } from 'react'
import {
  Search,
  ChevronDown,
  ChevronUp,
  CaseSensitive,
  Regex,
  Copy,
  ClipboardPaste,
  Columns2,
  Maximize2,
  Minimize2,
  Rows2,
  X,
} from 'lucide-react'
import { geometry, type Rect } from '../../utils/layout'
import type { Session } from '../../types/session'
import { sessionPage, reconnect, updateRatio, useSessions } from '../../stores/sessions'
import { usePreferences, useWorkspace } from '../../stores/workspace'
import { resolveTerminalTheme, useLook } from '../../themes/terminal'
import { Tool, useOS } from '../Chrome'
import { keys } from '../../utils/shortcuts'
import { attach } from './engine'
type Prompt = { text: string; accept: () => void; link: boolean; destination: string }
function Confirm({ prompt, close }: { prompt: Prompt; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} className="sessionDialog" onCancel={close}>
      <h2>{prompt.link ? '在系统浏览器打开链接？' : '确认粘贴到以下终端？'}</h2>
      <p>
        {prompt.link ? '请检查目标地址。' : '内容包含换行或控制字符，可能立即执行命令。请先核对全文。'}
      </p>
      {!prompt.link && <p>{prompt.destination}</p>}
      <pre>{visibleControls(prompt.text)}</pre>
      <div className="actions">
        <button autoFocus className="plain" onClick={close}>
          取消
        </button>
        <button
          className="primary"
          onClick={() => {
            close()
            prompt.accept()
          }}
        >
          {prompt.link ? '打开链接' : '确认粘贴'}
        </button>
      </div>
    </dialog>
  )
}
function style(r: Rect): CSSProperties {
  return { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' }
}
function Pane({ session: s, id, visible }: { session: Session; id: string; visible: boolean }) {
  const host = useRef<HTMLDivElement>(null),
    engine = useRef<ReturnType<typeof attach> | null>(null)
  const [error, setError] = useState(''),
    [renderer, setRenderer] = useState('DOM')
  const [searching, show] = useState(false),
    [query, setQuery] = useState(''),
    [regex, toggleRegex] = useState(false),
    [match, toggleCase] = useState(false),
    [missed, miss] = useState(false)
  const [selection, selected] = useState(false)
  const [copied, setCopied] = useState(false)
  const os = useOS()
  const ctrlClipboard = usePreferences((p) => p.ctrlClipboard)
  function shortcut(action: 'copy' | 'paste') {
    const combo = keys(os, action)
    const primary = combo.join(os === 'macos' ? '' : '+')
    return ctrlClipboard ? primary + ' / Ctrl+' + combo.at(-1) : primary
  }
  function explain(mode: 'explain' | 'fix') {
    const text = engine.current?.terminal.getSelection()
    if (text) diagnose(s.id, id, text, mode)
  }
  const [prompt, ask] = useState<Prompt | null>(null)
  const patch = useSessions((state) => state.patch)
  const split = useSessions((state) => state.split)
  const remove = useSessions((state) => state.remove)
  const theme = resolveTerminalTheme(useLook((p) => p.theme))
  const focused = s.focus === id,
    sessionId = s.id
  useEffect(() => {
    const instance = attach(host.current!, sessionId, id, {
      renderer: setRenderer,
      selection: selected,
      copied: setCopied,
      search: () => show(true),
      confirm: (text, accept, link) => {
        const destination = link ? '' : describe(targets())
        ask((current) => current ?? { text, accept, link: !!link, destination })
      },
      status: (message) => {
        setError(message ?? '')
        patch(sessionId, (current) => ({
          states: { ...current.states, [id]: message ? 'closed' : 'ready' },
        }))
        if (message) useWorkspace.getState().write('PTY', message, true)
      },
    })
    engine.current = instance
    return () => {
      instance.dispose()
      engine.current = null
    }
  }, [sessionId, id, patch])
  useEffect(() => {
    if (!visible || !focused || searching || prompt) return
    if (canFocusTerminal()) engine.current?.terminal.focus()
  }, [visible, focused, searching, prompt, s.states[id], s.zoomed])
  function find(prev = false) {
    const search = engine.current?.search
    if (!search) return
    if (!query) {
      engine.current?.terminal.clearSelection()
      miss(false)
      return
    }
    try {
      if (regex) new RegExp(query)
      const flags = { regex, caseSensitive: match }
      miss(!(prev ? search.findPrevious(query, flags) : search.findNext(query, flags)))
    } catch {
      miss(true)
    }
  }
  const ssh = s.profile
  return (
    <section
      data-terminal
      data-leaf={id}
      hidden={!!s.zoomed && !focused}
      className={'pane ' + (focused ? 'focused' : '')}
      style={
        {
          background: theme.background!,
          '--terminal-bg': theme.background!,
        } as CSSProperties
      }
      onPointerDownCapture={() => {
        if (!focused) patch(s.id, () => ({ focus: id }))
      }}
    >
      <div className="paneHead" hidden={searching}>
        <span className={'dot ' + (s.states[id] === 'ready' ? 'ok' : '')} />
        <span className="paneLabel">
          {ssh.user}@{ssh.host}
        </span>
        <small className="rendererBadge" title="终端渲染器">
          {renderer}
        </small>
        <div className="grow" />
        <Tool name="内联生成命令" onClick={showInline}>
          <Sparkles />
        </Tool>
        <Tool name="查找终端内容" onClick={() => show(!searching)}>
          <Search />
        </Tool>
        <Tool
          name={`复制选中内容（${shortcut('copy')}）`}
          onClick={() => {
            engine.current?.terminal.focus()
            void engine.current?.copy()
          }}
        >
          <Copy />
        </Tool>
        <Tool name={`粘贴（${shortcut('paste')}）`} onClick={() => engine.current?.pasteClipboard()}>
          <ClipboardPaste />
        </Tool>
        <Tool name="左右分屏" onClick={() => split(s.id, id, 'x')}>
          <Columns2 />
        </Tool>
        <Tool name="上下分屏" onClick={() => split(s.id, id, 'y')}>
          <Rows2 />
        </Tool>
        <Tool
          name={s.zoomed ? '还原终端布局' : '最大化当前终端'}
          onClick={() => patch(s.id, () => ({ zoomed: !s.zoomed, focus: id }))}
        >
          {s.zoomed ? <Minimize2 /> : <Maximize2 />}
        </Tool>
        <Tool name="关闭分屏" onClick={() => remove(s.id, id)}>
          <X />
        </Tool>
      </div>
      {/* xterm suppresses onSelectionChange when the same range is selected again. */}
      <div
        className="ptyHost"
        ref={host}
        onMouseUp={(event) => {
          if (event.button === 0 && engine.current?.terminal.hasSelection()) selected(true)
        }}
      />
      {selection && visible && focused && !searching && !prompt && engine.current && (
        <SelectionTools
          terminal={engine.current.terminal}
          copy={engine.current.copy}
          copied={copied}
          explain={explain}
          close={() => selected(false)}
        />
      )}
      {searching && (
        <div
          className="findBar"
          onKeyDown={(e) => {
            if (e.key === 'Escape') show(false)
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) find(e.shiftKey)
          }}
        >
          <input
            {...literalInput}
            autoFocus
            aria-label="查找"
            className={missed ? 'missed' : ''}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              miss(false)
            }}
            placeholder={missed ? '没有匹配项' : '查找…'}
          />
          <Tool name="区分大小写" active={match} onClick={() => toggleCase(!match)}>
            <CaseSensitive />
          </Tool>
          <Tool name="正则表达式" active={regex} onClick={() => toggleRegex(!regex)}>
            <Regex />
          </Tool>
          <Tool name="上一个" onClick={() => find(true)}>
            <ChevronUp />
          </Tool>
          <Tool name="下一个" onClick={() => find()}>
            <ChevronDown />
          </Tool>
          <Tool name="关闭查找" onClick={() => show(false)}>
            <X />
          </Tool>
        </div>
      )}
      {s.states[id] === 'opening' && <span className="ptyWaiting">正在申请终端…</span>}
      {(error || s.offline) && (
        <div className="ptyError">
          {s.reconnectError || (s.offline ? 'SSH 连接已断开' : error)}
          <button className="plain" disabled={s.retrying} onClick={() => void reconnect(s.id, id)}>
            {s.retrying
              ? '正在重连…'
              : !s.offline && Object.values(s.states).includes('ready')
                ? '重开此分屏'
                : '重新连接'}
          </button>
        </div>
      )}
      {prompt && <Confirm prompt={prompt} close={() => ask(null)} />}
    </section>
  )
}
function Tab({ session: s, visible }: { session: Session; visible: boolean }) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const { panes, bars, minimum } = geometry(s.root, size)
  const parent = useRef<HTMLDivElement>(null),
    patch = useSessions((state) => state.patch)
  useLayoutEffect(() => {
    if (!visible) return
    const viewport = parent.current!.parentElement!
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = viewport
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [visible])
  useLayoutEffect(() => {
    if (!visible) return
    const grid = parent.current!
    const viewport = grid.parentElement!
    if (viewport.scrollWidth > viewport.clientWidth || viewport.scrollHeight > viewport.clientHeight)
      grid.querySelector('.pane.focused')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [visible, s.focus, s.zoomed, size])
  return (
    <div className="terminalTab" hidden={!visible} data-zoomed={!!s.zoomed}>
      <div
        ref={parent}
        className="paneGrid"
        style={
          s.zoomed
            ? {}
            : ({
                minWidth: minimum.width,
                minHeight: minimum.height,
                '--pane-max-width': size.width ? size.width + 'px' : '100%',
                '--pane-max-height': size.height ? size.height + 'px' : '100%',
              } as CSSProperties)
        }
      >
        {panes.map((p) => (
          <div
            key={p.id}
            className="paneSlot"
            hidden={!!s.zoomed && s.focus !== p.id}
            style={s.zoomed ? { inset: 0 } : style(p.rect)}
          >
            <Pane session={s} id={p.id} visible={visible && (!s.zoomed || s.focus === p.id)} />
          </div>
        ))}
        {!s.zoomed &&
          bars.map(({ rect, split }) => {
            const x = split.axis === 'x',
              position = style(rect)
            if (x) {
              position.left = rect.left + rect.width * split.ratio + '%'
              position.width = 6
            } else {
              position.top = rect.top + rect.height * split.ratio + '%'
              position.height = 6
            }
            const move = (ratio: number) =>
              patch(s.id, (current) => ({ root: updateRatio(current.root, split.id, ratio) }))
            return (
              <div
                key={split.id}
                role="separator"
                tabIndex={0}
                aria-label="调整分屏"
                aria-orientation={x ? 'vertical' : 'horizontal'}
                aria-valuenow={Math.round(split.ratio * 100)}
                className={'bar ' + split.axis}
                style={position}
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                  const bounds = parent.current!.getBoundingClientRect()
                  move(
                    x
                      ? (((e.clientX - bounds.left) * 100) / bounds.width - rect.left) / rect.width
                      : (((e.clientY - bounds.top) * 100) / bounds.height - rect.top) / rect.height,
                  )
                }}
                onKeyDown={(e) => {
                  if (e.key === (x ? 'ArrowRight' : 'ArrowDown')) move(split.ratio + 0.03)
                  else if (e.key === (x ? 'ArrowLeft' : 'ArrowUp')) move(split.ratio - 0.03)
                  else return
                  e.preventDefault()
                }}
              />
            )
          })}
      </div>
    </div>
  )
}
export default function Terminals() {
  const sessions = useSessions((s) => s.sessions)
  const page = useWorkspace((s) => s.page)
  return (
    <>
      {Object.values(sessions).map((s) => (
        <Tab key={s.id} session={s} visible={sessionPage(s.id) === page} />
      ))}
    </>
  )
}
