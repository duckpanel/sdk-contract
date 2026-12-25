import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, test } from 'vitest'

const deviceOnly = /\bC-(API-1|AUTO-[123]|ID-[1345]|OPT-\d+|RETRY-4|TTL-7|ERR-[56]|PLAT-(1|[5-9]|1[1-3]))\b/

test.concurrent.each(['signals', 'per_request'])('reference server with %s', async mode => {
  const { stdout } = await promisify(execFile)(process.execPath,
    ['dist/cli.js', '--adapter', 'node test/reference-server/adapter.mjs'],
    { env: { ...process.env, REFERENCE_MODE: mode }, timeout: 150_000 }).catch(error => {
      throw new Error(error.stdout || error.message, { cause: error })
    })
  expect(stdout).not.toMatch(/^FAIL /m)
  expect(stdout).not.toMatch(deviceOnly)
  expect(stdout).toContain('PASS C-AUTO-4\n')
  for (const id of [2, 4]) expect(stdout).toContain(`PASS C-GRP-${id}\n`)
  expect(stdout).toContain('PASS C-TIME-3\n')
  for (const id of [1, 2, 3]) expect(stdout).toContain(`PASS C-END-${id}\n`)
  expect(stdout.match(/^SKIP .+$/gm) ?? []).toEqual(
    mode === 'signals' ? ['SKIP C-SRV-8 missing capability per_request'] : [])
  for (let i = 1; i <= 11; i++) {
    if (i === 8 && mode === 'signals') continue
    expect(stdout).toContain(`PASS C-SRV-${i}\n`)
  }
}, 160_000)

test('the server rejects page before init', () => {
  const output = execFileSync(process.execPath, ['test/reference-server/adapter.mjs'], {
    input: JSON.stringify({ id: 1, cmd: 'page', url: 'https://shop.example/' }) + '\n',
    encoding: 'utf8',
  })
  expect(JSON.parse(output.trim().split('\n').at(-1)!)).toEqual({ id: 1, ok: false, error: 'unsupported' })
})

test('a server SDK built before the 1.3 event additions sees only PASS and SKIP', async () => {
  const { stdout } = await promisify(execFile)(process.execPath,
    ['dist/cli.js', '--adapter', 'node test/reference-server/adapter.mjs --k11'],
    { timeout: 150_000 }).catch(error => {
      throw new Error(error.stdout || error.message, { cause: error })
    })
  expect(stdout).not.toMatch(/^FAIL /m)
  expect(stdout).toContain('SKIP C-GRP-4 missing capability groups\n')
}, 160_000)
