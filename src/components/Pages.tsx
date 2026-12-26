import { literalInput } from '../utils/literalInput'
import { configure } from '../stores/ai'
import { useState, type ReactNode } from 'react'
import { ArrowRight, Check, ChevronRight, LockKeyhole, RefreshCw, Terminal, Unlock } from 'lucide-react'
import {
  usePreferences,
  useWorkspace,
  agentText,
  configText,
  defaults,
  accents,
  appThemes,
  osText,
  provider,
  vaultText,
} from '../stores/workspace'
import { active, bindings } from '../utils/shortcuts'
import { call, desktop, failure } from '../utils/ipc'
import { perform } from '../hooks/useWorkspace'
import { Keys, pages, useOS } from './Chrome'
import { useSessions } from '../stores/sessions'
import { blank } from '../types/session'
import { HostKeys } from './sessions/Dialogs'
import { TerminalSettings } from './terminal/Appearance'
import { FileInput } from 'lucide-react'
import { Landscape } from './Landscape'

function Welcome() {
  const { go, env } = useWorkspace()
  const show = useSessions((s) => s.show)
  const quick = { ...pages, import: { name: '导入 SSH 配置', icon: FileInput } }
  const descriptions = {
    import: '从本机 OpenSSH 配置添加会话',
    system: '查看 SSH 配置和 Agent 状态',
    security: env?.os === 'linux' ? '检查系统密钥链与本地保险库' : '检查系统凭据库',
  }
  return (
    <div className="home">
      <div className="hero">
        <Landscape />
        <div className="heroContent">
          <div className="flex items-center gap-3">
            <h1>ShellCraft</h1>
            {env && <span>v{env.version}</span>}
          </div>
          <p>跨平台 SSH 工作台</p>
          <button className="primary" onClick={() => show({ kind: 'form', profile: blank() })}>
            <Terminal />
            新建 SSH 会话
            <ArrowRight />
          </button>
        </div>
      </div>
      <div className="columns">
        <div>
          <h2>快速开始</h2>
          <div className="quickList">
            {(['import', 'system', 'security'] as const).map((p) => {
              const { icon: Icon, name } = quick[p]
              return (
                <button
                  key={p}
                  className={'quick ' + p}
                  onClick={() => (p === 'import' ? show({ kind: 'import' }) : go(p))}
                >
                  <i>
                    <Icon />
                  </i>
                  <span>
                    {name}
                    <small>{descriptions[p]}</small>
                  </span>
                  <ChevronRight />
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <h2>常用快捷键</h2>
          <div className="hotList">
            {active.map((a) => (
              <button key={a} className="hot" onClick={() => perform(a)}>
                {bindings[a][0]}
                <Keys action={a} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
function Row({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="row">
      <div>
        {title}
        {sub && <small>{sub}</small>}
      </div>
      {children}
    </div>
  )
}
function System() {
  const { env, refresh, busy, go } = useWorkspace()
  return (
    <>
      <p>检查本机的 SSH 环境。只检测配置文件是否存在和 Agent 能否连接，不读取私钥或列举身份。</p>
      {env && (
        <div className="box">
          <Row title="操作系统">
            <code>
              {osText[env.os]} / {env.arch}
            </code>
          </Row>
          <Row title="OpenSSH 配置" sub={env.sshConfig ?? '未找到主目录'}>
            <span>{configText(env)}</span>
          </Row>
          <Row
            title="SSH Agent"
            sub={env.os === 'windows' ? 'Windows OpenSSH 命名管道' : 'SSH_AUTH_SOCK'}
          >
            <span className={env.agent === 'reachable' ? 'good' : ''}>{agentText[env.agent]}</span>
          </Row>
          <Row title="系统凭据库" sub={provider[env.os]}>
            <button className="plain" onClick={() => go('security')}>
              查看凭证安全
              <ChevronRight />
            </button>
          </Row>
        </div>
      )}
      <button className="primary" disabled={!desktop || busy} onClick={() => void refresh()}>
        <RefreshCw />
        {busy ? '检查中…' : '重新检查'}
      </button>
    </>
  )
}
function Security() {
  const { env, write, updateVault } = useWorkspace()
  const [probe, setProbe] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  if (!env) return <p>等待桌面环境信息。</p>
  const { vault, os } = env
  const create = vault === 'absent',
    unlocked = vault === 'unlocked'
  async function check() {
    setBusy(true)
    try {
      setProbe(
        (await call('credential_probe')) === 'native'
          ? '系统凭据库响应正常。'
          : '系统服务不可用，新凭证将使用本地保险库。',
      )
    } catch (e) {
      setProbe(failure(e) ?? '检查失败')
    } finally {
      setBusy(false)
    }
  }
  async function submit(form: HTMLFormElement) {
    const data = new FormData(form)
    if (create && data.get('password') !== data.get('confirm')) {
      setMessage('两次输入的密码不一致')
      return
    }
    setBusy(true)
    setMessage('')
    const password = String(data.get('password') ?? '')
    form.reset()
    try {
      const v = unlocked ? await call('vault_lock') : await call('vault_unlock', { password, create })
      updateVault(v)
      if (v === 'unlocked') {
        await configure({ op: 'list' }).catch((e) => write('AI', failure(e), true))
      }
      write('Vault', '本地保险库' + vaultText[v])
    } catch (e) {
      setMessage(failure(e) ?? '操作失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <p>凭证由 Rust 后端管理。系统检查只查询专用探测项，不读取已保存的 SSH 凭证或 API Key。</p>
      <div className="box">
        <Row title={provider[os]} sub={probe || '优先使用系统凭据库'}>
          <button className="plain" disabled={busy} onClick={() => void check()}>
            检查可用性
          </button>
        </Row>
      </div>
      <HostKeys />
      {os === 'linux' && (
        <>
          <h2>本地加密保险库</h2>
          <form
            className="box"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault()
              void submit(e.currentTarget)
            }}
          >
            <Row
              title="Argon2id + AES-256-GCM"
              sub="Linux 系统凭据库不可用时的备用存储。退出应用后自动锁定。"
            >
              <span className={unlocked ? 'good' : ''}>{vaultText[vault]}</span>
            </Row>
            {!unlocked && (
              <>
                {create && <p>创建空保险库需要至少 12 个字符。请妥善保管主密码，丢失后无法恢复。</p>}
                <label>
                  主密码
                  <input
                    {...literalInput}
                    type="password"
                    name="password"
                    autoComplete="off"
                    required
                    minLength={create ? 12 : 1}
                    maxLength={1024}
                  />
                </label>
                {create && (
                  <label>
                    确认主密码
                    <input
                      {...literalInput}
                      type="password"
                      name="confirm"
                      autoComplete="off"
                      required
                      minLength={12}
                      maxLength={1024}
                    />
                  </label>
                )}
              </>
            )}
            {message && (
              <p role="alert" className="bad">
                {message}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {unlocked ? <LockKeyhole /> : <Unlock />}
              {busy ? '处理中…' : unlocked ? '锁定保险库' : create ? '创建保险库' : '解锁保险库'}
            </button>
          </form>
        </>
      )}
    </>
  )
}
const ctrlHelp = '选中文字时按 Ctrl+C 复制，未选中时按 Ctrl+C 中断命令。按 Ctrl+V 粘贴。'
const switches = [
  ['sidebar', '显示侧栏'],
  ['glassSidebar', '侧栏毛玻璃效果', 'macOS 使用原生材质，降低透明度时自动切换为实底'],
  ['log', '显示活动日志'],
  ['ctrlClipboard', '终端 Ctrl+C 复制、Ctrl+V 粘贴', ctrlHelp + '使用 Vim 等需要 Ctrl+V 的程序时可关闭。'],
  ['selectCopy', '终端选中即复制'],
  ['rightPaste', '终端右键粘贴'],
] as const
function Settings() {
  const prefs = usePreferences()
  return (
    <>
      <section className="appearanceSettings" aria-label="工作区外观">
        <p>偏好设置仅保存在本机，工作区布局会自动保存。</p>
        <div className="themeChoices" role="group" aria-label="外观主题">
          {appThemes.map((theme, i) => (
            <button
              key={theme}
              aria-pressed={prefs.theme === theme}
              onClick={() => prefs.set({ theme })}
            >
              <span className="themeSample" data-preview={theme} aria-hidden>
                <i />
                <i />
                <i />
              </span>
              <span>
                {
                  ['跟随系统', '曜石黑', '午夜蓝', '石板灰', '北境极夜', '暖焙暗咖', '纯净浅色', '暖纸护眼'][
                    i
                  ]
                }
                {theme === prefs.theme && <Check />}
              </span>
            </button>
          ))}
        </div>
        <div className="box">
          <Row title="强调色">
            <div className="flex flex-wrap gap-3">
              {accents.map((color, i) => (
                <button
                  key={color}
                  className="swatch"
                  data-accent={color}
                  aria-pressed={prefs.accent === color}
                  aria-label={
                    ['薄荷绿', '冰川青', '天空蓝', '靛海蓝', '紫罗兰', '玫瑰红', '珊瑚橙', '琥珀金'][i]
                  }
                  onClick={() => prefs.set({ accent: color })}
                >
                  {prefs.accent === color && <Check />}
                </button>
              ))}
            </div>
          </Row>
          {switches.map(([field, label, sub]) => (
            <Row key={field} title={label} sub={sub ?? ''}>
              <button
                role="switch"
                aria-label={label}
                aria-checked={prefs[field]}
                className="switch"
                onClick={() => prefs.set({ [field]: !prefs[field] })}
              >
                <i />
              </button>
            </Row>
          ))}
        </div>
        <button className="plain" onClick={() => prefs.set(defaults)}>
          恢复默认偏好
        </button>
      </section>
      <section aria-label="终端外观">
        <TerminalSettings />
      </section>
    </>
  )
}
function Shortcuts() {
  const ctrlClipboard = usePreferences((s) => s.ctrlClipboard)
  const os = useOS()
  return (
    <>
      <p>当前平台为 {osText[os]}。按下组合键即可操作工作区。</p>
      <div className="box">
        {active.map((a) => (
          <Row key={a} title={bindings[a][0]}>
            <Keys action={a} />
          </Row>
        ))}
      </div>
      <h2>终端快捷键</h2>
      <p>{ctrlClipboard ? ctrlHelp : 'Ctrl+C 和 Ctrl+V 会发送到远端。可在偏好设置中开启复制和粘贴。'}</p>
      <p>
        含换行或控制字符的粘贴需要确认。查找请使用 {os === 'macos' ? '⌘F' : 'Ctrl+Shift+F'}。
        {os !== 'macos' && '终端内的工作区操作使用 Ctrl+Shift+K/B/J/I，Ctrl+K/B/J/I 会发送到远端。'}
      </p>
      <div className="box">
        {(['copy', 'paste', 'ai'] as const).map((a) => (
          <Row key={a} title={bindings[a][0]}>
            <Keys action={a} />
          </Row>
        ))}
      </div>
    </>
  )
}
export function Pages() {
  const page = useWorkspace((s) => s.page)
  if (!(page in pages)) return null
  const key = page as keyof typeof pages
  const View = {
    welcome: Welcome,
    security: Security,
    system: System,
    shortcuts: Shortcuts,
    settings: Settings,
  }[key]
  return (
    <main key={page}>
      {page === 'welcome' ? (
        <Welcome />
      ) : (
        <article>
          <h1>{pages[key].name}</h1>
          {!desktop && (page === 'system' || page === 'security') && (
            <p>浏览器预览未连接原生后端，请启动桌面应用。</p>
          )}
          <View />
        </article>
      )}
    </main>
  )
}
