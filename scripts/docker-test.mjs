import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const project = 'shellcraft-' + randomUUID()
const folder = mkdtempSync(join(tmpdir(), 'shellcraft-ssh-'))
const key = join(folder, 'client')
const env = { ...process.env }
function run(tool, args, print = false) {
  return execFileSync(tool, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    stdio: print ? 'inherit' : ['ignore', 'pipe', 'inherit'],
  })
}
function compose(...args) {
  return run('docker', ['compose', '-f', 'docker-compose.test.yml', '-p', project, ...args]).trim()
}
let attempted = false
try {
  run('ssh-keygen', ['-q', '-t', 'ed25519', '-C', 'shellcraft-test', '-N', '', '-f', key])
  env.SHELLCRAFT_TEST_PUBLIC_KEY = readFileSync(key + '.pub', 'utf8').trim()
  env.SHELLCRAFT_TEST_KEY = key
  compose('config', '--quiet')
  attempted = true
  compose('up', '--wait', '--wait-timeout', '100', '-d')
  const port = compose('port', 'entry', '2222').match(/^127\.0\.0\.1:(\d+)$/)
  if (!port) throw Error('Expected a loopback-only SSH port')
  env.SHELLCRAFT_TEST_PORT = port[1]
  for (const [name, variable] of [
    ['entry', 'SHELLCRAFT_TEST_HASH'],
    ['middle', 'SC_NEXT_HASH'],
    ['target', 'SC_END_HASH'],
  ]) {
    const fingerprint = compose(
      'exec',
      '-T',
      name,
      'ssh-keygen',
      '-E',
      'sha256',
      '-lf',
      '/config/ssh_host_keys/ssh_host_ed25519_key.pub',
    ).split(/\s+/)[1]
    if (!fingerprint?.startsWith('SHA256:')) throw Error('Missing host fingerprint for ' + name)
    env[variable] = fingerprint
  }
  run(
    'cargo',
    [
      'test',
      '--locked',
      '--manifest-path',
      'src-tauri/Cargo.toml',
      '--lib',
      'docker_stack',
      '--',
      '--ignored',
      '--nocapture',
    ],
    true,
  )
} finally {
  try {
    if (attempted) compose('down', '--volumes', '--timeout', '5')
  } finally {
    rmSync(folder, { recursive: true })
  }
}
