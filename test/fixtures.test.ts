import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { validateBatch } from '../src/wire.js'

const dir = 'fixtures/requests/'
function request(file = 'plain.json') {
  const { _url, ...body } = JSON.parse(readFileSync(dir + file, 'utf8'))
  return { url: _url, body }
}

for (const file of readdirSync(dir).filter(name => name.endsWith('.json'))) {
  test(file, () => {
    const { body, url } = request(file)
    expect(validateBatch(body, url)).toEqual([])
  })
}

test.each([
  ['key in body', { key: 'test' }, {}],
  ['event name', {}, { event: 'x'.repeat(256) }],
  ['depth', {}, { props: { x: [[[[0]]]] } }],
  ['8192 bytes', {}, { props: { x: 'x'.repeat(8191) } }],
  ['ttl_days range', {}, { ttl_days: 3651 }],
  ['ttl_days inside props', {}, { props: { ttl_days: 1 } }],
  ['255 props', {}, { props: Object.fromEntries(Array.from({ length: 256 }, (_, i) => [i, i])) }],
  ['invalid JSON', {}, { props: { x: Infinity } }],
] as const)('rejects %s', (reason, batch, event) => {
  const { body, url } = request()
  Object.assign(body, batch)
  Object.assign(body.events[0], event)
  expect(validateBatch(body, url)).toEqual([expect.stringContaining(reason)])
})

test('requires a query key and limits batches to 500', () => {
  const { body, url } = request()
  body.events = Array(500).fill(body.events[0])
  expect(validateBatch(body, url)).toEqual([])
  body.events.push(body.events[0])
  expect(validateBatch(body, '/v1/batch')).toEqual([
    expect.stringContaining('query'), expect.stringContaining('500'),
  ])
})

test('performance fixture covers all seven events', () => {
  const { body, url } = request('performance.json')
  expect(body.events.map((e: { event: string }) => e.event).sort()).toEqual([
    '$app_start', '$frame_stats', '$hang', '$network_stats', '$screen_load', '$timing', '$web_vitals',
  ])
  expect(validateBatch(body, url)).toEqual([])
})

test.each([
  ['$app_start', '$duration_ms', 1.5],
  ['$app_start', '$start_kind', 'hot'],
  ['$frame_stats', '$buckets', Array(15).fill(0)],
  ['$network_stats', '$failed', -1],
  ['$screen_load', '$locale', 'en'],
  ['$network_stats', '$session_id', 'id'],
  ['$timing', '$name', undefined],
] as const)('rejects %s %s', (event, field, value) => {
  const { body, url } = request('performance.json')
  const i = body.events.findIndex((e: { event: string }) => e.event === event)
  if (value === undefined) delete body.events[i].props[field]
  else body.events[i].props[field] = value
  expect(validateBatch(body, url)).toEqual([expect.stringContaining(`events[${i}]: ${field}: `)])
})

test('server timings carry C-SRV-5 runtime properties', () => {
  const { body, url } = request('performance.json')
  const timing = body.events.find((e: { event: string }) => e.event === '$timing')
  Object.assign(timing.props, { $platform: 'server', $runtime: 'node', $runtime_version: '24' })
  expect(validateBatch(body, url)).toEqual([])
})

function reportProblems(props: object) {
  const { body, url } = request()
  Object.assign(body.events[0], { event: '$error', props })
  return validateBatch(body, url)
}

const modules = (count: number, size = 12) => Array(count).fill({ name: 'x'.repeat(size) })
test.each([
  { $modules: modules(51) },
  { $modules: modules(1, 600) },
  { $modules: modules(40, 450) },
  { $attachments: Array(5).fill({ id: 'a', kind: 'log', bytes: 1 }) },
  { $frames: [{ kind: 'wasm' }] },
  { $frames: [{ kind: 'native', addr: '123', module: 0 }], $modules: modules(1) },
  { $frames: [{ kind: 'native', addr: '0x123', module: 3 }], $modules: modules(1) },
  { $frames: [{ kind: 'dotnet', module: 0, token: 1, il: -1 }], $modules: modules(1) },
  { $mechanism: 'panic' },
  { $probable: 1 },
  { $screen_name: 'x'.repeat(201) },
])('rejects invalid report %#', props => {
  expect(reportProblems(props)).toHaveLength(1)
})

test('allows 12 KiB of modules and legacy missing positions', () => {
  expect(reportProblems({ $modules: modules(30, 400), $frames: [{ line: -1, column: -1 }] })).toEqual([])
})
