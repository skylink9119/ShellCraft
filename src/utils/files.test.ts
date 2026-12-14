import { it, expect } from 'vitest'
import { cdCommand, crumbs, language, oscPath, validPath, formatSize } from './files'
it('accepts encoded OSC 7 paths but never control codes or a local Windows path', () => {
  expect(oscPath('file://host/a%20b/%E4%B8%AD')).toBe('/a b/中')
  expect(oscPath('file:///tmp/%25')).toBe('/tmp/%')
  for (const value of [
    'file://host/tmp/%0aquit',
    'file://host/%zz',
    'file://host/x%5Cy',
    'https://example.org/x',
  ])
    expect(oscPath(value)).toBeUndefined()
  expect(validPath('C:\\Users\\foo')).toBe(false)
})
it('preserves POSIX path segments as literal cd arguments', () => {
  expect(cdCommand("/tmp/a'b $v")).toBe("cd '/tmp/a'\\''b $v'")
  expect(() => cdCommand('/x\ry')).toThrow()
  expect(crumbs('/tmp/空 格').map((v) => v.path)).toEqual(['/', '/tmp', '/tmp/空 格'])
  expect(formatSize(1048576)).toBe('1 MiB')
})
it('maps filenames and configuration directories to CodeMirror languages', () => {
  expect(
    [
      'app.yml',
      'package.json',
      'Dockerfile.dev',
      '/etc/nginx/sites-enabled/a',
      'foo.ini',
      'hello.py',
      'main.js',
      'script.sh',
      'config.unknown',
    ].map(language),
  ).toEqual(['YAML', 'JSON', 'Dockerfile', 'Nginx', 'INI', 'Python', 'JavaScript', 'Shell', '纯文本'])
})
