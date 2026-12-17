import { literalInput } from '../../utils/literalInput'
import { useState, useRef } from 'react'
import { Plus, Trash2, Check, Square, X, PlugZap } from 'lucide-react'
import { Modal } from '../ops/Shared'
import { Tool } from '../Chrome'
import {
  ai,
  ask,
  cancelAI,
  configure,
  selected,
  showSettings,
  useAI,
  running,
  patch,
} from '../../stores/ai'
import { provider, kinds } from '../../utils/ai'
import type { Provider, Kind } from '../../types/ai'
import { failure } from '../../utils/ipc'

export function Settings() {
  const providers = useAI((v) => v.providers)
  const [draft, set] = useState<Provider>(selected() ?? provider()),
    key = useRef<HTMLInputElement>(null),
    [success, notify] = useState(''),
    [clear, remove] = useState(false),
    [deleting, confirm] = useState(false),
    [error, fail] = useState(''),
    [saving, save] = useState(false),
    [dirty, change] = useState(!draft.id)
  const test = useAI((s) => s.chats.test?.messages.at(-1))
  const busy = saving || test?.state === 'busy'
  const blocked = useAI((s) =>
    Object.values(s.chats).some((c) => running(c) && running(c)?.mode !== 'test'),
  )
  function wipe() {
    if (key.current) key.current.value = ''
  }
  function reset(p: Provider) {
    set(p)
    wipe()
    remove(false)
    confirm(false)
    notify('')
    fail('')
    change(!p.id)
    patch('test', { messages: [] })
  }
  function close() {
    if (!saving) {
      wipe()
      cancelAI('test')
      showSettings(false)
    }
  }
  function update(values: Partial<Provider>) {
    notify('')
    fail('')
    change(true)
    set({ ...draft, ...values })
    confirm(false)
  }
  async function commit(del = false) {
    if (busy || blocked) return
    if (del && !deleting) {
      confirm(true)
      return
    }
    save(true)
    notify('')
    fail('')
    try {
      const secret = key.current?.value.trim() || null
      wipe()
      await configure(
        del
          ? { op: 'delete', id: draft.id }
          : {
              op: 'save',
              spec: {
                ...draft,
                baseUrl: draft.baseUrl.trim().replace(/\/+$/, ''),
                model: draft.model.trim(),
              },
              key: secret,
              clear,
            },
      )
      reset(selected() ?? provider())
      if (ai().error) fail(ai().error)
      else notify(del ? '已删除模型服务' : '已保存并选用，可测试连接')
    } catch (e) {
      fail(failure(e))
      if (e === 'SECRET_CLEANUP') void configure({ op: 'list' }).catch(() => {})
    } finally {
      save(false)
      wipe()
    }
  }
  return (
    <Modal close={close}>
      <div className="dialogHead">
        <PlugZap />
        <h2>模型服务</h2>
        <div className="grow" />
        <Tool name="关闭模型设置" onClick={close}>
          <X />
        </Tool>
      </div>
      <div className="services">
        {providers.map((p) => (
          <button
            key={p.id}
            disabled={busy}
            className={p.id === draft.id ? 'picked' : ''}
            onClick={() => reset(p)}
          >
            {p.name}
            {p.id === ai().chosen && <Check />}
          </button>
        ))}
        <button disabled={busy} onClick={() => reset(provider())}>
          <Plus />
          添加
        </button>
      </div>
      <fieldset disabled={busy} className="aiFields">
        <div className="pair">
          <label>
            协议
            <select
              value={draft.kind}
              onChange={(e) => {
                const v = provider(e.target.value as Kind)
                update({
                  kind: v.kind,
                  model: v.model,
                  baseUrl: v.baseUrl,
                  name: draft.name === kinds[draft.kind] ? v.name : draft.name,
                  temperature:
                    v.kind === 'anthropic' ? Math.min(1, draft.temperature) : draft.temperature,
                })
                wipe()
              }}
            >
              {Object.entries(kinds).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            显示名称
            <input
              {...literalInput}
              maxLength={64}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
        </div>
        <label>
          Base URL
          <input
            {...literalInput}
            maxLength={1024}
            value={draft.baseUrl}
            onChange={(e) => update({ baseUrl: e.target.value })}
          />
        </label>
        <small>
          {draft.kind === 'openai'
            ? '支持 OpenAI、DeepSeek、通义千问与 vLLM。自动追加 /chat/completions。'
            : draft.kind === 'ollama'
              ? '本机 Ollama 无需密钥。请填写已安装的模型名称。'
              : draft.kind === 'gemini'
                ? '填写到 /v1beta，自动追加模型与流式方法。'
                : '填写到 /v1，自动追加 /messages。'}
        </small>
        <div className="pair modelRow">
          <label>
            模型 ID
            <input
              {...literalInput}
              maxLength={180}
              value={draft.model}
              placeholder="输入服务端模型 ID"
              onChange={(e) => update({ model: e.target.value })}
            />
          </label>
          <label>
            Temperature
            <input
              type="number"
              step="0.1"
              min="0"
              max={draft.kind === 'anthropic' ? 1 : 2}
              value={draft.temperature}
              onChange={(e) => update({ temperature: Number(e.target.value) })}
            />
          </label>
        </div>
        <label>
          API Key
          <input
            {...literalInput}
            type="password"
            autoComplete="new-password"
            maxLength={4096}
            ref={key}
            disabled={clear}
            placeholder={draft.hasKey ? '已加密保存，留空沿用' : '可选 · 由本机凭据服务保存'}
            onChange={() => {
              notify('')
              change(true)
            }}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.systemProxy}
            onChange={(e) => update({ systemProxy: e.target.checked })}
          />
          为远程模型使用系统代理
        </label>
        {draft.hasKey && (
          <label className="check">
            <input
              type="checkbox"
              checked={clear}
              onChange={(e) => {
                remove(e.target.checked)
                wipe()
                change(true)
              }}
            />
            移除原密钥
          </label>
        )}
        <label>
          系统提示词
          <textarea
            {...literalInput}
            maxLength={4096}
            rows={3}
            value={draft.system}
            placeholder="例如，优先使用只读命令，使用中文回答。此字段保存在本机，请勿写入机密。"
            onChange={(e) => update({ system: e.target.value })}
          />
        </label>
      </fieldset>
      <p>切换或修改当前服务将清空本次对话。测试会请求一次简短回复，可能产生费用。</p>
      {blocked && <p className="attention">有对话仍在生成。请先停止请求再修改配置。</p>}
      {success && (
        <p role="status" className="good serviceNotice">
          {success}
        </p>
      )}
      {error && (
        <p role="alert" className="bad serviceNotice">
          {error}
        </p>
      )}
      {test && test.state !== 'busy' && !dirty && (
        <p role="status" className={test.state === 'done' ? 'good' : 'attention'}>
          {test.state === 'done' ? '连接正常 · 已收到模型回复' : test.error}
        </p>
      )}
      <div className="actions">
        {draft.id && (
          <button className="plain" disabled={busy || blocked} onClick={() => void commit(true)}>
            <Trash2 />
            {deleting ? '确认删除' : '删除'}
          </button>
        )}
        <div className="grow" />
        {test?.state === 'busy' ? (
          <button className="plain" onClick={() => cancelAI('test')}>
            <Square />
            停止
          </button>
        ) : (
          <button
            className="plain"
            disabled={dirty || busy || !draft.id}
            onClick={() => {
              notify('')
              fail('')
              void ask(
                'test',
                'test',
                '',
                { os: null, cwd: null, history: null, selection: null },
                '',
                draft,
              )
            }}
          >
            测试连接
          </button>
        )}
        <button
          className="primary"
          disabled={busy || blocked || !draft.model.trim() || !draft.name.trim()}
          onClick={() => void commit()}
        >
          保存并选用
        </button>
      </div>
    </Modal>
  )
}
