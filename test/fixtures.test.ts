import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { validateBatch } from '../src/wire.js'

const dir = 'fixtures/requests/'
function request(file = 'plain.json') {
  const { _url, _source, _position, ...body } = JSON.parse(readFileSync(dir + file, 'utf8'))
  return { url: _url, source: _source, position: _position, body }
}

for (const file of readdirSync(dir).filter(name => name.endsWith('.json'))) {
  test(file, () => {
    expect(readFileSync(dir + file, 'utf8')).not.toMatch(/\/(Users|home)\//)
    const { body, url } = request(file)
    for (const event of body.events) {
      for (const frame of event.props?.$frames ?? []) {
        if (frame.line !== undefined) expect(frame.line).toBeGreaterThanOrEqual(1)
        if (frame.column !== undefined) expect(frame.column).toBeGreaterThanOrEqual(0)
      }
    }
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

const positioned = ['js-text', 'dotnet-text', 'dart-text', 'rust-text', 'python-text', 'elixir-text']
test.each([
  ...positioned, 'react-native-text', 'react-native-native', 'kotlin-text', 'kotlin-native',
  'swift-native', 'swift-text', 'dotnet-dotnet', 'unity-dotnet', 'unity-native', 'unity-text',
  'dart-native', 'rust-native', 'go-text', 'ruby-text', 'php-text', 'godot-text', 'defold-text', 'defold-native',
])('error stack for %s', name => {
  const { source, position, body } = request(`error-${name}.json`)
  expect(source).toMatch(/^(captured|constructed): .+/)
  expect(body.events).toHaveLength(1)
  const { event, props } = body.events[0]
  expect(event).toBe('$error')
  expect(props.$mechanism).toBeDefined()
  const frames = props.$frames
  expect(frames.length).toBeGreaterThanOrEqual(3)
  expect(frames.length).toBeLessThanOrEqual(20)
  expect(frames.map((f: { kind?: string }) => f.kind ?? 'text')).toContain(name.split('-').pop())
  for (const frame of frames) {
    if (frame.kind === 'native' || frame.kind === 'dotnet') {
      expect(props.$modules[frame.module]).toBeDefined()
    }
  }
  if (positioned.includes(name)) {
    expect(position.line).toBeGreaterThanOrEqual(1)
    const first = frames.find((f: { in_app: boolean }) => f.in_app)
    expect(first.line).toBe(position.line)
    if (position.column !== undefined) {
      expect(position.column).toBeGreaterThanOrEqual(1)
      expect(first.column).toBe(position.column - 1)
    } else {
      expect(name).toBe('elixir-text')
      expect(first.column).toBeUndefined()
    }
  }
})

test('device text fixtures carry no folder path', () => {
  for (const name of ['js', 'python', 'ruby', 'elixir', 'dart', 'godot', 'defold', 'kotlin', 'react-native']) {
    const { body } = request(`error-${name}-text.json`)
    for (const { kind = 'text', file } of body.events[0].props.$frames) {
      if (kind === 'text' && file !== undefined) expect(file, name).not.toMatch(/.[/\\]/)
    }
  }
})

test('native module ids are UUID text on Apple platforms and ELF hex on Android', () => {
  for (const file of readdirSync(dir).filter(name => name.endsWith('-native.json'))) {
    const { props } = request(file).body.events[0]
    const uuid = props.$platform === 'macos' || props.$platform === 'ios'
    for (const { kind, module } of props.$frames) {
      const id = kind === 'native' ? props.$modules[module].debug_id : undefined
      if (id === undefined) continue
      if (uuid) expect(id, file).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
      else expect(id, file).toMatch(/^([0-9a-f]{2})+$/)
    }
  }
})

test('a session mark must be true and accompany a session id', () => {
  const { body, url } = request()
  const props = body.events[0].props
  delete props.$session_id
  props.$session_start = true
  expect(validateBatch(body, url).join()).toContain('$session_start')
  props.$session_id = 's'
  props.$session_start = false
  expect(validateBatch(body, url).join()).toContain('$session_start')
})

test('ordinary events limit screen names to 200 Unicode characters', () => {
  const { body, url } = request()
  const props = body.events[0].props
  props.$screen_name = '🚀'.repeat(200)
  expect(validateBatch(body, url)).toEqual([])
  props.$screen_name += 'x'
  expect(validateBatch(body, url).join()).toContain('$screen_name')
})

test.each([
  ['open', { $groups: { Company: 'a' } }],
  ['open', { $groups: { team: '' } }],
  ['open', { $groups: [] }],
  ['$group_set', { $group_type: 'company', $group_id: 'a', $set: [] }],
  ['$group_set', { $group_type: 'company', $set: {} }],
])('rejects malformed group fields on %s', (event, props) => {
  const { body, url } = request()
  Object.assign(body.events[0], { event, props })
  expect(validateBatch(body, url)).not.toEqual([])
})

test.each(['$referrer_host', '$utm_source', '$utm_medium', '$utm_campaign', '$utm_term', '$utm_content'])(
  '%s requires text', key => {
    const { body, url } = request()
    body.events[0].props[key] = 1
    expect(validateBatch(body, url).join()).toContain(key + ': expected text')
  })

test('invalid frustration fields are reported on their own event', () => {
  const { body, url } = request()
  const valid = { $session_id: 's', $kind: 'rage_click', $count: 3, $target: 'button', $x: 0, $y: 1000 }
  for (const change of [{ $kind: 'other' }, { $kind: 'dead_click' }, { $count: 2 }, { $count: 51 },
    { $x: -1 }, { $y: 1001 }, { $x: 1.5 }, { $target: '' }, { $target: 'a'.repeat(121) },
    { $session_id: '' }, { caller: true }, { $groups: { team: 'a' } }]) {
    body.events[1] = { ...body.events[0], event: '$frustration', props: { ...valid, ...change } }
    const errors = validateBatch(body, url)
    expect(errors.length, JSON.stringify(change)).toBeGreaterThan(0)
    expect(errors.every(reason => reason.startsWith('events[1]:'))).toBe(true)
  }
})
