import { literalInput } from '../../utils/literalInput'
import { useEffect, useRef, useState } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { Check, FolderOpen, KeyRound, LoaderCircle, ShieldCheck, Trash2, X } from 'lucide-react'
import { useSessions } from '../../stores/sessions'
import { useWorkspace } from '../../stores/workspace'
import type { Modal, Profile, Edit } from '../../types/session'
import { call, desktop, failure } from '../../utils/ipc'
import { Tool } from '../Chrome'

export function SessionDialog() {
  const modal = useSessions((s) => s.modal)
  const serial = useSessions((s) => s.serial)
  return modal ? <Dialog key={serial} model={modal} /> : null
}
function Dialog({ model: m }: { model: Modal }) {
  const { show, edit } = useSessions()
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, lock] = useState(false),
    [error, setError] = useState(''),
    [path, setPath] = useState(m.kind === 'group' ? m.path : '')
  const [deleting, setDeleting] = useState(false)
  const close = () => {
    if (!busy) show(null)
  }
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const title = {
    form: m.kind === 'form' && m.profile.id ? '编辑会话' : '新建 SSH 会话',
    login: '连接会话',
    group: m.kind === 'group' && m.old ? '管理分组' : '新建分组',
    import: '导入 SSH 配置',
    delete: '删除会话',
  }[m.kind]
  async function save(change: Edit) {
    lock(true)
    setError('')
    try {
      await edit(change)
      show(null)
    } catch (e) {
      setError(failure(e))
    } finally {
      lock(false)
    }
  }
  return (
    <dialog
      ref={ref}
      className={'sessionDialog ' + m.kind}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-label={title}
    >
      <div className="dialogHead">
        <h2>{title}</h2>
        <div className="grow" />
        <Tool name="取消" disabled={busy} onClick={close}>
          <X />
        </Tool>
      </div>
      {!desktop && <p className="bad">请在桌面应用中操作会话。</p>}
      {m.kind === 'group' && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (path.trim()) void save({ op: 'group', old: m.old, new: path })
          }}
        >
          <label>
            分组路径
            <input
              {...literalInput}
              required
              autoFocus
              value={path}
              placeholder="生产环境/华东"
              onChange={(e) => setPath(e.target.value)}
            />
          </label>
          <p>用 / 分隔多级目录。移动分组时会一起更新子分组和会话。</p>
          <div className="actions">
            {m.old && (
              <button
                className="plain bad"
                type="button"
                disabled={busy}
                onClick={() =>
                  deleting ? void save({ op: 'group', old: m.old, new: '' }) : setDeleting(true)
                }
              >
                <Trash2 />
                {deleting ? '确认删除空分组' : '删除分组'}
              </button>
            )}
            <button className="primary" disabled={busy || !path.trim() || !desktop}>
              保存分组
            </button>
          </div>
        </form>
      )}
      {m.kind === 'delete' && (
        <>
          <p>确定删除「{m.profile.name}」和关联的本地凭证？已打开的终端会保留到关闭时。</p>
          <div className="actions">
            <button className="plain" onClick={close}>
              取消
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={() => void save({ op: 'delete', id: m.profile.id })}
            >
              确认删除
            </button>
          </div>
        </>
      )}
      {m.kind === 'import' && <Import busy={busy} save={save} />}
      {(m.kind === 'form' || m.kind === 'login') && (
        <ProfileForm
          initial={m.profile}
          replaceId={m.replaceId}
          login={m.kind === 'login'}
          busy={busy}
          lock={lock}
        />
      )}
      {error && (
        <p role="alert" className="bad">
          {error}
        </p>
      )}
    </dialog>
  )
}
function Import({ save, busy }: { save: (edit: Edit) => Promise<void>; busy: boolean }) {
  const [items, setItems] = useState<Profile[]>(),
    [selected, select] = useState<number[]>([]),
    [error, setError] = useState('')
  useEffect(() => {
    void call('ssh_import')
      .then((items) => {
        setItems(items)
        select(items.map((_, i) => i))
      })
      .catch((e) => setError(failure(e)))
  }, [])
  if (error) return <p className="bad">{error}</p>
  if (!items) return <p>正在读取配置…</p>
  if (!items.length) return <p>没有可导入的具体 Host。通配分组只提供默认设置。</p>
  return (
    <>
      <p>
        从 ~/.ssh/config 导入到 OpenSSH 分组。重复目标会跳过。未指定密钥时默认使用
        Agent。使用跳板时请一并导入对应会话。
      </p>
      <div className="choices">
        {items.map((p, i) => (
          <label key={i}>
            <input
              type="checkbox"
              checked={selected.includes(i)}
              onChange={(e) =>
                select(e.target.checked ? [...selected, i] : selected.filter((k) => k !== i))
              }
            />
            <span>
              {p.name}
              <small>
                {p.user}@{p.host}:{p.port} · {p.identityFile || 'Agent'}{' '}
                {p.proxyJump && ' · 经 ' + p.proxyJump}
              </small>
            </span>
          </label>
        ))}
      </div>
      <div className="actions">
        <button
          className="plain"
          onClick={() => select(selected.length === items.length ? [] : items.map((_, i) => i))}
        >
          {selected.length === items.length ? '取消全选' : '全选'}
        </button>
        <button
          className="primary"
          disabled={busy || !selected.length}
          onClick={() =>
            void save({ op: 'import', profiles: items.filter((_, i) => selected.includes(i)) })
          }
        >
          导入 {selected.length} 项
        </button>
      </div>
    </>
  )
}
function ProfileForm({
  replaceId,
  initial,
  login,
  busy,
  lock,
}: {
  replaceId?: string | undefined
  initial: Profile
  login: boolean
  busy: boolean
  lock: (v: boolean) => void
}) {
  const [p, set] = useState(initial),
    [remember, rememberSecret] = useState(false),
    [clear, forget] = useState(false)
  const [vaultHelp, help] = useState(false)
  const [trust, challenge] = useState(''),
    [status, report] = useState(''),
    [error, fail] = useState(''),
    [test, setTest] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const { edit, show, connect, book } = useSessions()
  const put = (change: Partial<Profile>) => {
    set({ ...p, ...change })
    report('')
    fail('')
  }
  const saved =
    p.hasSecret &&
    !clear &&
    p.host === initial.host &&
    p.port === initial.port &&
    p.user === initial.user &&
    p.auth === initial.auth &&
    p.identityFile === initial.identityFile &&
    p.proxyJump === initial.proxyJump
  const isKey = p.auth === 'key'
  async function run(action: 'save' | 'test' | 'connect', hash: string | null = null) {
    const value = ref.current?.value || null
    const profile = {
      ...p,
      host: p.host.trim(),
      user: p.user.trim(),
      name: p.name.trim() || p.host.trim(),
      group: p.group.trim(),
      hasSecret: saved,
    }
    lock(true)
    fail('')
    report('')
    challenge('')
    help(false)
    try {
      if (action === 'save') {
        await edit({ op: 'save', profile, secret: remember ? value : null, clear: clear || !saved })
        show(null)
      } else {
        setTest(action === 'test')
        await connect(profile, value, hash, action === 'test', replaceId)
        if (action === 'test') report('身份验证成功，测试连接已关闭。')
      }
    } catch (e) {
      help(e === 'LOCKED' || e === 'NATIVE_UNAVAILABLE' || String(e).startsWith('HOST_CHANGED'))
      if (typeof e === 'string' && e.startsWith('UNTRUSTED|')) challenge(e.slice(10))
      else if (typeof e === 'string' && e.startsWith('HOST_CHANGED|'))
        fail(
          (e.split('|')[2] ?? p.host) + ' · ' + failure('HOST_CHANGED') + ' 新指纹 ' + e.split('|')[1],
        )
      else fail(failure(e))
    } finally {
      lock(false)
    }
  }
  const authNames = { password: '密码', key: '私钥', agent: 'SSH Agent' }
  return (
    <form
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        if (!trust && !busy) void run(login ? 'connect' : 'save')
      }}
    >
      <fieldset disabled={busy || !!trust} hidden={!!trust}>
        {login ? (
          <div className="target">
            <KeyRound />
            <span>
              {p.name}
              <small>
                {p.user}@{p.host}:{p.port} · {authNames[p.auth]}
                {p.proxyJump && ' · 经 ' + p.proxyJump}
              </small>
            </span>
          </div>
        ) : (
          <>
            <div className="pair">
              <label>
                会话名称
                <input
                  {...literalInput}
                  autoFocus
                  value={p.name}
                  onChange={(e) => put({ name: e.target.value })}
                  placeholder="默认使用主机地址"
                />
              </label>
              <label>
                分组
                <input
                  {...literalInput}
                  list="groups"
                  placeholder="根目录"
                  value={p.group}
                  onChange={(e) => put({ group: e.target.value })}
                />
                <datalist id="groups">
                  {book.groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </datalist>
              </label>
            </div>
            <div className="pair address">
              <label>
                主机地址
                <input
                  {...literalInput}
                  required
                  value={p.host}
                  onChange={(e) => put({ host: e.target.value })}
                  placeholder="主机名或 IP"
                />
              </label>
              <label>
                端口
                <input
                  type="number"
                  required
                  min="1"
                  max="65535"
                  value={p.port || ''}
                  onChange={(e) => put({ port: Number(e.target.value) })}
                />
              </label>
            </div>
            <div className="pair">
              <label>
                用户名
                <input
                  {...literalInput}
                  required
                  value={p.user}
                  onChange={(e) => put({ user: e.target.value })}
                  placeholder="远程用户"
                />
              </label>
              <label>
                认证方式
                <select
                  value={p.auth}
                  onChange={(e) => {
                    if (ref.current) ref.current.value = ''
                    put({ auth: e.target.value as Profile['auth'] })
                  }}
                >
                  {Object.entries(authNames).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {isKey && (
              <label>
                私钥文件
                <div className="flex items-center gap-2">
                  <input
                    {...literalInput}
                    required
                    className="grow"
                    value={p.identityFile}
                    placeholder="~/.ssh/id_ed25519"
                    onChange={(e) => put({ identityFile: e.target.value })}
                  />
                  <Tool
                    name="选择私钥"
                    onClick={() =>
                      void open({ directory: false, multiple: false })
                        .then((path) => {
                          if (path) put({ identityFile: path })
                        })
                        .catch((e) => fail(failure(e)))
                    }
                  >
                    <FolderOpen />
                  </Tool>
                </div>
              </label>
            )}
          </>
        )}
        {p.auth !== 'agent' && (
          <label>
            {isKey ? '私钥口令' : '密码'}
            <input
              {...literalInput}
              ref={ref}
              type="password"
              autoComplete="off"
              placeholder={
                saved
                  ? '留空使用已保存的凭证'
                  : isKey
                    ? '未加密的密钥可留空'
                    : login
                      ? '输入密码'
                      : '可在连接时输入'
              }
              required={login && !isKey && !saved}
              autoFocus={login}
            />
          </label>
        )}
        {!login && (
          <>
            {p.auth !== 'agent' && (
              <div className="checks">
                <label>
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => rememberSecret(e.target.checked)}
                  />
                  加密保存新凭证
                </label>
                {p.hasSecret && (
                  <label>
                    <input type="checkbox" checked={clear} onChange={(e) => forget(e.target.checked)} />
                    清除旧凭证
                  </label>
                )}
              </div>
            )}
            {p.hasSecret && !saved && !clear && (
              <small className="bad">认证目标已变化，保存后原凭证将被移除。</small>
            )}
            <div className="colorRow">
              <small>标签颜色</small>
              {['#69e3bc', '#7cb7ff', '#af9aff', '#f1ac68', '#fa8398', '#95a2b9'].map((color) => (
                <button
                  type="button"
                  key={color}
                  style={{ background: color }}
                  aria-label={color}
                  onClick={() => put({ color })}
                >
                  {p.color === color && <Check />}
                </button>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={p.favorite}
                  onChange={(e) => put({ favorite: e.target.checked })}
                />
                收藏置顶
              </label>
            </div>
            <details open={!!initial.proxyJump || initial.forwardAgent}>
              <summary>连接选项</summary>
              <div className="pair">
                <label>
                  保活间隔（秒，0 关闭）
                  <input
                    type="number"
                    min="0"
                    max="65535"
                    value={p.keepAlive}
                    onChange={(e) => put({ keepAlive: Number(e.target.value) })}
                  />
                </label>
                <label>
                  跳板路径 · ProxyJump
                  <input
                    {...literalInput}
                    placeholder="入口,内网跳板"
                    list="jumpNames"
                    value={p.proxyJump}
                    onChange={(e) => put({ proxyJump: e.target.value })}
                  />
                </label>
              </div>
              <datalist id="jumpNames">
                {book.profiles
                  .filter((v) => v.id !== p.id)
                  .map((v) => (
                    <option key={v.id} value={v.name} />
                  ))}
              </datalist>
              <p>
                按顺序填写唯一会话名，用英文逗号分隔。也可填写 user@host:port 使用
                Agent。各跳独立验证指纹。
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={p.forwardAgent}
                  onChange={(e) => put({ forwardAgent: e.target.checked })}
                />
                允许此主机使用 SSH Agent 转发
              </label>
            </details>
          </>
        )}
        {p.forwardAgent && (
          <p className="warn">开启转发会允许远端通过本机 Agent 申请签名。请只连接可信主机。</p>
        )}
        {error && (
          <p role="alert" className="bad">
            {error}
          </p>
        )}
        {status && <p className="good">{status}</p>}
        <div className="actions">
          {busy && <LoaderCircle className="animate-spin" />}
          {login ? (
            <button type="button" className="plain" onClick={() => show({ kind: 'form', profile: p })}>
              编辑会话
            </button>
          ) : (
            <button
              type="button"
              className="plain"
              disabled={!desktop}
              onClick={(e) => {
                if (e.currentTarget.form?.reportValidity()) void run('test')
              }}
            >
              测试连接
            </button>
          )}
          <button type="submit" className="primary" disabled={!desktop}>
            {login ? '连接' : '保存会话'}
          </button>
        </div>
        {error && vaultHelp && (
          <button
            type="button"
            className="plain mt-3"
            onClick={() => {
              show(null)
              useWorkspace.getState().go('security')
            }}
          >
            检查凭证安全
          </button>
        )}
      </fieldset>
      {trust && (
        <div className="trust">
          <ShieldCheck />
          <h2>确认主机指纹</h2>
          <p>
            首次连接 {trust.split('|')[1] ?? p.host + ':' + p.port}
            。请通过可信渠道核对以下指纹，确认后才会发送认证信息。
          </p>
          <code>{trust.split('|')[0]}</code>
          <div className="actions">
            <button type="button" className="plain" onClick={() => challenge('')}>
              返回
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void run(test ? 'test' : 'connect', trust)}
            >
              信任并继续
            </button>
          </div>
        </div>
      )}
    </form>
  )
}
export function HostKeys() {
  const { edit, book } = useSessions()
  const [confirm, setConfirm] = useState('')
  if (!Object.keys(book.pins).length) return null
  return (
    <>
      <h2>已信任的 SSH 主机</h2>
      <div className="box">
        {Object.entries(book.pins).map(([endpoint, hash]) => (
          <div className="row" key={endpoint}>
            <div>
              {endpoint}
              <small>{hash}</small>
            </div>
            <button
              className="plain bad"
              onClick={() => {
                if (endpoint === confirm)
                  void edit({ op: 'forget', endpoint })
                    .then(() => setConfirm(''))
                    .catch(() => {})
                else setConfirm(endpoint)
              }}
            >
              {endpoint === confirm ? '确认移除' : '移除指纹'}
            </button>
          </div>
        ))}
      </div>
    </>
  )
}
