// Only mirror text, control keys and keyboard escape sequences. Device replies,
// focus events, mouse reports and OSC responses belong to the original PTY.
export function keyboardInput(text: string) {
  if (!text.includes('\x1b')) return true
  return (
    /^\x1b(?:[^\[\]OP_^]|O[A-DFHP-S]|\[(?:[0-9;]*[A-DFHZ~]|[a-z]))?$/.test(text) &&
    !/^\x1b\[[\d;]*[cnmt]$/.test(text)
  )
}
export function validTargets(ids: string[], focus: string, ready: (id: string) => boolean) {
  return ids.length >= 2 && ids.includes(focus) && new Set(ids).size === ids.length && ids.every(ready)
}
export function sameTargets(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, i) => b[i] === id)
}
