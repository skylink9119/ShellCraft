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
