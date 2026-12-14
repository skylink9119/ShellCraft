import { expect, it } from 'vitest'
import { expand, fields, defaults } from './snippets'
import { sameTargets, validTargets, keyboardInput } from './route'
it('expands every occurrence once and preserves replacement metacharacters', () => {
  expect(fields('echo {{a}} {{ b }} {{a}}')).toEqual(['a', 'b'])
  expect(expand('echo {{a}} {{a}}', { a: "$& it's {{a}}" })).toBe(
    "echo '$& it'\\''s {{a}}' '$& it'\\''s {{a}}'",
  )
  expect(expand('journalctl -u {{service}} -n {{lines}}', { service: 'a; echo x', lines: '5' })).toBe(
    "journalctl -u 'a; echo x' -n '5'",
  )
})
it('checks the builtins and rejects missing values, ambiguous contexts and controls', () => {
  for (const item of defaults) fields(item.command)
  for (const s of ["echo '{{a}}'", 'echo x{{a}}', 'echo {{2}}', 'echo x\\ {{a}}', 'echo\nid'])
    expect(() => fields(s)).toThrow()
  for (const a of ['', '\r', '\x1b', '\u202e']) expect(() => expand('{{a}}', { a })).toThrow()
  expect(() => expand('echo {{constructor}}', {})).toThrow()
  expect(expand('printf "%s" "$USER"', {})).toBe('printf "%s" "$USER"')
})
it('pins recipients and requires an active, distinct and completely ready selection', () => {
  const ready = (id: string) => ['a', 'b'].includes(id)
  expect(validTargets(['a', 'b'], 'a', ready)).toBe(true)
  expect(validTargets(['a', 'b'], 'c', ready)).toBe(false)
  expect(validTargets(['a', 'a'], 'a', ready)).toBe(false)
  expect(validTargets(['a', 'c'], 'a', ready)).toBe(false)
  expect(sameTargets(['a', 'b'], ['a'])).toBe(false)
  expect(sameTargets(['a', 'b'], ['a', 'c'])).toBe(false)
})
it('keeps terminal reports local while preserving keyboard input', () => {
  for (const s of [
    '\x1b[?1;2c',
    '\x1b[23;2R',
    '\x1b[0n',
    '\x1b]10;rgb:0000/0000/0000\x07',
    '\x1b[I',
    '\x1b[<1;3;5M',
  ])
    expect(keyboardInput(s)).toBe(false)
  for (const s of ['中文', '\x03', '\x04', '\x1a', '\x12', '\x1b[A', '\x1b[3~', '\r'])
    expect(keyboardInput(s)).toBe(true)
})
