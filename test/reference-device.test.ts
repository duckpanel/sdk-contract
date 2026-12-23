import { expect, test } from 'vitest'
import { run } from '../src/runner.js'
import { scenarios } from '../src/scenarios/index.js'

test('reference device passes every contract 1.3 device scenario', async () => {
  const device = scenarios.filter(s => s.minContract === '1.3' && (s.profiles ?? ['device']).includes('device'))
  const lines: string[] = []
  const result = await run('node test/reference-device/adapter.mjs', device, line => lines.push(line))
  expect(lines.filter(line => /^(FAIL|SKIP) /.test(line))).toEqual([])
  expect(result).toBe(0)
  for (const rule of new Set(device.flatMap(s => s.rules))) expect(lines).toContain('PASS ' + rule)
}, 150_000)
