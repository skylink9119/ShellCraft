import { literalInput } from '../../utils/literalInput'
import { sessionIdOf } from '../../utils/page'
import { lazy, Suspense, useEffect, useRef, useState, useMemo } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Download,
  Upload,
  Eye,
  EyeOff,
  File,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Home,
  Link2,
  MoreHorizontal,
  RefreshCw,
  Star,
  ArrowLeftRight,
  SquareTerminal,
  Pencil,
  Trash2,
  ShieldCheck,
  CornerDownLeft,
  Navigation,
  X,
  ChevronRight,
} from 'lucide-react'
import { useSessions } from '../../stores/sessions'
import { usePreferences, useWorkspace } from '../../stores/workspace'
import { dispatch, targets, useOps } from '../../stores/ops'
import {
  useFiles,
  useStars,
  panel,
  browse,
  patchFile,
  toggleFiles,
  enqueue,
  activeTask,
} from '../../stores/files'
import { cdCommand, crumbs, formatSize, validPath } from '../../utils/files'
import { visibleControls } from '../../utils/controls'
import { desktop, call, failure } from '../../utils/ipc'
import type { Entry } from '../../types/files'
import type { Session } from '../../types/session'
import { Tool } from '../Chrome'
import { Resize, Modal } from '../ops/Shared'
import { Queue } from './Queue'
import { type Action, ChangeDialog } from './Change'
const Editor = lazy(() => import('./Editor'))
type Menu = { row: Entry; x: number; y: number }
function FilePanel({ session: s, max }: { session: Session; max: number }) {
  const id = s.id
  const p = useFiles((v) => v.panels[id]) ?? panel(id)
  const { path, tasks, queue, loading } = p
  const host = JSON.stringify([s.profile.user, s.profile.host, s.profile.port])
  const byHost = useStars((v) => v.byHost)
  const stars = byHost[host] ?? []
  const [selected, select] = useState<string[]>([]),
    [menu, context] = useState<Menu | null>(null),
    [action, setAction] = useState<{ path: string; op: Action } | null>(null),
    [edit, editor] = useState(''),
    [jump, go] = useState<string | null>(null),
    [drag, hover] = useState(false)
  const [confirm, review] = useState<{ paths: string[]; path: string } | null>(null)
  const [target, resolve] = useState<Entry | null>(null)
  const [shell, send] = useState<string | null>(null)
  const [limit, more] = useState(250)
  const ref = useRef<HTMLDivElement>(null)
  const cast = useOps((v) => v.broadcast.length > 0)
  const height = Math.max(
    136,
    Math.min(
      max,
      usePreferences((v) => v.fileHeight),
    ),
  )
  const collator = useMemo(() => new Intl.Collator(undefined, { numeric: true }), [])
  const rows = useMemo(
    () =>
      p.entries
        .filter((e) => p.hidden || !e.name.startsWith('.'))
        .sort(
          (a, b) =>
            Number(b.kind === 'dir') - Number(a.kind === 'dir') || collator.compare(a.name, b.name),
        ),
    [p.entries, p.hidden, collator],
  )
  const ask = (op: Action | null) => setAction(op ? { path, op } : null)
  const chosenPaths = useMemo(() => new Set(selected), [selected])
  const files = rows.filter((e) => e.kind === 'file' && chosenPaths.has(e.path))
  const pending = tasks.filter(activeTask).length
  const patch = (v: Parameters<typeof patchFile>[1]) => patchFile(id, v)
  const visit = (target: string) => {
    go(null)
    context(null)
    void browse(id, target)
  }
  useEffect(() => {
    select([])
    context(null)
    more(250)
  }, [path, p.hidden, p.entries])
  useEffect(() => {
    if (!p.open || !desktop || !path || loading) return
    let live = true
    const off = getCurrentWebview()
      .onDragDropEvent(({ payload: d }) => {
        if (!live || !ref.current) return
        if (d.type === 'leave' || document.querySelector('dialog[open]')) {
          hover(false)
          return
        }
        const { x, y } = d.position.toLogical(window.devicePixelRatio)
        const r = ref.current.getBoundingClientRect()
        const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
        hover(inside && d.type !== 'drop')
        if (inside && d.type === 'drop' && d.paths.length) review({ paths: d.paths, path })
      })
      .catch(() => null)
    return () => {
      live = false
      hover(false)
      void off.then((fn) => fn?.())
    }
  }, [p.open, id, path, loading])
  useEffect(() => {
    if (!menu) return
    const outside = () => context(null)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') outside()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('blur', outside)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('blur', outside)
      window.removeEventListener('keydown', key)
    }
  }, [menu])
  async function upload() {
    try {
      const paths = await open({ multiple: true, directory: false, title: '选择要上传的文件' })
      if (paths?.length) review({ paths, path })
    } catch {
      patch({ error: '无法打开文件选择器' })
    }
  }
  async function download(items: Entry[]) {
    context(null)
    try {
      const dir = await open({ directory: true, multiple: false, title: '选择下载目录' })
      if (dir && useSessions.getState().sessions[id])
        for (const e of items) void enqueue({ sessionId: id, local: dir, remote: e.path, upload: false })
    } catch {
      patch({ error: '无法选择下载目录' })
    }
  }
  function showMenu(row: Entry, x: number, y: number) {
    context({
      row,
      x: Math.max(4, Math.min(x, window.innerWidth - 205)),
      y: Math.max(4, Math.min(y, window.innerHeight - 245)),
    })
  }
  function enter(row: Entry) {
    context(null)
    if (row.kind === 'link')
      void call('sftp_resolve', { sessionId: id, path: row.path })
        .then(resolve)
        .catch((e) => patch({ error: failure(e) }))
    else if (row.kind === 'dir') visit(row.path)
    else if (row.kind === 'file') editor(row.path)
  }
  function follow() {
    if (p.follow) {
      patch({ follow: false })
      return
    }
    patch({ follow: true })
    if (p.cwd[s.focus]) void browse(id, p.cwd[s.focus], false)
  }
  function star() {
    if (!path) return
    useStars.setState({
      byHost: {
        ...byHost,
        [host]: stars.includes(path) ? stars.filter((v) => v !== path) : [path, ...stars],
      },
    })
  }
  const current = p.cwd[s.focus]
  const sendable = !cast && s.states[s.focus] === 'ready'
  const locked = !path || loading
  const parts = crumbs(path)
  return (
    <section
      ref={ref}
      className={'filesPanel ' + (drag ? 'dropping' : '')}
      style={{ height: p.open ? height : 32 }}
    >
      {p.open && <Resize axis="fileHeight" min={136} max={max} size={height} />}
      <div className="fileHead">
        <button
          className="fileTab"
          aria-expanded={p.open}
          onClick={() => {
            if (p.open && p.queue) patch({ queue: false })
            else toggleFiles(id)
          }}
        >
          <FolderOpen />
          SFTP
        </button>
        {!p.open && <span className="truncate filePath">{path || '远程文件'}</span>}
        {p.open && !queue && (
          <div className="fileTools">
            <Tool name="主目录" onClick={() => visit('')}>
              <Home />
            </Tool>
            <Tool name="上级目录" disabled={parts.length <= 1} onClick={() => visit(parts.at(-2)!.path)}>
              <ArrowUp />
            </Tool>
            <Tool name="刷新目录" disabled={loading} onClick={() => void browse(id, path, false)}>
              <RefreshCw />
            </Tool>
            <span className="fileRule" aria-hidden />
            <Tool name="新建目录" disabled={locked} onClick={() => ask({ op: 'mkdir' })}>
              <FolderPlus />
            </Tool>
            <Tool name="新建文件" disabled={locked} onClick={() => ask({ op: 'touch' })}>
              <FilePlus2 />
            </Tool>
            <Tool name="上传文件" disabled={locked} onClick={() => void upload()}>
              <Upload />
            </Tool>
            <Tool
              name={'下载所选文件 ' + files.length}
              disabled={!files.length || loading}
              onClick={() => void download(files)}
            >
              <Download />
            </Tool>
            <span className="fileRule" aria-hidden />
            <Tool name="显示隐藏文件" active={p.hidden} onClick={() => patch({ hidden: !p.hidden })}>
              {p.hidden ? <Eye /> : <EyeOff />}
            </Tool>
            <button
              aria-label="跟随终端"
              aria-pressed={p.follow}
              className={'follow ' + (p.follow ? 'enabled' : '')}
              title={current || '等待终端发送 OSC 7'}
              onClick={follow}
            >
              <Link2 />
              <span>{p.follow && !current ? '等待 OSC 7' : '跟随终端'}</span>
            </button>
            <Tool
              name="手动同步当前终端目录"
              disabled={!sendable}
              onClick={() => send('printf \'\\033]7;file://shellcraft-manual%s\\007\' "$PWD"')}
            >
              <Navigation />
            </Tool>
          </div>
        )}
        <div className="grow" />
        <button
          aria-label={'传输队列 ' + tasks.length}
          className={'fileTab ' + (queue && p.open ? 'enabled' : '')}
          onClick={() => {
            if (!p.open) toggleFiles(id)
            patch({ queue: !p.open || !queue })
          }}
        >
          <ArrowLeftRight />
          <span>传输</span> {pending || tasks.length || ''}
        </button>
        <Tool name={p.open ? '收起 SFTP' : '展开 SFTP'} onClick={() => toggleFiles(id)}>
          {p.open ? <ChevronDown /> : <ChevronUp />}
        </Tool>
      </div>
      {p.open &&
        (queue ? (
          <Queue id={id} tasks={tasks} />
        ) : (
          <>
            <div className="fileNav">
              <Tool name="收藏目录" active={stars.includes(path)} disabled={!path} onClick={star}>
                <Star fill={stars.includes(path) ? 'currentColor' : 'none'} />
              </Tool>
              <div className="crumbs" title={path} onDoubleClick={() => go(path)}>
                {parts.map((c, i) => (
                  <button key={c.path} onClick={() => visit(c.path)}>
                    {i > 0 && <ChevronRight />}
                    {c.name}
                  </button>
                ))}
              </div>
              <Tool name="输入路径或打开收藏" onClick={() => go(path)}>
                <CornerDownLeft />
              </Tool>
              <span>
                {loading ? '读取中…' : rows.length + ' 项'}
                {p.skipped ? ' · 跳过 ' + p.skipped : ''}
              </span>
            </div>
            {p.error && (
              <div className="fileAlert">
                {p.error}
                <Tool name="关闭提示" onClick={() => patch({ error: '' })}>
                  <X />
                </Tool>
              </div>
            )}
            <div className="fileScroll" key={path} onScroll={() => context(null)}>
              <div className="fileRow captions">
                <input
                  type="checkbox"
                  aria-label="全选普通文件"
                  checked={
                    files.length > 0 && files.length === rows.filter((e) => e.kind === 'file').length
                  }
                  onChange={(e) =>
                    select(
                      e.target.checked ? rows.filter((x) => x.kind === 'file').map((x) => x.path) : [],
                    )
                  }
                />
                <span>名称</span>
                <span>大小</span>
                <span>权限</span>
                <span>修改时间</span>
              </div>
              {rows.slice(0, limit).map((e) => {
                const Icon = e.kind === 'dir' ? Folder : e.kind === 'link' ? Link2 : File
                const chosen = chosenPaths.has(e.path)
                return (
                  <div
                    key={e.path}
                    className={'fileRow ' + (chosen ? 'chosen' : '')}
                    onContextMenu={(evt) => {
                      evt.preventDefault()
                      showMenu(e, evt.clientX, evt.clientY)
                    }}
                    onDoubleClick={() => enter(e)}
                  >
                    <input
                      type="checkbox"
                      disabled={e.kind !== 'file'}
                      checked={chosen}
                      aria-label={'选择 ' + e.name}
                      onChange={() =>
                        select(chosen ? selected.filter((k) => k !== e.path) : [...selected, e.path])
                      }
                    />
                    <button
                      className={'fileName ' + e.kind}
                      title={e.name}
                      onClick={(evt) => {
                        if (evt.detail === 0) enter(e)
                        else if (e.kind === 'file')
                          select(
                            evt.ctrlKey || evt.metaKey
                              ? chosen
                                ? selected.filter((v) => v !== e.path)
                                : [...selected, e.path]
                              : [e.path],
                          )
                      }}
                    >
                      <Icon />
                      <span className="truncate">{e.name}</span>
                    </button>
                    <span>{e.kind === 'file' && e.size != null ? formatSize(e.size) : '—'}</span>
                    <code className="modeBadge">
                      {e.mode == null ? '—' : e.mode.toString(8).padStart(3, '0')}
                    </code>
                    <time>
                      {e.modified != null ? new Date(e.modified * 1000).toLocaleString() : '—'}
                    </time>
                    <button
                      className="tool"
                      aria-label={'更多 ' + e.name}
                      onClick={(event) => {
                        const r = event.currentTarget.getBoundingClientRect()
                        showMenu(e, r.left - 156, r.bottom)
                      }}
                    >
                      <MoreHorizontal />
                    </button>
                  </div>
                )
              })}
              {!loading && !rows.length && !p.error && (
                <div className="fileEmpty">目录为空 · 拖入文件以上传</div>
              )}
              {rows.length > limit && (
                <button className="plain" onClick={() => more(limit + 250)}>
                  显示更多
                </button>
              )}
            </div>
          </>
        ))}
      {drag && (
        <div className="dropNotice">
          <Upload />
          上传到 {path}
        </div>
      )}
      {target && (
        <Modal close={() => resolve(null)}>
          <h2>符号链接的目标</h2>
          <pre>{visibleControls(target.path)}</pre>
          <p>操作将应用于目标{target.kind === 'dir' ? '目录' : '文件'}。</p>
          <div className="actions">
            <button onClick={() => resolve(null)}>取消</button>
            {target.kind === 'file' && (
              <button
                onClick={() => {
                  resolve(null)
                  void download([target])
                }}
              >
                下载目标
              </button>
            )}
            <button
              className="primary"
              onClick={() => {
                resolve(null)
                enter(target)
              }}
            >
              打开目标
            </button>
          </div>
        </Modal>
      )}
      {menu && (
        <div
          className="fileMenu"
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => context(null)}
        >
          {menu.row.kind !== 'other' && (
            <button onClick={() => enter(menu.row)}>
              <FolderOpen />
              {menu.row.kind === 'file'
                ? '在线编辑'
                : menu.row.kind === 'link'
                  ? '查看链接目标'
                  : '打开目录'}
            </button>
          )}
          {menu.row.kind === 'dir' && (
            <button
              disabled={!sendable}
              title={cast ? '请先停止广播' : ''}
              onClick={() => send(cdCommand(menu.row.path))}
            >
              <SquareTerminal />
              在终端中打开
            </button>
          )}
          {menu.row.kind === 'file' && (
            <button onClick={() => void download([menu.row])}>
              <Download />
              下载
            </button>
          )}
          <button onClick={() => ask({ op: 'rename', entry: menu.row })}>
            <Pencil />
            重命名
          </button>
          {['dir', 'file'].includes(menu.row.kind) && (
            <button onClick={() => ask({ op: 'chmod', entry: menu.row })}>
              <ShieldCheck />
              更改权限
            </button>
          )}
          <button onClick={() => ask({ op: 'delete', entry: menu.row })}>
            <Trash2 />
            删除
          </button>
        </div>
      )}
      {action && <ChangeDialog action={action.op} id={id} path={action.path} close={() => ask(null)} />}
      {jump != null && (
        <Modal close={() => go(null)}>
          <h2>前往目录</h2>
          <label>
            远端绝对路径
            <input
              {...literalInput}
              autoFocus
              placeholder="/var/log"
              value={jump}
              onChange={(e) => go(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && validPath(jump)) visit(jump)
              }}
            />
          </label>
          {stars.map((v) => (
            <button className="starPath" key={v} onClick={() => visit(v)}>
              <Star />
              {v}
            </button>
          ))}
          <div className="actions">
            <button className="plain" onClick={() => go(null)}>
              取消
            </button>
            <button className="primary" disabled={!validPath(jump)} onClick={() => visit(jump)}>
              前往
            </button>
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal close={() => review(null)}>
          <h2>上传 {confirm.paths.length} 个文件？</h2>
          <p>
            {s.profile.user}@{s.profile.host} · {confirm.path}
          </p>
          <pre>{confirm.paths.join('\n')}</pre>
          <p>仅支持普通文件。遇到同名文件会停止该项上传。</p>
          <div className="actions">
            <button className="plain" onClick={() => review(null)}>
              取消
            </button>
            <button
              className="primary"
              onClick={() => {
                for (const local of confirm.paths)
                  void enqueue({ sessionId: id, remote: confirm.path, local, upload: true })
                review(null)
              }}
            >
              上传
            </button>
          </div>
        </Modal>
      )}
      {shell && (
        <Modal close={() => send(null)}>
          <h2>{shell.startsWith('cd ') ? '在终端中打开' : '读取当前目录'}</h2>
          <p>向当前分屏发送以下命令并回车，请确认 Shell 正处于空提示符。</p>
          <pre>{shell}</pre>
          <div className="actions">
            <button className="plain" onClick={() => send(null)}>
              取消
            </button>
            <button
              className="primary"
              disabled={!sendable}
              onClick={() => {
                const ids = targets()
                if (ids.length === 1 && ids[0] === s.focus) {
                  if (shell.startsWith('printf')) {
                    patch({ follow: true, cwd: { ...p.cwd, [s.focus]: '' } })
                  }
                  dispatch(ids, shell, true)
                }
                send(null)
              }}
            >
              发送到终端
            </button>
          </div>
        </Modal>
      )}
      {edit && (
        <Suspense fallback={<div className="dropNotice">加载编辑器…</div>}>
          <Editor id={id} path={edit} close={() => editor('')} />
        </Suspense>
      )}
    </section>
  )
}
export default function Files({ max }: { max: number }) {
  const page = useWorkspace((s) => s.page),
    session = useSessions((s) => s.sessions[sessionIdOf(page)])
  return session ? <FilePanel session={session} key={session.id} max={max} /> : null
}
