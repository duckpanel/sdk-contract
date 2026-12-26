import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { scenarios } from '../src/scenarios/index.js'

test('scenarios cite existing rules and cover every non-native MUST', () => {
  const spec = readFileSync('SPEC.md', 'utf8')
  const rules = new Map([...spec.matchAll(/^\| (C-[A-Z]+-\d+) \| (MUST|SHOULD|MAY) \|/gm)]
    .map(([, id, level]) => [id, level] as const))
  expect(rules.size).toBe(108)
  const cited = new Set<string>()
  for (const scenario of scenarios) {
    expect(scenario.rules.length).toBeGreaterThan(0)
    for (const rule of scenario.rules) {
      expect(rules.has(rule), scenario.id + ' ' + rule).toBe(true)
      if ((scenario.profiles ?? ['device']).includes('device')) cited.add(rule)
    }
  }
  const native = spec.match(/^Native-only tests cover ([^.]+)\./m)?.[1].split(', ') ?? []
  expect([...rules].filter(([id, level]) =>
    level === 'MUST' && !id.startsWith('C-SRV-') && !id.startsWith('C-BUILD-') && id !== 'C-GRP-4' && !cited.has(id) && !native.includes(id))).toEqual([])
})

test('SPEC lists the five mandatory build steps before capabilities', () => {
  const spec = readFileSync('SPEC.md', 'utf8')
  const start = spec.search(/^## Build steps$/m)
  expect(start).toBeGreaterThanOrEqual(0)
  expect(start).toBeLessThan(spec.search(/^## Capabilities$/m))
  const section = spec.slice(start).split('\n## ')[0]
  expect(section).toContain('](fixtures/release-cases.json)')
  const rows = [...section.matchAll(/^\| (C-[^|]+) \| ([^|]+) \|/gm)]
  expect(rows.map(([, id, level]) => [id, level])).toEqual(
    [1, 2, 3, 4, 5].map(n => ['C-BUILD-' + n, 'MUST']))
})

test('built CLI runs scenarios and returns failures', () => {
  const result = spawnSync(process.execPath, ['dist/cli.js', '--adapter', 'false'], { encoding: 'utf8' })
  expect(result.stdout).toMatch(/FAIL C-API-1 /)
  expect(result.stdout).toMatch(/FAIL C-TTL-3 /)
  expect(result.status).toBe(1)
}, 60_000)

test('fixed conversions send the eight raw cases and reject a capped answer', async () => {
  const cases = JSON.parse(readFileSync('fixtures/ttl-cases.json', 'utf8'))
  const scenario = scenarios.find(s => s.rules.includes('C-TTL-3'))!
  const calls: unknown[] = []
  const adapter = {
    async send(cmd: string, args: unknown) {
      calls.push([cmd, args])
      return cases[calls.length - 1].event_days ?? cases[calls.length - 1].days
    },
  }
  await expect(scenario.run({ adapter, server: { requests: () => [] } } as Parameters<typeof scenario.run>[0])).rejects.toThrow(/120/)
  expect(calls).toEqual(cases.map(({ ttl, time_ms }: { ttl: object, time_ms: number }) =>
    ['ttl_days', { ttl, time_ms }]))
})

test('server scenarios cover server and shared rules only', () => {
  const expected = new Set<string>()
  for (const [family, ids] of Object.entries({
    NAT: [1, 2, 3], TIME: [3], END: [1, 2, 3], API: [2, 3, 4, 5], WIRE: [1, 2, 3, 4], BATCH: [1, 2, 3, 4], RETRY: [1, 2, 3],
    GRP: [2, 4], AUTO: [4], ID: [2], TTL: [1, 2, 3, 4, 5, 6], ERR: [1, 2, 3, 4], PLAT: [2, 3, 4, 10, 14],
  })) for (const id of ids) expected.add(`C-${family}-${id}`)
  const cited = new Set(scenarios.filter(s => s.profiles?.includes('server')).flatMap(s => s.rules))
  const rules = readFileSync('SPEC.md', 'utf8').matchAll(/^\| (C-[A-Z]+-\d+) \| (MUST|SHOULD|MAY) /gm)
  for (const [, rule, level] of rules) {
    if (rule.startsWith('C-SRV-')) expected.add(rule)
    if (expected.has(rule) && level === 'MUST') expect(cited.has(rule), rule).toBe(true)
  }
  expect([...cited].filter(rule => !expected.has(rule))).toEqual([])
})

test('C-SRV-4 fails when the adapter writes to its state directory', async () => {
  const { run } = await import('../src/runner.js')
  const script = `
    const reply = value => console.log(JSON.stringify(value))
    reply({hello:{sdk:"test", version:"1", contract:"1.1", capabilities:["server"], skips:{}}})
    require("node:readline").createInterface({input:process.stdin}).on("line", async line => {
      const {id, cmd} = JSON.parse(line)
      if (cmd === "track") {
        require("node:fs").writeFileSync(process.env.DUCKPANEL_CONFORMANCE_STATE_DIR + "/queue", "offline")
        await fetch(process.env.DUCKPANEL_CONFORMANCE_ENDPOINT, {
          method:"POST", body:JSON.stringify({events:[{}]})
        }).catch(() => {})
      }
      reply({id, ok:true, value:null})
    })
  `
  const lines: string[] = []
  const disk = scenarios.filter(s => s.id === 'memory only')
  expect(await run(`node -e '${script}'`, disk, line => lines.push(line))).toBe(1)
  expect(lines[0]).toMatch(/FAIL C-SRV-4 .*queue/)
})

test('the hosted endpoint appears only as an expected resolution', () => {
  for (const file of readdirSync('src/scenarios')) {
    const source = readFileSync('src/scenarios/' + file, 'utf8')
    expect(source.replace("assert.equal(await endpoint(value), 'https://ingest.duckpanel.io')", ''), file)
      .not.toMatch(/ingest\.duckpanel\.io/i)
  }
})

test('C-END-3 fails a reference adapter that falls back on invalid input', async () => {
  const { run } = await import('../src/runner.js')
  const lines: string[] = []
  const resolution = scenarios.filter(s => s.id === 'invalid endpoint resolution')
  await run('node test/reference-server/adapter.mjs --fallback', resolution, line => lines.push(line))
  expect(lines[0]).toMatch(/^FAIL C-END-3 .*ingest\.duckpanel\.io/)
})

test('performance scenarios are for 1.3 devices', () => {
  for (const id of ['hang number', 'hang threshold clamp', 'hang error', 'hangs off', 'hang errors off', 'hang then kill', 'exit records', 'off', 'record wins',
    'app start', 'screen load', 'web vitals', 'no super properties',
    'screen names', 'route naming cases', 'route crumb', '1.3 merge', 'frame histogram', 'call histogram',
    'folding', 'early end', 'invalid measurement', 'endpoint naming cases', 'own calls and callback',
    'switches', 'sample rate zero', 'sample rate clamp 1.5', 'sample rate clamp x', 'sample rate clamp -1']) {
    const scenario = scenarios.find(s => s.id === id)
    expect(scenario?.minContract, id).toBe('1.3')
    expect(scenario?.profiles ?? ['device']).toEqual(['device'])
  }
})

test('new error scenarios require 1.3', () => {
  for (const id of ['frame kinds', 'mechanism', '1.3 report', 'native crash',
    'previous run after crash', 'previous run after hang', 'previous run after exit'])
    expect(scenarios.find(s => s.id === id)?.minContract, id).toBe('1.3')
})

test('only the 1.3 report checks frame position bases', async () => {
  const frame = { file: 'app', line: 1, column: 0 }
  const props = {
    $error_type: 'Error', $error_message: 'failure', $platform: 'web', $environment: 'production',
    $handled: true, $fatal: false, $mechanism: 'exception', $trail: [], $frames: [frame],
  }
  const run = (id: string) => scenarios.find(s => s.id === id)!.run({
    adapter: { hello: { contract: '1.3' }, async send() {} },
    server: { requests: () => [{ problems: [], body: { events: [{ event: '$error', props }] } }] },
  } as unknown as Parameters<typeof scenarios[number]['run']>[0])
  await run('1.3 report')
  frame.column = -1
  await run('handled report')
  await expect(run('1.3 report')).rejects.toThrow()
  frame.column = 0
  frame.line = 0
  await expect(run('1.3 report')).rejects.toThrow()
})

test('SPEC lists every capability needed by 1.3 scenarios', () => {
  const table = readFileSync('SPEC.md', 'utf8').split('## Capabilities')[1].split('## Per-platform behaviour')[0]
  const capabilities = [...table.matchAll(/^\| (?:C-PLAT-\d+ \| [A-Z]+ \| )?`([a-z_]+)`/gm)].map(match => match[1])
  for (const scenario of scenarios.filter(s => s.minContract === '1.3')) {
    for (const need of scenario.needs ?? []) expect(capabilities, scenario.id).toContain(need)
  }
})

test.each(['C-PERF-3', 'C-ATT-7', 'C-TIME-1', 'C-NAT-1'])('C-PLAT-14 checks a declared skip of %s', async rule => {
  const scenario = scenarios.find(s => s.rules.includes('C-PLAT-14'))!
  const adapter = { hello: { skips: { [rule]: 'unsupported' } } }
  const result = scenario.run({ adapter, server: { requests: () => [] } } as never)
  if (rule === 'C-PERF-3' || rule === 'C-ATT-7') await expect(result).resolves.toBeUndefined()
  else await expect(result).rejects.toThrow()
})
