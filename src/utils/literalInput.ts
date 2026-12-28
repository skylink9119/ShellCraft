// SSH identities, paths and command arguments are case-sensitive.
export const literalInput = {
  autoCapitalize: 'none',
  autoCorrect: 'off',
  spellCheck: false,
} as const

export const literalAttributes = {
  autocapitalize: literalInput.autoCapitalize,
  autocorrect: literalInput.autoCorrect,
  spellcheck: String(literalInput.spellCheck),
}

// Reconnects, deferred paste and toolbar actions can finish while the user
// is typing in an unrelated editor. Keep that editor's insertion point.
export function canFocusTerminal() {
  return (
    !document.querySelector('dialog[open]') &&
    !document.activeElement?.matches(
      'input, select, textarea:not(.xterm-helper-textarea), [contenteditable=true]',
    )
  )
}
