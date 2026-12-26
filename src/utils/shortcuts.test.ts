import { describe, expect, it } from 'vitest'
import { keys, match } from './shortcuts'
const press = (key: string, metaKey = false, shiftKey = false) => ({
  key,
  metaKey,
  ctrlKey: !metaKey,
  shiftKey,
  altKey: false,
  isComposing: false,
  defaultPrevented: false,
})
describe.each(['macos', 'linux', 'windows'] as const)('%s', (os) => {
  const mac = os === 'macos'
  it('leaves control signals alone', () => {
    for (const key of ['c', 'v', 'd', 'z', 'r', 'b', 'i', 'k', 'j'])
      expect(match(os, press(key), true)).toBeUndefined()
  })
  it('copies only with a selection and keeps Ctrl+C available for interrupts', () => {
    const selected = { hasSelection: true }
    const empty = { hasSelection: false }
    expect(match(os, press('C'), true, selected)).toBe('copy')
    expect(match(os, press('c'), true, empty)).toBeUndefined()
    expect(match(os, press('v'), true, selected)).toBe('paste')
    expect(match(os, press('V'), true, empty)).toBe('paste')
    for (const key of ['d', 'z', 'r', 'b', 'i', 'k', 'j'])
      expect(match(os, press(key), true, selected)).toBeUndefined()
  })
  it('leaves Ctrl+C/V to other inputs, the IME and previously handled events', () => {
    const selected = { hasSelection: true }
    for (const key of ['c', 'v']) {
      expect(match(os, press(key), false, selected)).toBeUndefined()
      for (const flag of ['isComposing', 'altKey', 'defaultPrevented', 'metaKey']) {
        expect(match(os, { ...press(key), [flag]: true }, true, selected)).toBeUndefined()
      }
    }
  })
  it('scopes clipboard to a terminal', () => {
    for (const key of ['c', 'v']) {
      const e = press(key, mac, !mac)
      expect(match(os, e, true)).toBe(key === 'c' ? 'copy' : 'paste')
      expect(match(os, e, false)).toBeUndefined()
    }
    expect(keys(os, 'copy')).toEqual(mac ? ['⌘', 'C'] : ['Ctrl', 'Shift', 'C'])
  })
  it('matches primary shortcuts outside IME and respects consumed input', () => {
    expect(match(os, press('K', mac, !mac), true)).toBe('palette')
    expect(match(os, press('i', mac, !mac), true)).toBe('ai')
    for (const key of ['b', 'k', 'j', 'i']) {
      expect(match(os, press(key, mac, !mac), true)).toBe(match(os, press(key, mac), false))
    }
    for (const flag of ['isComposing', 'altKey', 'defaultPrevented']) {
      expect(match(os, { ...press('k', mac), [flag]: true }, true)).toBeUndefined()
    }
  })
})
