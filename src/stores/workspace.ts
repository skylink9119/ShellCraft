import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Environment, VaultState } from '../types/ipc'
import { call, desktop, failure } from '../utils/ipc'

export type Page = `ssh:${string}` | 'welcome' | 'system' | 'security' | 'shortcuts' | 'settings'
export const accents = ['mint', 'cyan', 'blue', 'indigo', 'violet', 'rose', 'coral', 'amber'] as const
export const appThemes = [
  'system',
  'obsidian',
  'midnight',
  'slate',
  'nord',
  'espresso',
  'light',
  'paper',
] as const
export type AppTheme = (typeof appThemes)[number]
export type Accent = (typeof accents)[number]
export const defaults = {
  theme: 'obsidian' as AppTheme,
  glassSidebar: true,
  sidebar: true,
  snippets: false,
  aiPanel: false,
  aiProvider: '',
  aiWidth: 340,
  rightWidth: 286,
  monitorHeight: 260,
  fileHeight: 276,
  log: true,
  width: 246,
  height: 152,
  accent: 'mint' as Accent,
  selectCopy: false,
  rightPaste: false,
  ctrlClipboard: true,
}
type Preferences = typeof defaults
export function mergePreferences<T extends Preferences>(saved: unknown, current: T): T {
  const result = { ...current }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return result
  for (const name of Object.keys(defaults) as (keyof Preferences)[]) {
    if (!Object.hasOwn(saved, name)) continue
    const value = (saved as Record<string, unknown>)[name]
    if (typeof value !== typeof defaults[name]) continue
    if (typeof value === 'number' && (!Number.isFinite(value) || value <= 0)) continue
    if (name === 'accent' && !accents.some((c) => c === value)) continue
    if (name === 'theme' && !appThemes.some((t) => t === value)) continue
    Object.assign(result, { [name]: value })
  }
  return result
}
export function partializePreferences(state: Preferences) {
  return Object.fromEntries(Object.keys(defaults).map((k) => [k, state[k as keyof Preferences]]))
}
export const usePreferences = create<Preferences & { set: (part: Partial<Preferences>) => void }>()(
  persist((set) => ({ ...defaults, set: (part) => set(part) }), {
    name: 'shellcraft.ui.v1',
    partialize: (state) => partializePreferences(state),
    merge: (saved, current) => mergePreferences(saved, current),
  }),
)
type Line = { at: string; tag: string; text: string; error: boolean }
interface Workspace {
  page: Page
  tabs: Page[]
  palette: boolean
  busy: boolean
  env?: Environment
  lines: Line[]
  go: (page: Page) => void
  close: (page: Page) => void
  showPalette: (show: boolean) => void
  refresh: () => Promise<void>
  updateVault: (status: VaultState) => void
  write: (tag: string, text: string, error?: boolean) => void
  clear: () => void
}
export const agentText = { reachable: '可连接', unavailable: '无法连接', unconfigured: '未配置' }
export const osText = { macos: 'macOS', windows: 'Windows', linux: 'Linux' }
export const provider = { macos: 'Keychain', windows: 'Credential Manager', linux: 'Secret Service' }
export const configText = (env: Environment) =>
  env.configExists === null ? '无法检查' : env.configExists ? '已找到' : '未找到'
export const useWorkspace = create<Workspace>((set, get) => ({
  page: 'welcome',
  tabs: ['welcome'],
  palette: false,
  busy: false,
  lines: [],
  go: (page) =>
    set((s) => ({ page, tabs: s.tabs.includes(page) ? s.tabs : [...s.tabs, page], palette: false })),
  close: (page) =>
    set((s) => {
      if (page === 'welcome') return {}
      const tabs = s.tabs.filter((p) => p !== page)
      return {
        tabs,
        page: s.page === page ? (tabs[Math.max(0, s.tabs.indexOf(page) - 1)] ?? 'welcome') : s.page,
      }
    }),
  showPalette: (palette) => set({ palette }),
  clear: () => set({ lines: [] }),
  write: (tag, text, error = false) =>
    set((s) => ({
      lines: [...s.lines.slice(-99), { tag, text, error, at: new Date().toTimeString().slice(0, 8) }],
    })),
  updateVault: (vault) => set((s) => (s.env ? { env: { ...s.env, vault } } : {})),
  refresh: async () => {
    if (get().busy) return
    const { write } = get()
    if (!desktop) {
      write('Web', '浏览器预览模式，原生能力仅在桌面端可用')
      return
    }
    set({ busy: true })
    try {
      const env = await call('environment')
      set({ env })
      write('Core', `ShellCraft v${env.version}  ·  ${osText[env.os]} / ${env.arch}`)
      write('SSH', `OpenSSH 配置${configText(env)}  ·  SSH Agent ${agentText[env.agent]}`)
      write(
        'Vault',
        env.os === 'linux'
          ? `系统凭据库为 ${provider[env.os]}  ·  本地保险库${vaultText[env.vault]}`
          : `系统凭据库为 ${provider[env.os]}`,
      )
    } catch (e) {
      write('Core', failure(e), true)
    } finally {
      set({ busy: false })
    }
  },
}))
export const vaultText = { absent: '未创建', locked: '已锁定', unlocked: '已解锁' }
