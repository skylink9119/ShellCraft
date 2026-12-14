import { describe, expect, it, vi } from 'vitest'
import type { Environment } from '../types/ipc'
import { useWorkspace } from './workspace'

const environment = vi.hoisted(() => vi.fn<() => Promise<Environment>>())
vi.mock('../utils/ipc', () => ({ desktop: true, call: environment, failure: String }))

describe('credential provider activity', () => {
  it.each([
    ['macos', '系统凭据库为 Keychain'],
    ['windows', '系统凭据库为 Credential Manager'],
    ['linux', '系统凭据库为 Secret Service  ·  本地保险库未创建'],
  ] as const)('reports only available backends on %s', async (os, expected) => {
    environment.mockResolvedValueOnce({
      os,
      vault: 'absent',
      version: 'test',
      arch: 'test',
      agent: 'unavailable',
      sshConfig: null,
      configExists: null,
    })
    const { clear, refresh } = useWorkspace.getState()
    clear()
    await refresh()
    const lines = useWorkspace.getState().lines.filter((line) => line.tag === 'Vault')
    expect(lines.map((line) => line.text)).toEqual([expected])
  })
})
