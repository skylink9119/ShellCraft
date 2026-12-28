import { literalAttributes } from '../../utils/literalInput'
import { attachQr } from './qr'
import { cwd } from '../../stores/files'
import { oscPath } from '../../utils/files'
import { targets, register, dispatch, input } from '../../stores/ops'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { SearchAddon } from '@xterm/addon-search'
import type { WebglAddon } from '@xterm/addon-webgl'
import type { LigaturesAddon } from '@xterm/addon-ligatures'
import { needsConfirmation } from '../../utils/controls'
import { sameTargets } from '../../utils/route'
import { Channel, invoke } from '@tauri-apps/api/core'
import { writeText, readText } from '@tauri-apps/plugin-clipboard-manager'
import { openUrl } from '@tauri-apps/plugin-opener'
import { call, failure, fallbackOS } from '../../utils/ipc'
import { usePreferences, useWorkspace } from '../../stores/workspace'
import { useLook, options } from '../../themes/terminal'
import { match } from '../../utils/shortcuts'
import '@xterm/xterm/css/xterm.css'

export interface Callbacks {
  selection: (v: boolean) => void
  copied: (v: boolean) => void
  status: (error?: string) => void
  search: () => void
  renderer: (r: string) => void
  confirm: (text: string, accept: () => void, link?: boolean) => void
}
export function attach(element: HTMLDivElement, sessionId: string, leaf: string, cb: Callbacks) {
  const terminal = new Terminal({
    ...options(useLook.getState()),
    allowProposedApi: true,
    disableStdin: true,
    allowTransparency: false,
  })
  const search = new SearchAddon(),
    fit = new FitAddon()
  terminal.loadAddon(fit)
  terminal.loadAddon(search)
  terminal.loadAddon(new Unicode11Addon())
  terminal.unicode.activeVersion = '11'
  const warn = (text: string) => useWorkspace.getState().write('PTY', text, true)
  terminal.loadAddon(
    new WebLinksAddon((e, url) => {
      e.preventDefault()
      if (/^https?:\/\//i.test(url))
        cb.confirm(url, () => void openUrl(url).catch(() => warn('无法打开链接')), true)
    }),
  )
  terminal.parser.registerOscHandler(7, (value) => {
    const path = oscPath(value)
    if (path && path.length <= 4096) cwd(sessionId, leaf, path)
    return true
  })
  terminal.open(element)
  for (const [name, value] of Object.entries(literalAttributes))
    terminal.textarea?.setAttribute(name, value)
  const detachQr = attachQr(terminal)
  const os = useWorkspace.getState().env?.os ?? fallbackOS
  let paneId = '',
    dead = false,
    ended = false,
    ack = 0,
    frame = 0,
    resizeTimer = 0,
    renderId = 0
  let gl: WebglAddon | undefined, lig: LigaturesAddon | undefined
  function resize() {
    if (dead) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (!dead && element.clientWidth > 25 && element.clientHeight > 25) fit.fit()
    })
  }
  function fallback() {
    const old = gl
    gl = undefined
    try {
      old?.dispose()
    } catch {
      /* Context may already be gone. */
    }
    if (!dead) {
      cb.renderer('DOM')
      resize()
    }
  }
  async function renderer() {
    const id = ++renderId
    fallback()
    lig?.dispose()
    lig = undefined
    const look = useLook.getState()
    try {
      if (look.ligatures) {
        const { LigaturesAddon } = await import('@xterm/addon-ligatures')
        if (dead || id !== renderId) return
        lig = new LigaturesAddon()
        terminal.loadAddon(lig)
      }
      if (look.webgl) {
        const { WebglAddon } = await import('@xterm/addon-webgl')
        if (dead || id !== renderId) return
        gl = new WebglAddon()
        const addon = gl
        gl.onContextLoss(() => {
          if (gl === addon) fallback()
        })
        terminal.loadAddon(gl)
        cb.renderer('WebGL')
      }
    } catch {
      if (!dead && id === renderId) fallback()
    } finally {
      if (id === renderId) resize()
    }
  }
  terminal.onResize(({ cols, rows }) => {
    if (!paneId || ended) return
    clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(() => {
      if (!paneId || dead || ended) return
      void call('pty_resize', { paneId, cols, rows }).catch((e) => {
        if (e === 'CLOSED') finish('连接已关闭')
      })
    }, 90)
  })
  const lookOff = useLook.subscribe((next, prev) => {
    terminal.options = options(next)
    if (next.webgl !== prev.webgl || next.ligatures !== prev.ligatures || next.font !== prev.font)
      void renderer()
    resize()
  })
  const observer = new ResizeObserver(resize)
  observer.observe(element)
  // Display scale changes and font swaps may change cells without resizing the host.
  window.addEventListener('resize', resize)
  document.fonts.addEventListener('loadingdone', resize)
  const encoder = new TextEncoder()
  let pending = Promise.resolve()
  function send(bytes: Uint8Array) {
    if (dead || ended || !paneId) return
    pending = pending
      .then(async () => {
        for (let i = 0; i < bytes.length && !dead && !ended; i += 32768) {
          await invoke<void>('pty_write', bytes.slice(i, i + 32768), {
            headers: { 'x-pane-id': paneId },
          })
        }
      })
      .catch((e) => finish(failure(e)))
  }
  let unregister: (() => void) | undefined
  let pasting = false
  terminal.onData((text) =>
    pasting ? send(encoder.encode(text)) : input(leaf, text, encoder.encode(text)),
  )
  terminal.onBinary((text) => send(Uint8Array.from(text, (c) => c.charCodeAt(0))))
  let timer = 0,
    revision = 0
  async function copy() {
    const text = terminal.getSelection()
    if (!text) return
    clearTimeout(timer)
    const current = revision
    try {
      await writeText(text)
      if (!dead && current === revision) cb.copied(true)
    } catch {
      if (!dead && current === revision) cb.copied(false)
      warn('无法写入剪贴板')
    }
  }
  terminal.onSelectionChange(() => {
    revision++
    cb.copied(false)
    cb.selection(terminal.hasSelection())
    clearTimeout(timer)
    if (terminal.hasSelection() && usePreferences.getState().selectCopy)
      timer = window.setTimeout(() => {
        if (usePreferences.getState().selectCopy && element.offsetWidth) void copy()
      }, 140)
  })
  function paste(text: string, ids = targets()) {
    if (dead || ended || !text || !paneId) return
    if (!ids.includes(leaf) || !sameTargets(ids, targets())) {
      warn('粘贴目标已改变，已取消')
      return
    }
    const put = () => {
      if (!dead && !ended && !dispatch(ids, text)) warn('粘贴目标已改变，已取消')
    }
    if (needsConfirmation(text)) cb.confirm(text, put)
    else put()
  }
  function pasteClipboard() {
    if (dead || ended || !paneId) return
    const ids = targets()
    void readText()
      .then((text) => paste(text, ids))
      .catch(() => warn('无法读取剪贴板'))
  }
  function blockPaste(e: ClipboardEvent) {
    e.preventDefault()
    e.stopImmediatePropagation()
    const text = e.clipboardData?.getData('text/plain')
    if (text != null) paste(text)
    else pasteClipboard()
  }
  function context(e: MouseEvent) {
    if (terminal.hasSelection()) {
      e.preventDefault()
      cb.selection(true)
      return
    }
    if (usePreferences.getState().rightPaste) {
      e.preventDefault()
      e.stopImmediatePropagation()
      pasteClipboard()
    }
  }
  element.addEventListener('paste', blockPaste, true)
  element.addEventListener('contextmenu', context, true)
  terminal.attachCustomKeyEventHandler((e) => {
    if (e.defaultPrevented) return false
    if (e.isComposing) return true
    const ctrlClipboard =
      e.ctrlKey && usePreferences.getState().ctrlClipboard
        ? { hasSelection: terminal.hasSelection() }
        : undefined
    const action = match(os, e, true, ctrlClipboard)
    const find =
      e.key?.toLowerCase() === 'f' &&
      (os === 'macos' ? e.metaKey && !e.ctrlKey : e.ctrlKey && e.shiftKey) &&
      !e.altKey
    if (find || action === 'copy' || action === 'paste') {
      e.preventDefault()
      if (e.type === 'keydown' && !e.repeat) {
        if (find) cb.search()
        else if (action === 'copy') copy()
        else pasteClipboard()
      }
      return false
    }
    return !action
  })
  function finish(error: string) {
    if (dead || ended) return
    ended = true
    unregister?.()
    terminal.options.disableStdin = true
    cb.status(error)
  }
  function acknowledge() {
    if (!paneId || dead || ended || ack < 65536) return
    const bytes = ack
    ack = 0
    void call('pty_ack', { paneId, bytes }).catch(() => finish('终端数据通道已关闭'))
  }
  const output = new Channel<ArrayBuffer>()
  output.onmessage = (buffer) => {
    if (dead || ended) return
    if (!buffer.byteLength) {
      finish('终端已断开')
      return
    }
    terminal.write(new Uint8Array(buffer), () => {
      ack += buffer.byteLength
      acknowledge()
    })
  }
  // Defer the request so a StrictMode mount/cleanup never opens a second remote shell.
  queueMicrotask(async () => {
    if (dead) return
    try {
      if (element.clientWidth > 25 && element.clientHeight > 25) fit.fit()
      void renderer()
      const { cols, rows } = terminal
      paneId = await call('pty_open', { sessionId, output, cols, rows })
      if (dead) {
        void call('pty_close', { paneId }).catch(() => {})
        return
      }
      if (ended) return
      terminal.options.disableStdin = false
      unregister = register(leaf, {
        history: (n) => {
          const b = terminal.buffer.active
          const end = Math.min(b.length, b.baseY + b.cursorY + 1),
            lines: string[] = []
          for (let i = Math.max(0, end - Math.min(100, n)); i < end; i++) {
            const line = b.getLine(i)
            if (line?.isWrapped && lines.length) lines[lines.length - 1] += line.translateToString(true)
            else lines.push(line?.translateToString(true) ?? '')
          }
          return lines.join('\n')
        },
        send,
        focus: () => terminal.focus(),
        paste: (text) => {
          pasting = true
          try {
            terminal.paste(text)
          } finally {
            pasting = false
          }
        },
      })
      cb.status()
      acknowledge()
      if (cols !== terminal.cols || rows !== terminal.rows)
        await call('pty_resize', { paneId, cols: terminal.cols, rows: terminal.rows })
    } catch (e) {
      finish(failure(e))
    }
  })
  return {
    terminal,
    search,
    copy,
    pasteClipboard,
    dispose() {
      dead = true
      unregister?.()
      lookOff()
      observer.disconnect()
      window.removeEventListener('resize', resize)
      document.fonts.removeEventListener('loadingdone', resize)
      cancelAnimationFrame(frame)
      clearTimeout(resizeTimer)
      clearTimeout(timer)
      element.removeEventListener('paste', blockPaste, true)
      element.removeEventListener('contextmenu', context, true)
      if (paneId) void call('pty_close', { paneId }).catch(() => {})
      detachQr?.()
      terminal.dispose()
    },
  }
}
