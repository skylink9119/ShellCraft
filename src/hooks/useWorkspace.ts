import { sessionIdOf } from '../utils/page'
import { useSessions } from '../stores/sessions'
import { showInline } from '../stores/ai'
import { panel, toggleFiles } from '../stores/files'
import { useEffect } from 'react'
import { usePreferences, useWorkspace } from '../stores/workspace'
import { fallbackOS } from '../utils/ipc'
import { match, type Action } from '../utils/shortcuts'
export function perform(action: Action) {
  const { showPalette, palette, go } = useWorkspace.getState()
  const prefs = usePreferences.getState()
  if (action === 'ai') {
    showPalette(false)
    showInline()
  } else if (action === 'palette') showPalette(!palette)
  else if (action === 'sidebar' || action === 'log') {
    const id = sessionIdOf(useWorkspace.getState().page)
    const zoomed = useSessions.getState().sessions[id]?.zoomed
    if (action === 'log' && zoomed) useSessions.getState().patch(id, () => ({ zoomed: false }))
    if (action === 'log' && panel(id).open) {
      toggleFiles(id)
      prefs.set({ log: true })
    } else prefs.set({ [action]: (action === 'log' && zoomed) || !prefs[action] })
    showPalette(false)
  } else if (action === 'settings' || action === 'shortcuts') go(action)
  else return false
  return true
}
export function useBindings() {
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (document.querySelector('.sessionDialog[open]')) return
      const { env } = useWorkspace.getState()
      const action = match(
        env?.os ?? fallbackOS,
        e,
        e.target instanceof Element && !!e.target.closest('[data-terminal]'),
      )
      if (action && !e.repeat && perform(action)) e.preventDefault()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
}
