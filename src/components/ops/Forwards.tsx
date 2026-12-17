import { literalInput } from '../../utils/literalInput'
import { useEffect, useState } from 'react'
import { ArrowRight, ArrowRightLeft, Plus, Play, Square, X, Trash2, RefreshCw } from 'lucide-react'
import { active, openDialog } from '../../stores/ops'
import { useSessions, uuid } from '../../stores/sessions'
import { call, failure } from '../../utils/ipc'
import type { Forward, ForwardSpec, Session } from '../../types/session'
import { Modal } from './Shared'
import { Tool } from '../Chrome'

const rowKey = (r: Forward) => r.clientId || r.id
const labels = { local: '本地', remote: '远程', dynamic: '动态' }
const hints = {
  local: '本机监听，目标地址由 SSH 服务器访问。',
  remote: '服务器监听，目标地址由本机访问。仅向可信服务器开放本机服务，请核对远端 GatewayPorts 设置。',
  dynamic: '本机提供 SOCKS5 代理，仅支持 TCP CONNECT。本机其他程序也可使用该端口。',
}
function address(host: string, port: number) {
  return (host.includes(':') ? '[' + host + ']' : host) + ':' + port
}
export function Forwards() {
  const sessions = useSessions((s) => s.sessions)
  const initial = active()
  const [chosen, choose] = useState(initial?.id ?? '')
  const [profileId, setProfileId] = useState(initial?.profile.id ?? '')
  const [busy, work] = useState(false)
  const list = Object.values(sessions)
  const exact = sessions[chosen]
  const reconnected = !exact && profileId ? list.find((s) => s.profile.id === profileId) : undefined
  const current = exact ?? reconnected ?? (!chosen ? list[0] : undefined)
  const missing = !current && !!chosen && list.length > 0
  useEffect(() => {
    if (reconnected) choose(reconnected.id)
  }, [reconnected])
  const close = () => openDialog(null)
  return (
    <Modal close={close}>
      <div className="dialogHead">
        <ArrowRightLeft />
        <h2>端口转发</h2>
        <div className="grow" />
        <Tool name="关闭转发管理" onClick={close}>
          <X />
        </Tool>
      </div>
      {current ? (
        <div className="forwards">
          <label>
            SSH 会话
            <select
              disabled={busy}
              value={current.id}
              onChange={(e) => {
                const next = sessions[e.target.value]
                choose(e.target.value)
                setProfileId(next?.profile.id ?? '')
              }}
            >
              {list.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {i + 1} · {s.profile.name}　{s.profile.user}@{s.profile.host}:{s.profile.port}
                  {s.offline ? ' · 已断线' : ''}
                </option>
              ))}
            </select>
          </label>
          <Rules key={current.id} s={current} busy={busy} work={work} />
        </div>
      ) : missing ? (
        <div className="forwards">
          <p className="warn">原 SSH 会话已关闭。请手动选择其他会话，避免误操作目标主机。</p>
          <label>
            选择其他会话
            <select
              value=""
              onChange={(e) => {
                const next = sessions[e.target.value]
                if (!next) return
                choose(next.id)
                setProfileId(next.profile.id)
              }}
            >
              <option value="" disabled>
                请选择 SSH 会话…
              </option>
              {list.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {i + 1} · {s.profile.name}　{s.profile.user}@{s.profile.host}:{s.profile.port}
                  {s.offline ? ' · 已断线' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <p>请先连接 SSH 会话，再添加端口转发。</p>
      )}
    </Modal>
  )
}
function Rules({ s, busy, work }: { s: Session; busy: boolean; work: (busy: boolean) => void }) {
  const id = s.id,
    rows = s.forwards ?? []
  const [kind, select] = useState<ForwardSpec['kind']>('local')
  const [port, bind] = useState('')
  const [target, dest] = useState('')
  const [host, rename] = useState('127.0.0.1')
  const [error, fail] = useState('')
  const [version, refresh] = useState(0)
  const [loading, load] = useState(true)
  const patch = useSessions((v) => v.patch)
  const disabled = busy || loading || !!s.offline
  useEffect(() => {
    if (s.offline) {
      load(false)
      return
    }
    let current = true
    load(true)
    fail('')
    void call('forward_list', { sessionId: id })
      .then((live) => {
        if (current)
          patch(id, (v) =>
            v.offline
              ? {}
              : {
                  forwards: [
                    ...live.map((r) => ({
                      ...r,
                      clientId: v.forwards?.find((f) => f.id === r.id)?.clientId || r.id,
                    })),
                    ...(v.forwards ?? []).filter((r) => !r.id),
                  ],
                },
          )
      })
      .catch((e) => {
        if (current) fail(failure(e))
      })
      .finally(() => {
        if (current) load(false)
      })
    return () => {
      current = false
    }
  }, [id, s.offline, version, patch])
  async function toggle(spec: ForwardSpec, old?: Forward) {
    if (disabled) return
    work(true)
    fail('')
    try {
      let row: Forward
      if (old?.id) {
        try {
          await call('forward_stop', { sessionId: id, forwardId: old.id })
        } catch (e) {
          if (e !== 'FORWARD_STOP') throw e
          fail(failure(e))
        }
        row = { ...old, id: '' }
      } else {
        const { kind, port, host, targetPort } = spec
        row = await call('forward_start', { sessionId: id, spec: { kind, port, host, targetPort } })
      }
      row = { ...row, clientId: old ? rowKey(old) : uuid() }
      patch(id, (v) => {
        const current = v.forwards ?? []
        if (v.offline) return {}
        return {
          forwards: old ? current.map((r) => (rowKey(r) === rowKey(old) ? row : r)) : [row, ...current],
        }
      })
      if (!old) {
        bind('')
        dest('')
      }
    } catch (e) {
      fail(failure(e))
    } finally {
      work(false)
    }
  }
  const remote = kind === 'remote'
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void toggle({ kind, port: Number(port), host: host.trim(), targetPort: Number(target) })
        }}
      >
        <fieldset disabled={disabled}>
          <div className="tunnelTabs">
            {(['local', 'remote', 'dynamic'] as const).map((k, i) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => select(k)}>
                <span>{['-L', '-R', '-D'][i]}</span> {labels[k]}
              </button>
            ))}
          </div>
          <div className="tunnelFlow" aria-live="polite">
            {kind === 'remote' ? '远端监听' : '本机监听'} <ArrowRight aria-hidden />{' '}
            {kind === 'remote' ? '本机目标' : kind === 'local' ? '远端目标' : 'SOCKS5 代理'}
          </div>
          <div className="tunnelFields">
            <label>
              {remote ? '远端' : '本地'}监听端口
              <input
                type="number"
                min={remote ? 1 : 0}
                max="65535"
                required={remote}
                value={port}
                onChange={(e) => bind(e.target.value)}
                placeholder={remote ? '如 9000' : '自动分配'}
              />
            </label>
            {kind !== 'dynamic' && (
              <>
                <label>
                  {remote ? '本地' : '远端'}目标主机
                  <input
                    {...literalInput}
                    required
                    value={host}
                    onChange={(e) => rename(e.target.value)}
                    placeholder="127.0.0.1"
                  />
                </label>
                <label>
                  目标端口
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    required
                    value={target}
                    onChange={(e) => dest(e.target.value)}
                    placeholder="如 8080"
                  />
                </label>
              </>
            )}
          </div>
          <p>{hints[kind]}</p>
          <div className="actions">
            <span className="grow">仅请求监听 127.0.0.1</span>
            <button className="primary">
              <Plus />
              添加并启动
            </button>
          </div>
        </fieldset>
      </form>
      {s.offline ? (
        <p className="warn">会话已断开。重连后请手动启动需要的转发。</p>
      ) : (
        error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )
      )}
      <div className="tunnelHeader">
        转发规则 <span>{rows.filter((r) => r.id).length} 运行中</span>
        <div className="grow" />
        <Tool name="刷新转发列表" disabled={disabled} onClick={() => refresh(version + 1)}>
          <RefreshCw />
        </Tool>
      </div>
      {rows.map((r) => (
        <div className="tunnelRow" key={rowKey(r)}>
          <span className={'dot ' + (r.id ? 'ok' : '')} />
          <div className="grow min-w-0">
            <b>
              {labels[r.kind]} · {r.id ? '运行中' : '已停止'}
            </b>
            <div>
              <code>127.0.0.1:{r.port}</code>
              <ArrowRight />
              <code>{r.kind === 'dynamic' ? 'SOCKS5' : address(r.host, r.targetPort)}</code>
            </div>
          </div>
          <button type="button" className="plain" disabled={disabled} onClick={() => void toggle(r, r)}>
            {r.id ? (
              <>
                <Square />
                停止
              </>
            ) : (
              <>
                <Play />
                启动
              </>
            )}
          </button>
          {!r.id && (
            <Tool
              name="移除转发规则"
              disabled={busy}
              onClick={() =>
                patch(id, (s) => ({
                  forwards: (s.forwards ?? []).filter((v) => rowKey(v) !== rowKey(r)),
                }))
              }
            >
              <Trash2 />
            </Tool>
          )}
        </div>
      ))}
      {!rows.length && <p>{loading && !s.offline ? '读取中…' : '本会话还没有转发规则。'}</p>}
      {!!rows.length && <p>规则仅保留在此标签。停止会同时关闭已建立的转发连接。</p>}
    </>
  )
}
