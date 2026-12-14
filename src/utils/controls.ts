const control = /[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/
export function needsConfirmation(text: string) {
  return control.test(text)
}
export function visibleControls(text: string) {
  return text.replace(
    new RegExp(control.source, 'g'),
    (c) =>
      '⟨U+' +
      c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') +
      '⟩' +
      (c === '\n' ? '\n' : ''),
  )
}
