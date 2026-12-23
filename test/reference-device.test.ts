import { expect, test } from 'vitest'
import { run } from '../src/runner.js'
import { scenarios } from '../src/scenarios/index.js'
import { hangs } from '../src/scenarios/hangs.js'

test('reference device passes every contract 1.3 device scenario', async () => {
  const device = scenarios.filter(s => s.minContract === '1.3' && (s.profiles ?? ['device']).includes('device'))
  const lines: string[] = []
  const result = await run('node test/reference-device/adapter.mjs', device, line => lines.push(line))
  expect(lines.filter(line => /^(FAIL|SKIP) /.test(line))).toEqual([])
  expect(result).toBe(0)
  for (const rule of new Set(device.flatMap(s => s.rules))) expect(lines).toContain('PASS ' + rule)
}, 150_000)

test('number-only hangs skip scenarios that need a main-thread stack', async () => {
  const device = [...hangs, scenarios.find(s => s.id === 'not on hangs')!]
  const lines: string[] = []
  const result = await run('node test/reference-device/adapter.mjs --hang-number', device, line => lines.push(line))
  expect(lines).toEqual([
    'PASS C-PERF-1',
    'SKIP C-HANG-1 missing capability hang_errors',
    'PASS C-PERF-6',
    'PASS C-HANG-2',
    'SKIP C-ATT-2 missing capability hang_errors',
  ])
  expect(result).toBe(0)
}, 150_000)
