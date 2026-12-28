import { literalAttributes } from '../../utils/literalInput'
import { useColorScheme } from '../../themes/appearance'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { basicSetup } from 'codemirror'
import { EditorView } from '@codemirror/view'
import { Compartment, EditorState } from '@codemirror/state'
import { StreamLanguage } from '@codemirror/language'
import { oneDark } from '@codemirror/theme-one-dark'
import { Save, X, FileCode2 } from 'lucide-react'
import type { EditFile } from '../../types/files'
import { language } from '../../utils/files'
import { call, failure } from '../../utils/ipc'
import { Tool, useOS } from '../Chrome'
import { refreshDirectory } from '../../stores/files'

const modes = {
  YAML: async () => (await import('@codemirror/lang-yaml')).yaml(),
  JSON: async () => (await import('@codemirror/lang-json')).json(),
  Shell: async () => StreamLanguage.define((await import('@codemirror/legacy-modes/mode/shell')).shell),
  Nginx: async () => StreamLanguage.define((await import('@codemirror/legacy-modes/mode/nginx')).nginx),
  INI: async () =>
    StreamLanguage.define((await import('@codemirror/legacy-modes/mode/properties')).properties),
  Dockerfile: async () =>
    StreamLanguage.define((await import('@codemirror/legacy-modes/mode/dockerfile')).dockerFile),
  Python: async () => (await import('@codemirror/lang-python')).python(),
  JavaScript: async () => (await import('@codemirror/lang-javascript')).javascript({ jsx: true }),
  TypeScript: async () =>
    (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true }),
  纯文本: async () => [],
}
type Mode = keyof typeof modes
export default function Editor({ id, path, close }: { id: string; path: string; close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null),
    host = useRef<HTMLDivElement>(null),
    view = useRef<EditorView | null>(null)
  const original = useRef<EditFile | null>(null),
    syntax = useRef(new Compartment())
  const [mode, choose] = useState(language(path) as Mode)
  const [loading, load] = useState(true),
    [busy, lock] = useState(false),
    [changed, dirty] = useState(false),
    [leaving, ask] = useState(false),
    [message, say] = useState('')
  const modeSeq = useRef(0)
  const light = useColorScheme() === 'light'
  const lightRef = useRef(light)
  const colors = useRef(new Compartment())
  const mac = useOS() === 'macos'
  useEffect(() => {
    const el = modal.current!
    el.showModal()
    let live = true
    queueMicrotask(async () => {
      if (!live) return
      try {
        const [doc, extension] = await Promise.all([
          call('file_read', { sessionId: id, path }),
          modes[mode](),
        ])
        if (!live) return
        original.current = doc
        view.current = new EditorView({
          parent: host.current!,
          doc: doc.text,
          extensions: [
            basicSetup,
            EditorView.contentAttributes.of(literalAttributes),
            colors.current.of(lightRef.current ? [] : oneDark),
            EditorState.readOnly.of(!doc.atomic),
            EditorView.editable.of(doc.atomic),
            syntax.current.of(extension),
            EditorView.updateListener.of((update) => {
              if (update.docChanged) {
                dirty(true)
                say('')
                ask(false)
              }
            }),
          ],
        })
        view.current.focus()
        if (!doc.atomic) say(failure('ATOMIC_REQUIRED'))
      } catch (e) {
        if (live) say(failure(e))
      } finally {
        if (live) load(false)
      }
    })
    return () => {
      live = false
      view.current?.destroy()
      view.current = null
      el.close()
    }
  }, [id, path])
  useLayoutEffect(() => {
    lightRef.current = light
    const editor = view.current
    if (editor && !loading)
      editor.dispatch({ effects: colors.current.reconfigure(light ? [] : oneDark) })
  }, [light, loading])
  async function save() {
    const doc = original.current,
      v = view.current
    if (!v || !doc?.atomic || busy || !changed) return
    lock(true)
    say('')
    ask(false)
    const snapshot = v.state.doc
    try {
      const text = snapshot.toString()
      doc.revision = await call('file_save', { sessionId: id, path, text, revision: doc.revision })
      doc.text = text
      dirty(!v.state.doc.eq(snapshot))
      if (v.state.doc.eq(snapshot)) say('保存成功')
      refreshDirectory(id, path.slice(0, path.lastIndexOf('/')) || '/')
    } catch (e) {
      say(failure(e))
    } finally {
      lock(false)
    }
  }
  function exit() {
    if (!busy) {
      if (changed) ask(true)
      else close()
    }
  }
  return (
    <dialog
      className="sessionDialog codeDialog"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault()
        exit()
      }}
      onKeyDownCapture={(e) => {
        if ((mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
          e.preventDefault()
          e.stopPropagation()
          void save()
        }
      }}
    >
      <div className="fileHead">
        <FileCode2 />
        <b className="truncate" title={path}>
          {path}
        </b>
        {changed && <span className="dirty">●</span>}
        <div className="grow" />
        <button className="plain" disabled={!changed || busy} onClick={() => void save()}>
          <Save />
          {busy ? '保存中' : '保存'} {mac ? '⌘S' : 'Ctrl+S'}
        </button>
        <Tool name="关闭编辑器" disabled={busy} onClick={exit}>
          <X />
        </Tool>
      </div>
      {leaving && (
        <div className="discard">
          有未保存的修改
          <div className="grow" />
          <button className="plain" onClick={() => ask(false)}>
            继续编辑
          </button>
          <button className="danger" onClick={close}>
            放弃修改
          </button>
        </div>
      )}
      <div className="editorHost" ref={host} />
      <div className="editorInfo">
        <select
          disabled={loading}
          aria-label="语言模式"
          value={mode}
          onChange={async (e) => {
            const m = e.target.value as Mode
            choose(m)
            const seq = ++modeSeq.current
            try {
              const extension = await modes[m]()
              if (seq === modeSeq.current)
                view.current?.dispatch({ effects: syntax.current.reconfigure(extension) })
            } catch {
              say('无法加载语言支持')
            }
          }}
        >
          {Object.keys(modes).map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        {original.current && (
          <span>
            UTF-8{original.current.bom ? ' BOM' : ''} · {original.current.endings}
          </span>
        )}
        <div className="grow" />
        <span
          role="status"
          data-level={
            loading || !message
              ? 'idle'
              : message === '保存成功'
                ? 'ok'
                : message === failure('ATOMIC_REQUIRED')
                  ? 'warn'
                  : 'danger'
          }
        >
          {loading ? '正在读取…' : message}
        </span>
      </div>
    </dialog>
  )
}
