import type { OS } from '../types/ipc'
export const bindings = {
  palette: ['命令面板', 'k'],
  sidebar: ['切换侧栏', 'b'],
  log: ['切换活动日志', 'j'],
  settings: ['偏好设置', ','],
  shortcuts: ['快捷键', '/'],
  ai: ['AI 助手', 'i'],
  copy: ['复制', 'c'],
  paste: ['粘贴', 'v'],
} as const
export type Action = keyof typeof bindings
export const active = ['palette', 'sidebar', 'log', 'settings', 'shortcuts'] as const
type Stroke = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'defaultPrevented'
>

function shifted(os: OS, action: Action, terminal = false) {
  return (
    os !== 'macos' &&
    (action === 'copy' ||
      action === 'paste' ||
      (terminal && ['palette', 'sidebar', 'log', 'ai'].includes(action)))
  )
}
export function keys(os: OS, action: Action, terminal = false) {
  return [
    os === 'macos' ? '⌘' : 'Ctrl',
    ...(shifted(os, action, terminal) ? ['Shift'] : []),
    bindings[action][1].toUpperCase(),
  ]
}
export function match(
  os: OS,
  e: Stroke,
  terminal: boolean,
  ctrlClipboard?: { hasSelection: boolean },
): Action | undefined {
  if (e.isComposing || e.defaultPrevented || e.altKey) return
  const key = e.key.toLowerCase()
  if (terminal && ctrlClipboard && e.ctrlKey && !e.metaKey && !e.shiftKey) {
    if (key === 'c' && ctrlClipboard.hasSelection) return 'copy'
    if (key === 'v') return 'paste'
  }
  if (os === 'macos' ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return
  if (e.ctrlKey && !e.shiftKey && ['c', 'v', 'd', 'z', 'r'].includes(key)) return
  return (Object.keys(bindings) as Action[]).find((action) => {
    if ((action === 'copy' || action === 'paste') && !terminal) return false
    return bindings[action][1] === key && e.shiftKey === shifted(os, action, terminal)
  })
}
