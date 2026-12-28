import { literalInput } from '../../utils/literalInput'
import { sessionIdOf } from '../../utils/page'
import { useEffect, useState } from 'react'
import { Activity, ChevronDown, ChevronUp, RefreshCw, Search, OctagonX, HardDrive } from 'lucide-react'
import { useMonitor } from '../../stores/monitor'
import { useOps } from '../../stores/ops'
import { usePreferences, useWorkspace } from '../../stores/workspace'
import { useSessions } from '../../stores/sessions'
import { call, failure } from '../../utils/ipc'
import type { ProcessRow, Stats } from '../../types/ipc'
import { Tool } from '../Chrome'
import { Modal, Resize } from './Shared'
function bytes(n: number) {
  const i = Math.max(0, Math.min(4, Math.floor(Math.log2(n || 1) / 10)))
  return Number((n / 1024 ** i).toFixed(1)) + ['B', 'K', 'M', 'G', 'T'][i]!
}
function Wave({ values }: { values: number[] }) {
  return (
    <svg
      className="wave"
      viewBox="0 0 120 26"
      aria-label="CPU 历史，最多两分钟"
      preserveAspectRatio="none"
    >
      <polyline
        points={values
          .map((v, i) => 120 - 2 * (values.length - 1 - i) + ',' + (24 - 0.22 * v))
          .join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
const columns = [
  ['pid', 'PID'],
  ['name', '进程'],
  ['user', '用户'],
  ['cpu', 'CPU%'],
  ['mem', '内存%'],
  ['rssKb', 'RSS'],
] as const
type Confirm = { name: string; token: string; pid: number }
function Processes({ id }: { id: string }) {
  const [rows, set] = useState<ProcessRow[]>(),
    [query, search] = useState(''),
    [refresh, reload] = useState(0)
  const [key, sort] = useState<keyof ProcessRow>('cpu'),
    [desc, reverse] = useState(true),
    [pending, ask] = useState<Confirm | null>(null)
  const [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [count, limit] = useState(100)
  const p = useSessions((s) => s.sessions[id]?.profile)
  useEffect(() => {
    let alive = true,
      timer = 0
    async function fetchRows() {
      try {
        const data = await call('process_list', { sessionId: id })
        if (alive) set(data)
      } catch {
        if (alive) set([])
      }
      if (alive) timer = window.setTimeout(fetchRows, 5000)
    }
    void fetchRows()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [id, refresh])
  async function prepare(row: ProcessRow) {
    lock(true)
    fail('')
    try {
      const result = await call('process_prepare', { sessionId: id, pid: row.pid })
      if (result.name.trim().replace(/\s+/g, ' ') !== row.name) throw 'PROCESS_CHANGED'
      ask({ ...result, pid: row.pid })
    } catch (e) {
      fail(failure(e))
    } finally {
      lock(false)
    }
  }
  async function confirm(info: Confirm) {
    lock(true)
    ask(null)
    try {
      await call('process_signal', { sessionId: id, token: info.token })
      reload((x) => x + 1)
    } catch (e) {
      fail(failure(e))
    } finally {
      lock(false)
    }
  }
  const filtered = rows
    ?.filter((r) => [r.pid, r.user, r.name].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      const x = a[key],
        y = b[key]
      return (typeof x === 'number' ? x - Number(y) : x.localeCompare(String(y))) * (desc ? -1 : 1)
    })
  return (
    <div className="processtab">
      <div className="procTools">
        <label className="opsFind">
          <Search />
          <input
            {...literalInput}
            placeholder="进程名、PID 或用户"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              limit(100)
            }}
          />
        </label>
        <small>{filtered?.length ?? 0} 项 · 5s</small>
        <Tool name="刷新进程" onClick={() => reload((x) => x + 1)}>
          <RefreshCw />
        </Tool>
      </div>
      {error && <p className="attention">{error}</p>}
      {!rows ? (
        <p>正在读取进程…</p>
      ) : !rows.length ? (
        <p>当前主机未提供兼容的进程列表</p>
      ) : (
        <table>
          <thead>
            <tr>
              {columns.map(([k, label]) => (
                <th
                  key={k}
                  data-numeric={k !== 'name' && k !== 'user'}
                  aria-sort={k === key ? (desc ? 'descending' : 'ascending') : 'none'}
                >
                  <button
                    onClick={() => {
                      sort(k)
                      reverse(k === key ? !desc : k !== 'name' && k !== 'user')
                    }}
                  >
                    {label}
                    {k === key && <span aria-hidden="true">{desc ? '↓' : '↑'}</span>}
                  </button>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered?.slice(0, count).map((r) => (
              <tr key={r.pid}>
                {columns.map(([k]) => (
                  <td key={k} data-numeric={k !== 'name' && k !== 'user'} title={String(r[k])}>
                    {k === 'rssKb' ? bytes(r.rssKb * 1024) : r[k]}
                  </td>
                ))}
                <td>
                  <Tool
                    name={'终止进程 ' + r.pid}
                    disabled={busy || r.pid <= 1}
                    onClick={() => void prepare(r)}
                  >
                    <OctagonX />
                  </Tool>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {filtered && filtered.length > count && (
        <button className="plain" onClick={() => limit(count + 100)}>
          显示更多
        </button>
      )}
      {pending && p && (
        <Modal close={() => ask(null)}>
          <h2>确认终止进程？</h2>
          <p>
            {p.name} · {p.user}@{p.host}:{p.port}
          </p>
          <pre>
            {pending.name} · PID {pending.pid}
          </pre>
          <p>将向此进程发送 SIGTERM，可能中断正在运行的服务。确认在 30 秒后失效。</p>
          <div className="actions">
            <button className="plain" autoFocus onClick={() => ask(null)}>
              取消
            </button>
            <button className="danger" onClick={() => void confirm(pending)}>
              发送 SIGTERM
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
function Overview({ stats: s, history }: { stats: Stats; history: number[] }) {
  const sec = s.uptimeSec
  return (
    <div className="overview">
      <div className="machine">
        <b>{s.host}</b> {[s.os, s.kernel].filter(Boolean).join(' · ')}
      </div>
      <div className="machine">
        {sec != null
          ? '运行 ' +
            Math.floor(sec / 86400) +
            ' 天 ' +
            Math.floor((sec / 3600) % 24) +
            ' 时 ' +
            Math.floor((sec / 60) % 60) +
            ' 分'
          : s.uptime}{' '}
        {s.load && ' · 平均负载 ' + s.load.join(' / ')}
      </div>
      {history.length > 0 && <Wave values={history} />}
      {s.mounts.map((m, i) => (
        <div key={i} className="mount">
          <HardDrive />
          <code title={m.path}>{m.path}</code>
          <progress
            aria-label={m.path + ' 已用空间'}
            data-level={m.percent >= 90 ? 'danger' : m.percent >= 80 ? 'warn' : 'ok'}
            value={m.percent}
            max={100}
          />
          <span>
            {bytes(m.usedBytes)} / {bytes(m.totalBytes)} · {m.percent}%
          </span>
        </div>
      ))}
    </div>
  )
}
export function Monitor({ max }: { max: number }) {
  const id = useWorkspace((s) => sessionIdOf(s.page)),
    data = useMonitor((s) => s.tracks[id])
  const available = useSessions(
    (s) =>
      !!s.sessions[id] &&
      !s.sessions[id]!.zoomed &&
      Object.values(s.sessions[id]!.states).includes('ready'),
  )
  const expanded = useOps((s) => s.details === id && !!id)
  const height = Math.min(
    max,
    Math.max(
      145,
      usePreferences((s) => s.monitorHeight),
    ),
  )
  const [processes, change] = useState(false)
  const s = data?.stats
  if (!available || !s) return null
  const disk = s.mounts.find((m) => m.path === '/') ?? s.mounts[0]
  const toggle = () => useOps.setState({ details: expanded ? '' : id })
  return (
    <section className="metrics">
      <div className="meterRow">
        <button className="meter" aria-expanded={expanded} title="展开或折叠实时监控" onClick={toggle}>
          <Activity />
          {s.cpuPct != null && (
            <>
              <span>
                CPU <b>{s.cpuPct.toFixed(1)}%</b>
              </span>
              <Wave values={data.history} />
            </>
          )}
          {s.memTotalBytes != null && s.memUsedBytes != null && (
            <span>
              内存{' '}
              <b>
                {bytes(s.memUsedBytes)}/{bytes(s.memTotalBytes)}
              </b>
            </span>
          )}
          {s.swapTotalBytes != null && s.swapUsedBytes != null && (
            <span>
              Swap{' '}
              <b>
                {bytes(s.swapUsedBytes)}/{bytes(s.swapTotalBytes)}
              </b>
            </span>
          )}
          {disk && (
            <span title={disk.path}>
              磁盘 <b>{disk.percent}%</b>
            </span>
          )}
          {s.txBps != null && (
            <span>
              ↑ <b>{bytes(s.txBps)}/s</b>
            </span>
          )}
          {s.rxBps != null && (
            <span>
              ↓ <b>{bytes(s.rxBps)}/s</b>
            </span>
          )}
        </button>
        <button
          className="procToggle"
          onClick={() => {
            change(true)
            useOps.setState({ details: id })
          }}
        >
          进程
        </button>
        <Tool name={expanded ? '收起监控' : '展开监控'} onClick={toggle}>
          {expanded ? <ChevronDown /> : <ChevronUp />}
        </Tool>
      </div>
      {expanded && (
        <div className="monitorDetails" style={{ height }}>
          <Resize axis="monitorHeight" min={Math.min(145, max)} max={max} size={height} />
          <div className="detailTabs">
            <button aria-pressed={!processes} onClick={() => change(false)}>
              系统与挂载点
            </button>
            <button aria-pressed={processes} onClick={() => change(true)}>
              Top 进程
            </button>
            <time>{new Date(data.atMs).toLocaleTimeString()}</time>
          </div>
          {processes ? <Processes key={id} id={id} /> : <Overview stats={s} history={data.history} />}
        </div>
      )}
    </section>
  )
}
