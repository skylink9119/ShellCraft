import { literalInput } from '../../utils/literalInput'
import { DrawerTabs } from '../ops/Shared'
import { sessionIdOf } from '../../utils/page'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronsRight,
  Copy,
  CornerDownLeft,
  History,
  LoaderCircle,
  MessageSquarePlus,
  PanelRightOpen,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  TriangleAlert,
  X,
} from 'lucide-react'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { Tool, Keys } from '../Chrome'
import { Resize } from '../ops/Shared'
import { openDialog, recent, useOps } from '../../stores/ops'
import { active as sessionNow } from '../../stores/ops'
import { usePreferences, useWorkspace } from '../../stores/workspace'
import { useSessions } from '../../stores/sessions'
import { useFiles } from '../../stores/files'
import { useMonitor } from '../../stores/monitor'
import {
  useAI,
  choose,
  ask,
  showSettings,
  openAI,
  fillAI,
  patch,
  running,
  cancelAI,
  resetChat,
  showInline,
} from '../../stores/ai'
import type { Answer, Advice } from '../../types/ai'
import type { Session } from '../../types/session'
import { safeLine, explainLocally } from '../../utils/ai'
import { Settings } from './Settings'

const hide = () => useAI.setState({ inline: '' })
type FollowUp = { explain: (code: string) => void }
function Card({
  card,
  leaf,
  inline,
  missing,
  explain,
}: { card: Advice; leaf: string; inline: boolean; missing: boolean } & FollowUp) {
  const help = missing && !card.blocked ? explainLocally(card.code) : undefined
  const [copied, copy] = useState(false),
    [error, fail] = useState(''),
    [index, line] = useState(0)
  const lines = card.code.split('\n')
  const value = lines[index] ?? ''
  const broadcast = useOps((s) => !!s.broadcast.length)
  const danger = card.reasons.length > 0
  const allowed = !card.blocked && safeLine(value)
  return (
    <div className={'aiCard ' + (danger ? 'aiDanger' : '')}>
      <div className="cardTitle">
        {danger ? (
          <>
            <TriangleAlert />
            高风险 · 请核对
          </>
        ) : (
          <>
            <CornerDownLeft />
            命令建议
          </>
        )}
        <div className="grow" />
        <span>{lines.length} 行</span>
      </div>
      <pre>{card.code}</pre>
      {help && (
        <div className="commandHelp">
          <b>本地说明</b>
          {help}
        </div>
      )}
      {danger && <div className="riskText">{card.reasons.join('。')}</div>}
      {lines.length > 1 && (
        <label className="linePicker">
          逐行操作
          <select value={index} onChange={(e) => line(Number(e.target.value))}>
            {lines.map((l, i) => (
              <option key={i} value={i}>
                {i + 1} · {l.slice(0, 64)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="aiButtons">
        <button
          disabled={!allowed || broadcast}
          onClick={() => {
            if (fillAI(leaf, value)) {
              if (inline) hide()
              fail('')
            } else fail('原分屏已关闭或焦点已改变，请切回原分屏。')
          }}
        >
          <CornerDownLeft />
          {lines.length > 1 ? '填入此行' : '填入'}
        </button>
        <button
          disabled={card.blocked}
          onClick={() =>
            void writeText(card.code).then(
              () => copy(true),
              () => fail('复制失败'),
            )
          }
        >
          {copied ? <Check /> : <Copy />}
          {copied ? '已复制' : '复制'}
        </button>
        <button
          disabled={!allowed}
          onClick={() => {
            if (inline) hide()
            openDialog({
              kind: 'edit',
              item: { id: '', name: value.trim().slice(0, 32), group: 'AI 收藏', command: value },
            })
          }}
        >
          <BookmarkPlus />
          收藏
        </button>
        {missing && !help && !card.blocked && (
          <button title="将解释请求放入输入框" onClick={() => explain(card.code)}>
            追问说明
          </button>
        )}
      </div>
      {(broadcast || error) && <small>{broadcast ? '请先停止广播再填入。' : error}</small>}
    </div>
  )
}
function Reply({ answer: a, inline = false, explain }: { answer: Answer; inline?: boolean } & FollowUp) {
  let text = a.text
  if (a.state === 'done') {
    for (const card of a.cards) {
      const fence = /```[^\n]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g
      text = text.replace(fence, (whole, code: string) =>
        code.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '') === card.code ? '' : whole,
      )
      if (text.trim() === card.code) text = ''
    }
  }
  return (
    <div className="turn">
      <div className="question">{a.prompt}</div>
      <div className="scope">{a.scope}</div>
      <div className="modelLabel">
        <Sparkles />
        <span className="truncate">{a.model}</span>
        {a.state === 'busy' && <LoaderCircle className="rotating" />}
      </div>
      {text.trim() && <div className="aiText">{text.trim()}</div>}
      {a.state === 'done' &&
        a.cards.map((card, i) => (
          <Card
            key={i}
            card={card}
            leaf={a.leaf}
            inline={inline}
            missing={!text.trim()}
            explain={explain}
          />
        ))}
      {a.error && (
        <div role="status" className="aiError">
          {a.error}
        </div>
      )}
    </div>
  )
}
function Picker() {
  const { providers, chosen, chats } = useAI()
  const busy = Object.values(chats).some((c) => running(c))
  return (
    <div className="providerLine">
      <select
        disabled={busy || !providers.length}
        aria-label="当前模型"
        value={chosen}
        onChange={(e) => choose(e.target.value)}
      >
        {!providers.length && <option>尚未配置模型</option>}
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.model}
          </option>
        ))}
      </select>
      <Tool
        name="配置模型服务"
        onClick={() => {
          hide()
          showSettings()
        }}
      >
        <Settings2 />
      </Tool>
    </div>
  )
}
function Chat({ s, inline = false }: { s: Session; inline?: boolean }) {
  const id = s.id,
    leaf = s.focus
  const [os, toggleOS] = useState(true),
    [cwd, toggleDir] = useState(false),
    [lines, count] = useState(0),
    [options, settings] = useState(false),
    [local, setLocal] = useState('')
  const c = useAI((v) => v.chats[id]),
    provider = useAI((v) => v.providers.find((p) => p.id === v.chosen))
  const stats = useMonitor((v) => v.tracks[id]?.stats)
  const name = [stats?.os, stats?.kernel].filter(Boolean).join(' · ')
  const dir = useFiles((v) => v.panels[id]?.cwd[leaf]) ?? ''
  const draft = inline ? null : c?.draft
  const value = inline ? local : (c?.input ?? '')
  const set = (input: string) => (inline ? setLocal(input) : patch(id, { input }))
  const mode = inline ? 'inline' : (draft?.mode ?? 'chat')
  const answers = inline ? (c?.inline ? [c.inline] : []) : (c?.messages ?? [])
  const active = running(c)
  const messages = useRef<HTMLDivElement>(null)
  const scroll = useRef(true)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (scroll.current && messages.current) messages.current.scrollTop = messages.current.scrollHeight
  }, [c?.messages, c?.inline])
  useEffect(() => {
    if (draft || inline) input.current?.focus()
  }, [draft, inline])
  useEffect(() => {
    toggleDir(false)
    count(0)
  }, [leaf, provider?.id])
  const scope =
    [
      os && name ? '系统信息' : '',
      cwd && dir ? '当前目录' : '',
      lines ? '最近 ' + lines + ' 行' : '',
      draft ? '选区 ' + draft.selection.length + ' 字符' : '',
      !inline && c?.messages.length ? '本轮对话上下文' : '',
    ]
      .filter(Boolean)
      .join(' · ') || '仅问题'
  const wrong = draft && draft.leaf !== leaf
  function explain(code: string) {
    if (inline) hide()
    patch(id, {
      draft: { mode: 'explain', selection: code, leaf },
      input: [c?.input?.trim(), '请解释所选命令的用途、各参数及可能影响。'].filter(Boolean).join('\n'),
    })
    openAI()
  }
  function submit() {
    if (active || !provider || wrong || !value.trim()) return
    scroll.current = true
    void ask(
      id,
      mode,
      value.trim(),
      {
        os: os && name ? name : null,
        cwd: cwd && dir ? dir : null,
        history: lines ? recent(leaf, lines) : null,
        selection: draft?.selection ?? null,
      },
      scope,
      provider,
    )
    setLocal('')
    count(0)
    toggleDir(false)
    settings(false)
  }
  return (
    <>
      {!inline && (
        <div className="chatHeader">
          <Picker />
          <Tool name="清空本次对话" disabled={!!active} onClick={() => resetChat(id)}>
            <MessageSquarePlus />
          </Tool>
        </div>
      )}
      <div
        className="messages"
        ref={messages}
        onScroll={(e) => {
          const el = e.currentTarget
          scroll.current = el.scrollHeight - el.clientHeight - el.scrollTop < 65
        }}
      >
        {!answers.length && !inline && (
          <div className="aiStart">
            <Sparkles />
            <b>排查 {s.profile.name}</b>
            <p>回答只保留在本次会话。可选中终端输出，直接发起解释或排查。</p>
            {['查看磁盘空间和挂载点', '如何确认哪个服务占用 8080 端口？', '检查近期的系统错误日志'].map(
              (v) => (
                <button
                  key={v}
                  onClick={() => {
                    set(v)
                    input.current?.focus()
                  }}
                >
                  {v}
                  <CornerDownLeft />
                </button>
              ),
            )}
            <button onClick={showInline}>
              内联生成命令
              <Keys action="ai" />
            </button>
          </div>
        )}
        {answers.map((a) => (
          <Reply key={a.id} answer={a} inline={inline} explain={explain} />
        ))}
      </div>
      <div className="compose">
        {draft && (
          <div className="selectionBox">
            <div className="flex items-center">
              <b>{draft.mode === 'fix' ? 'AI 排查修复' : 'AI 解释输出'}</b>
              <div className="grow" />
              <Tool name="移除选区" onClick={() => patch(id, { draft: null, input: '' })}>
                <X />
              </Tool>
            </div>
            <pre>{draft.selection}</pre>
            {wrong && <small>请切回原分屏</small>}
          </div>
        )}
        {options && (
          <div className="contextOpts">
            <label>
              <input type="checkbox" checked={os} onChange={(e) => toggleOS(e.target.checked)} />
              系统信息 <span>{name || '暂不可用'}</span>
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!dir}
                checked={cwd && !!dir}
                onChange={(e) => toggleDir(e.target.checked)}
              />
              工作目录 <span>{dir || '等待 OSC 7'}</span>
            </label>
            <label>
              <History />
              终端输出
              <select
                aria-label="附加终端输出"
                value={lines}
                onChange={(e) => count(Number(e.target.value))}
              >
                {[0, 5, 10, 20, 50, 100].map((n) => (
                  <option value={n} key={n}>
                    {n ? '最近 ' + n + ' 行' : '不发送'}
                  </option>
                ))}
              </select>
            </label>
            <small>
              工作目录和终端输出仅附加一次。后续对话可能包含回复中引用的内容。请勿发送密码或私钥。
            </small>
          </div>
        )}
        <button
          className={'scopeButton ' + (lines || draft ? 'sensitive' : '')}
          onClick={() => settings(!options)}
          aria-expanded={options}
        >
          <ShieldCheck />
          <span>发送范围 · {scope}</span>
          <ChevronDown />
        </button>
        <div className="prompt">
          <textarea
            {...literalInput}
            ref={input}
            rows={inline ? 2 : 3}
            value={value}
            maxLength={4096}
            placeholder={inline ? '描述需要的命令…' : '询问当前会话，Shift + Enter 换行'}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="promptBottom">
            <span>{active ? '正在生成…' : '填入不会回车'}</span>
            {active ? (
              <button className="aiSend stopAI" aria-label="停止生成" onClick={() => cancelAI(id)}>
                <Square />
              </button>
            ) : (
              <button
                className="aiSend"
                disabled={!!wrong || !provider || !value.trim()}
                aria-label="发送给模型"
                onClick={submit}
              >
                <ArrowUp />
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
function WorkspaceChat() {
  const page = useWorkspace((v) => v.page)
  const session = useSessions((v) => v.sessions[sessionIdOf(page)])
  const { error, providers } = useAI()
  if (!providers.length || !session)
    return (
      <>
        <Picker />
        <div className="aiStart">
          <Sparkles />
          <b>{providers.length ? '选择一个 SSH 标签' : '连接你的模型'}</b>
          <p>
            {error ||
              (providers.length
                ? '每个 SSH 标签拥有独立的排障对话。'
                : '可使用本机 Ollama 或配置自己的云端 API。只有点击发送才会附加所选上下文。')}
          </p>
          <button className="primary" onClick={() => showSettings()}>
            配置模型服务
          </button>
        </div>
      </>
    )
  return <Chat key={session.id} s={session} />
}
export function AIPanel({ max }: { max: number }) {
  const prefs = usePreferences(),
    size = Math.max(252, Math.min(max, prefs.aiWidth))
  return (
    <section className="snips aiPane" style={{ width: size }}>
      <Resize axis="aiWidth" min={252} max={Math.max(max, 252)} size={size} />
      <div className="opsHead">
        <DrawerTabs ai onSwitch={() => prefs.set({ aiPanel: false })} />
        <div className="grow" />
        <Tool name="折叠 AI 助手" onClick={() => prefs.set({ snippets: false })}>
          <ChevronsRight />
        </Tool>
      </div>
      <WorkspaceChat />
    </section>
  )
}
function Inline({ s }: { s: Session }) {
  const el = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = el.current!,
      rect = document.querySelector('[data-leaf="' + s.focus + '"]')?.getBoundingClientRect()
    if (rect) {
      const width = Math.min(540, window.innerWidth - 30)
      dialog.style.width = width + 'px'
      dialog.style.left =
        Math.max(15, Math.min(window.innerWidth - width - 15, rect.x + (rect.width - width) / 2)) + 'px'
      dialog.style.top = Math.min(rect.y + 38, window.innerHeight * 0.23) + 'px'
    }
    dialog.showModal()
    dialog.querySelector('textarea')?.focus()
    return () => dialog.close()
  }, [s.focus])
  return (
    <dialog className="sessionDialog aiInline" ref={el} onCancel={hide}>
      <div className="opsHead">
        <Sparkles />
        <b>生成命令</b>
        <div className="grow" />
        <Picker />
        <Tool
          name="打开 AI 侧栏"
          onClick={() => {
            hide()
            openAI()
          }}
        >
          <PanelRightOpen />
        </Tool>
        <Tool name="关闭内联助手" onClick={hide}>
          <X />
        </Tool>
      </div>
      <Chat s={s} inline />
    </dialog>
  )
}
export function AIDialogs() {
  const config = useAI((v) => v.config),
    id = useAI((v) => v.inline)
  const s = useSessions((v) => v.sessions[id])
  if (config) return <Settings />
  return s && sessionNow()?.id === s.id ? <Inline s={s} /> : null
}
