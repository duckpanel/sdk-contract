import { spawnSync } from 'node:child_process'
import { expect, test } from 'vitest'

test('help and missing adapter show the same usage', () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' })
  const help = run('--help')
  expect(help.status).toBe(0)
  expect(help.stdout).toMatch(/Usage: sdk-conformance .*--adapter/)
  const missing = run()
  expect(missing.status).toBe(2)
  expect(missing.stderr).toBe(help.stdout)
})
