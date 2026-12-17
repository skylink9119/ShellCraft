import { literalInput } from '../../utils/literalInput'
import { DrawerTabs } from '../ops/Shared'
import { Forwards } from './Forwards'
import { AIPanel } from '../ai/Assistant'
import { openAI } from '../../stores/ai'
import { call } from '../../utils/ipc'
import type { Advice } from '../../types/ai'
import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronsRight, Plus, Radio, Search, Pencil, X, Trash2, TriangleAlert } from 'lucide-react'
import { useSessions, uuid } from '../../stores/sessions'
import { usePreferences } from '../../stores/workspace'
import {
  active,
  broadcast,
  describe,
  dispatch,
  insert,
  openDialog,
  stop,
  useOps,
  useSnippets,
} from '../../stores/ops'
import { type Snippet, fields, expand } from '../../utils/snippets'
import { fuzzy } from '../../utils/layout'
import { Modal, Resize } from './Shared'
import { Tool } from '../Chrome'
const close = () => openDialog(null)
export function BroadcastBar() {
  const ids = useOps((s) => s.broadcast)
  useSessions((s) => s.sessions)
  if (!ids.length) return null
  const label = describe(ids)
  return (
    <div role="alert" className="broadcast">
      <Radio />
      <b>广播中 · {ids.length} 个终端</b>
      <span title={label}>{label}</span>
      <strong>请勿输入密码</strong>
      <button onClick={stop}>
        <X />
        停止广播
      </button>
    </div>
  )
}
function BroadcastPicker() {
  const sessions = Object.values(useSessions((s) => s.sessions))
  const current = active()
  const [selected, choose] = useState([current?.id])
  const [error, setError] = useState('')
  const options = sessions
    .map((s) => ({ s, ids: Object.keys(s.states).filter((id) => s.states[id] === 'ready') }))
    .filter((row) => row.ids.length)
  const ids = options.flatMap(({ s, ids }) => (selected.includes(s.id) ? ids : []))
  return (
    <Modal close={close}>
      <h2>广播输入</h2>
      <p>默认包含当前标签的全部就绪分屏。勾选其他标签可一并发送。</p>
      {options.map(({ s, ids }) => (
        <label key={s.id} className="check target">
          <input
            type="checkbox"
            disabled={current === s}
            checked={selected.includes(s.id)}
            onChange={(e) =>
              choose(e.target.checked ? [...selected, s.id] : selected.filter((v) => v !== s.id))
            }
          />
          <span className="grow">
            {s.profile.name} · {s.profile.user}@{s.profile.host}:{s.profile.port}
          </span>
          <b>{ids.length} 屏</b>
        </label>
      ))}
      <p className="attention">
        <TriangleAlert />
        按键、粘贴、控制信号和快捷命令都会发往所选终端。请先检查各终端的当前提示符，避免输入敏感信息。
      </p>
      {ids.length < 2 && <p>请先打开至少两个终端。</p>}
      {error && <p className="attention">{error}</p>}
      <div className="actions">
        <button autoFocus className="plain" onClick={close}>
          取消
        </button>
        <button
          className="warnBtn"
          disabled={ids.length < 2}
          onClick={() => {
            if (!broadcast(ids)) setError('终端状态已变化，请重新选择')
          }}
        >
          向 {ids.length} 个终端广播
        </button>
      </div>
    </Modal>
  )
}
function Edit({ item }: { item: Snippet }) {
  const items = useSnippets((s) => s.items)
  const [draft, set] = useState(item),
    [deleting, remove] = useState(false),
    [error, fail] = useState('')
  function save() {
    try {
      fields(draft.command)
      const group = draft.group.trim(),
        name = draft.name.trim()
      if (!name || !group) throw Error('请填写分组和名称')
      if (items.some((i) => i.id !== item.id && i.group === group && i.name === name))
        throw Error('分组中已有同名命令')
      const next = { ...draft, group, name, id: item.id || uuid() }
      useSnippets.setState({
        items: item.id ? items.map((i) => (i.id === item.id ? next : i)) : [...items, next],
      })
      close()
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <Modal close={close}>
      <h2>{item.id ? '编辑' : '新建'}快捷命令</h2>
      <div className="pair">
        <label>
          分组
          <input
            {...literalInput}
            list="snippet-groups"
            maxLength={40}
            value={draft.group}
            onChange={(e) => set({ ...draft, group: e.target.value })}
          />
          <datalist id="snippet-groups">
            {[...new Set(items.map((i) => i.group))].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </datalist>
        </label>
        <label>
          名称
          <input
            {...literalInput}
            autoFocus
            maxLength={80}
            value={draft.name}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
        </label>
      </div>
      <label>
        单行命令
        <input
          {...literalInput}
          className="mono"
          placeholder="journalctl -u {{service}} -n {{lines}}"
          maxLength={4096}
          value={draft.command}
          onChange={(e) => set({ ...draft, command: e.target.value })}
        />
      </label>
      <p>
        用 {'{{name}}'}{' '}
        表示独立参数。模板以明文保存在本机，请勿写入密码或密钥。运行时参数不会保存在模板中。
      </p>
      {error && <p className="attention">{error}</p>}
      <div className="actions">
        {item.id && (
          <button
            className="plain"
            onClick={() => {
              if (!deleting) return remove(true)
              useSnippets.setState({ items: items.filter((i) => i.id !== item.id) })
              close()
            }}
          >
            <Trash2 />
            {deleting ? '确认删除？' : '删除'}
          </button>
        )}
        <div className="grow" />
        <button className="plain" onClick={close}>
          取消
        </button>
        <button className="primary" onClick={save}>
          保存
        </button>
      </div>
    </Modal>
  )
}
function Insert({ item, targets }: { item: Snippet; targets: string[] }) {
  const [values, set] = useState<Record<string, string>>({}),
    [changed, fail] = useState(false)
  let preview = '',
    error = '',
    names: string[] = []
  try {
    names = fields(item.command)
    preview = expand(item.command, values)
  } catch (e) {
    error = (e as Error).message
  }
  const [warning, warn] = useState<Advice | null>(null),
    [checking, check] = useState(false)
  const revision = useRef(0)
  useLayoutEffect(
    () => () => {
      revision.current++
    },
    [preview, targets],
  )
  async function execute() {
    const current = revision.current
    check(true)
    try {
      const reviewed = await call('ai_review', { code: preview })
      if (current !== revision.current) return
      if (reviewed.reasons.length) warn(reviewed)
      else send(true)
    } catch {
      fail(true)
    } finally {
      check(false)
    }
  }
  function send(run: boolean) {
    if (!preview || !dispatch(targets, preview, run)) return fail(true)
    close()
  }
  if (warning)
    return (
      <Modal key="risk" close={() => warn(null)}>
        <h2>确认执行高风险命令？</h2>
        <p>{describe(targets)}</p>
        <pre>{warning.code}</pre>
        <div className="riskText">{warning.reasons.join('。')}</div>
        <div className="actions">
          <button className="plain" autoFocus onClick={() => warn(null)}>
            返回
          </button>
          <button
            className="danger"
            disabled={warning.blocked || changed || warning.code !== preview}
            onClick={() => send(true)}
          >
            确认执行
          </button>
        </div>
      </Modal>
    )
  const disabled = !preview || !targets.length || changed || checking
  return (
    <Modal close={close}>
      <h2>{item.name}</h2>
      <p className={targets.length > 1 ? 'attention' : ''}>
        {targets.length > 1 ? '广播至 ' + targets.length + ' 个终端 · ' : ''}
        {describe(targets) || '请先连接并聚焦终端'}
      </p>
      {names.map((key, i) => (
        <label key={key}>
          {key}
          <input
            {...literalInput}
            autoFocus={i === 0}
            autoComplete="off"
            maxLength={1024}
            value={Object.hasOwn(values, key) ? values[key] : ''}
            onChange={(e) => set({ ...values, [key]: e.target.value })}
          />
        </label>
      ))}
      <pre>{preview || item.command}</pre>
      <p>
        {changed
          ? '目标已改变，已取消发送。请重新打开。'
          : error || '命令将追加到当前输入行。请核对提示符和已有内容，直接执行会发送回车。'}
      </p>
      <div className="actions">
        <button className="plain" onClick={close}>
          取消
        </button>
        <button className="plain" disabled={disabled} onClick={() => void execute()}>
          直接执行
        </button>
        <button className="primary" disabled={disabled} onClick={() => send(false)}>
          填入终端
        </button>
      </div>
    </Modal>
  )
}
export function OpsDialog() {
  const d = useOps((s) => s.dialog)
  if (!d) return null
  if (d.kind === 'forwards') return <Forwards />
  if (d.kind === 'broadcast') return <BroadcastPicker />
  return d.kind === 'edit' ? <Edit item={d.item} /> : <Insert item={d.item} targets={d.targets} />
}
export function Snippets({ max }: { max: number }) {
  const prefs = usePreferences()
  const [query, search] = useState('')
  const items = useSnippets((s) => s.items).filter((i) =>
    fuzzy([i.name, i.command, i.group].join(' '), query),
  )
  if (!prefs.snippets) return null
  if (prefs.aiPanel) return <AIPanel max={max} />
  const size = Math.max(212, Math.min(max, prefs.rightWidth))
  return (
    <section className="snips" style={{ width: size }}>
      <Resize axis="rightWidth" min={212} max={max} size={size} />
      <div className="opsHead">
        <DrawerTabs ai={false} onSwitch={openAI} />
        <div className="grow" />
        <Tool
          name="新建快捷命令"
          onClick={() =>
            openDialog({ kind: 'edit', item: { id: '', name: '', group: '我的命令', command: '' } })
          }
        >
          <Plus />
        </Tool>
        <Tool name="折叠快捷命令" onClick={() => prefs.set({ snippets: false })}>
          <ChevronsRight />
        </Tool>
      </div>
      <label className="opsFind">
        <Search />
        <input
          {...literalInput}
          placeholder="搜索名称、分组或命令"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="snippetGroups">
        {[...new Set(items.map((i) => i.group))].map((group) => (
          <details key={group} open>
            <summary>{group}</summary>
            {items
              .filter((i) => i.group === group)
              .map((i) => (
                <div key={i.id} className="snippet">
                  <button title={i.command} onClick={() => insert(i)}>
                    <b>{i.name}</b>
                    <code>{i.command}</code>
                  </button>
                  <Tool name={'编辑 ' + i.name} onClick={() => openDialog({ kind: 'edit', item: i })}>
                    <Pencil />
                  </Tool>
                </div>
              ))}
          </details>
        ))}
        {!items.length && <p>{query ? '没有匹配的命令' : '点击 + 添加命令'}</p>}
      </div>
    </section>
  )
}
