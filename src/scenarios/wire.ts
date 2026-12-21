import assert from 'node:assert/strict'
import { shared } from './helpers.js'

export const wire = [
  shared('C-WIRE-1', 'batch envelope', async ({ init, track, flush, requests }) => {
    await init()
    await track('open')
    await flush()
    const [r] = requests()
    assert.equal(r.method, 'POST')
    assert.equal(r.url, '/v1/batch?key=test')
    assert.deepEqual(r.problems, [])
  }),
  shared('C-WIRE-2', 'event shape', async ({ init, track, flush, requests }) => {
    await init()
    const start = Date.now()
    await track('open', { count: 3 })
    const [e] = await flush()
    assert.deepEqual(requests()[0].problems.filter(p => p.startsWith('events[')), [])
    assert.equal(e.event, 'open')
    assert.equal(e.props.count, 3)
    assert.ok(e.time >= start - 10 && e.time <= Date.now() + 10)
  }),
  shared('C-WIRE-3', 'validation boundaries', async ({ init, track, flush, warnings }) => {
    await init()
    const longest = 'é'.repeat(255)
    await track(longest, { nested: [[[1]]], text: 'a'.repeat(8190) })
    const before = warnings.length
    await track('')
    await track(longest + 'x')
    await track('deep', { nested: [[[[1]]]] })
    await track('large', { text: 'a'.repeat(8191) })
    await track('many', Object.fromEntries(Array.from({ length: 256 }, (_, i) => [i, i])))
    await track('z')
    const events = await flush()
    assert.deepEqual(events.map(e => e.event), [longest, 'z'])
    assert.deepEqual(events[0].props.nested, [[[1]]])
    assert.ok(warnings.length >= before + 5)
  }),
  shared('C-WIRE-4', 'reserved event', async ({ init, track, flush, warnings }) => {
    await init()
    const before = warnings.length
    await track('$error')
    await track('valid')
    assert.deepEqual((await flush()).map(e => e.event), ['valid'])
    assert.ok(warnings.length > before)
  }),
]
