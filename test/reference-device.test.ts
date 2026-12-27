import { expect, test } from 'vitest'
import { run } from '../src/runner.js'
import { scenarios } from '../src/scenarios/index.js'
import { hangs } from '../src/scenarios/hangs.js'
import { attachments } from '../src/scenarios/attachments.js'
import { errors } from '../src/scenarios/errors.js'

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

test('exit records respect disabled error capture', async () => {
  const off = hangs.filter(s => s.id === 'off')
  const lines: string[] = []
  const adapter = 'node test/reference-device/adapter.mjs'
  expect(await run(adapter, off, line => lines.push(line))).toBe(0)
  expect(lines).toEqual(['PASS C-HANG-2'])

  lines.length = 0
  expect(await run(adapter + ' --exit-ignores-capture', off, line => lines.push(line))).toBe(1)
  expect(lines).toEqual([expect.stringMatching(/^FAIL C-HANG-2 /)])
}, 150_000)

test('attachment callback flags must match the error report', async () => {
  const veto = attachments.filter(s => s.id === 'veto')
  const lines: string[] = []
  const adapter = 'node test/reference-device/adapter.mjs'
  expect(await run(adapter + ' --fatal-unhandled', veto, line => lines.push(line))).toBe(0)
  expect(lines).toEqual(['PASS C-ATT-4'])

  lines.length = 0
  expect(await run(adapter + ' --info-disagrees', veto, line => lines.push(line))).toBe(1)
  expect(lines).toEqual([expect.stringMatching(/^FAIL C-ATT-4 /)])
}, 150_000)

test('screenshots without logs still exercise the attachment veto', async () => {
  const veto = attachments.filter(s => s.rules.includes('C-ATT-4'))
  const lines: string[] = []
  const result = await run('node test/reference-device/adapter.mjs --no-logs', veto, line => lines.push(line))
  expect(lines).toEqual(['PASS C-ATT-4'])
  expect(result).toBe(0)
}, 150_000)

test('previous-run scenarios fail the new run\'s values or time and skip without the capability', async () => {
  const previous = errors.filter(s => s.id.startsWith('previous run after '))
  expect(previous.map(s => s.id)).toEqual(['previous run after crash', 'previous run after hang', 'previous run after exit'])
  const adapter = 'node test/reference-device/adapter.mjs'
  const lines: string[] = []
  const runWith = async (flags: string, ids: string[]) => {
    lines.length = 0
    return run(adapter + flags, previous.filter(s => ids.includes(s.id)), line => lines.push(line))
  }
  expect(await runWith(' --recover-unsaved', previous.map(s => s.id))).toBe(0)
  expect(lines).toEqual(['PASS C-ERR-6'])
  expect(await runWith(' --recover-now', ['previous run after crash'])).toBe(1)
  expect(lines).toEqual([expect.stringMatching(/^FAIL C-ERR-6 previous run after crash: time /)])
  expect(await runWith(' --recover-now', ['previous run after exit'])).toBe(1)
  expect(lines).toEqual([expect.stringMatching(/^FAIL C-ERR-6 previous run after exit: time /)])
  expect(await runWith(' --recover-new-run', ['previous run after exit'])).toBe(1)
  expect(lines).toEqual([expect.stringMatching(/^FAIL C-ERR-6 previous run after exit: \$release /)])
  expect(await runWith(' --recover-new-environment', ['previous run after hang'])).toBe(1)
  expect(lines).toEqual([expect.stringMatching(/^FAIL C-ERR-6 previous run after hang: \$environment /)])
  expect(await runWith(' --no-previous-run', previous.map(s => s.id))).toBe(0)
  expect(lines).toEqual(['SKIP C-ERR-6 missing capability previous_run'])
}, 150_000)

test('previous run accounts are required on recovered reports', async () => {
  const previous = scenarios.filter(s => s.id.startsWith('previous run accounts after '))
  const lines: string[] = []
  const adapter = 'node test/reference-device/adapter.mjs'
  expect(await run(adapter, previous, line => lines.push(line))).toBe(0)
  expect(lines).toEqual(['PASS C-GRP-3'])
  lines.length = 0
  expect(await run(adapter + ' --recover-unsaved', [previous[0]], line => lines.push(line))).toBe(1)
  expect(lines).toEqual([expect.stringMatching(/^FAIL C-GRP-3 /)])
  lines.length = 0
  expect(await run(adapter + ' --no-previous-run', [previous[0]], line => lines.push(line))).toBe(0)
  expect(lines).toEqual(['SKIP C-GRP-3 missing capability previous_run'])
}, 150_000)

test('per-call group edges detects invalid groups on server events', async () => {
  const selected = scenarios.filter(s => s.id === 'per-call group edges')
  const server = 'node test/reference-server/adapter.mjs'
  const lines: string[] = []
  expect(await run(server, selected, line => lines.push(line))).toBe(0)
  expect(lines).toEqual(['PASS C-GRP-4', 'PASS C-GRP-2'])
  const failures: string[] = []
  const result = await run(server + ' --groups-keep-invalid', selected, line => failures.push(line))
  expect(failures[0]).toMatch(/^FAIL C-GRP-4 /)
  expect(result).toBe(1)
})

test.each([
  ['groups on every event', ['PASS C-GRP-1']],
  ['group id length', ['PASS C-GRP-2']],
  ['groups while opted out', ['PASS C-GRP-3']],
])('%s passes on the reference device', async (id, expected) => {
  const selected = scenarios.filter(s => s.id === id)
  const lines: string[] = []
  expect(await run('node test/reference-device/adapter.mjs', selected, line => lines.push(line))).toBe(0)
  expect(lines).toEqual(expected)
})

test.each([
  ['groups on every event', 'groups', '--groups-on-timing', 'C-GRP-1'],
  ['group id length', 'groups', '--groups-utf16-length', 'C-GRP-2'],
  ['groups while opted out', 'groups', '--groups-while-out', 'C-GRP-3'],
  ['groups', 'groups', '--groups-forget-on-restart', 'C-GRP-1'],
  ['session mark', 'session_start', '--mark-every-event', 'C-ID-5'],
  ['release on events', 'release_on_events', '--production-environment', 'C-AUTO-4'],
])('%s detects a broken adapter', async (id, capability, flag, rule) => {
  const selected = scenarios.filter(s => s.id === id)
  expect(selected[0]?.needs).toContain(capability)
  expect(selected[0].minContract).toBe('1.3')
  const lines: string[] = []
  expect(await run('node test/reference-device/adapter.mjs ' + flag, selected, line => lines.push(line))).toBe(1)
  expect(lines[0].startsWith('FAIL ' + rule + ' ')).toBe(true)
})

test.each([
  ['--frustration-text', 'rage click', 'C-FRU-2'],
  ['--no-frustration-cap', 'frustration caps', 'C-FRU-3'],
])('%s fails its frustration rule', async (flag, id, rule) => {
  const lines: string[] = []
  const selected = scenarios.filter(s => s.id === id)
  expect(await run('node test/reference-device/adapter.mjs ' + flag, selected, line => lines.push(line))).toBe(1)
  expect(lines.some(line => line.startsWith('FAIL ' + rule + ' '))).toBe(true)
})

test.each([
  ['session mark', 'device', 'session_start', 'C-ID-5'],
  ['session mark after refused event', 'device', 'session_start', 'C-ID-5'],
  ['session mark on app start', 'device', 'session_start', 'C-ID-5'],
  ['reserved properties', 'device', 'session_start', 'C-WIRE-4'],
  ['release on events', 'device', 'release_on_events', 'C-AUTO-4'],
  ['release on events', 'server', 'release_on_events', 'C-AUTO-4'],
  ['release on performance events', 'device', 'release_on_events', 'C-AUTO-4'],
  ['screen on events', 'device', 'screen_on_events', 'C-PERF-7'],
  ['groups', 'device', 'groups', 'C-GRP-1', 'C-GRP-3'],
  ['groups on every event', 'device', 'groups', 'C-GRP-1'],
  ['groups while opted out', 'device', 'groups', 'C-GRP-3'],
  ['previous run accounts after crash', 'device', 'groups', 'C-GRP-3'],
  ['previous run accounts after hang', 'device', 'groups', 'C-GRP-3'],
  ['previous run accounts after exit', 'device', 'groups', 'C-GRP-3'],
  ['group limits', 'device', 'groups', 'C-GRP-2'],
  ['group id length', 'device', 'groups', 'C-GRP-2'],
  ['per-call groups', 'server', 'groups', 'C-GRP-4', 'C-GRP-2'],
  ['per-call group edges', 'server', 'groups', 'C-GRP-4', 'C-GRP-2'],
  ['web source', 'device', 'web_source', 'C-PLAT-15'],
  ['same-host referrer', 'device', 'web_source', 'C-PLAT-15'],
  ['rage click', 'device', 'rage_click', 'C-FRU-1', 'C-FRU-2'],
  ['not a rage click', 'device', 'rage_click', 'C-FRU-1'],
  ['frustration caps', 'device', 'rage_click', 'C-FRU-3'],
  ['frustration switches', 'device', 'rage_click', 'C-FRU-3'],
  ['dead click', 'device', 'dead_click', 'C-FRU-1'],
  ['group set refused', 'device', 'groups', 'C-WIRE-4'],
  ['group set refused', 'server', 'groups', 'C-WIRE-4'],
  ['frustration refused with rage_click', 'device', 'rage_click', 'C-WIRE-4'],
  ['frustration refused with dead_click', 'device', 'dead_click', 'C-WIRE-4'],
])('%s skips on the K11 %s adapter', async (id, profile, capability, ...rules) => {
  const selected = scenarios.filter(s => s.id === id)
  expect(selected).toHaveLength(1)
  const lines: string[] = []
  const result = await run(`node test/reference-${profile}/adapter.mjs --k11`, selected, line => lines.push(line))
  expect(lines).toEqual(rules.map(rule => `SKIP ${rule} missing capability ${capability}`))
  expect(result).toBe(0)
})

test('reference device ignores calls before init', async () => {
  const early = scenarios.filter(s => s.id === 'before init')
  const lines: string[] = []
  expect(await run('node test/reference-device/adapter.mjs', early, line => lines.push(line))).toBe(0)
  expect(lines).toEqual(['PASS C-API-3'])
}, 60_000)

test('an SDK built before the 1.3 event additions sees only PASS and SKIP', async () => {
  const device = scenarios.filter(s => s.minContract === '1.3' && (s.profiles ?? ['device']).includes('device'))
  const lines: string[] = []
  const result = await run('node test/reference-device/adapter.mjs --k11', device, line => lines.push(line))
  expect(lines.filter(line => line.startsWith('FAIL '))).toEqual([])
  expect(result).toBe(0)
}, 150_000)
