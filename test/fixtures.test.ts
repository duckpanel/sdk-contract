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
