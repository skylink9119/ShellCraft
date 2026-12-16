import { useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { usePreferences, useWorkspace, type AppTheme } from '../stores/workspace'
import { desktop } from '../utils/ipc'

export type ColorMode = Exclude<AppTheme, 'system'>
export type ColorScheme = 'light' | 'dark'

function media(query: string) {
  const media = typeof matchMedia === 'function' ? matchMedia(query) : undefined
  const subscribe = (change: () => void) => {
    media?.addEventListener('change', change)
    // WebKit can defer media events while the window is hidden.
    document.addEventListener('visibilitychange', change)
    return () => {
      media?.removeEventListener('change', change)
      document.removeEventListener('visibilitychange', change)
    }
  }
  const read = () => media?.matches ?? false
  return () => useSyncExternalStore(subscribe, read, () => false)
}
const useSystemLight = media('(prefers-color-scheme: light)')
const useReducedTransparency = media('(prefers-reduced-transparency: reduce)')
export function resolveMode(preference: AppTheme, light: boolean): ColorMode {
  return preference === 'system' ? (light ? 'light' : 'obsidian') : preference
}
export function isLightTheme(mode: ColorMode) {
  return mode === 'light' || mode === 'paper'
}
export function useColorMode(): ColorMode {
  return resolveMode(
    usePreferences((p) => p.theme),
    useSystemLight(),
  )
}
export function useColorScheme(): ColorScheme {
  return isLightTheme(useColorMode()) ? 'light' : 'dark'
}
export function useAppearance() {
  useLayoutEffect(() => {
    const sync = () => {
      document.documentElement.dataset.suspended = String(document.hidden)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  const theme = useColorMode()
  const preference = usePreferences((p) => p.theme)
  const tint = usePreferences((p) => p.accent)
  const enabled = usePreferences((p) => p.glassSidebar && p.sidebar)
  const mac = useWorkspace((s) => s.env?.os === 'macos')
  const reduced = useReducedTransparency()
  const [available, allow] = useState(true)
  const glass = desktop && mac && enabled && !reduced && available
  const scheme: ColorScheme = isLightTheme(theme) ? 'light' : 'dark'
  const native = preference === 'system' ? null : scheme
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.dataset.scheme = scheme
    root.dataset.accent = tint
    root.dataset.glass = String(glass)
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', scheme)
  }, [theme, scheme, tint, glass])
  useLayoutEffect(() => {
    if (!desktop) return
    let current = true
    void getCurrentWindow()
      .setTheme(native)
      .then(
        () => {
          if (current) allow(true)
        },
        () => {
          if (current) {
            allow(false)
            useWorkspace.getState().write('Window', '无法同步系统窗口外观，已使用实底侧栏', true)
          }
        },
      )
    return () => {
      current = false
    }
  }, [native])
  return { theme, scheme, glass }
}
