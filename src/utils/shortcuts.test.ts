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
    for (const key of ['c', 'd', 'z', 'r', 'b', 'i', 'k', 'j'])
      expect(match(os, press(key), true)).toBeUndefined()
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
