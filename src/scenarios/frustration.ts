import assert from 'node:assert/strict'
import type { Scenario } from '../runner.js'
import { check } from './helpers.js'

type Client = Parameters<Parameters<typeof check>[2]>[0]
const button = { kind: 'button', id: 'pay', test_id: 'checkout-pay' }

async function clicks(c: Client, id: string, count = 3, extra = {}, gap = 200) {
  for (let i = 0; i < count; i++) {
    if (i) await c.clock(gap)
    await c.send('click', { x: 400, y: 300, target: { kind: 'button', id }, then: 'change', ...extra })
  }
  await c.clock(1000)
}

const rage = check('C-FRU-1', 'rage click', async c => {
  await c.init()
  await c.send('register', { props: { plan: 'pro' } })
  const content = { text: 'private-text', label: 'private-label', value: 'private-value' }
  await clicks(c, 'pay', 5, { target: { ...button, ...content } })
  const events = await c.flush()
  assert.deepEqual(events.map(e => e.event), ['$frustration'])
  const p = events[0].props
  assert.deepEqual([p.$kind, p.$count, p.$x, p.$y], ['rage_click', 5, 200, 300])
  assert.ok(p.$session_id && !('plan' in p))
  assert.ok(typeof p.$target === 'string')
  assert.match(p.$target, /pay/)
  for (const value of Object.values(content)) assert.ok(!p.$target.includes(value))
  assert.deepEqual(c.requests().flatMap(r => r.problems), [])
}, 'rage_click')

export const frustration: Scenario[] = [
  { ...rage, rules: [...rage.rules, 'C-FRU-2'] },
  check('C-FRU-1', 'not a rage click', async c => {
    await c.init()
    await clicks(c, 'two', 2)
    await clicks(c, 'slow', 3, {}, 1200)
    await clicks(c, 'edit', 3, { target: { kind: 'text_field' } })
    await clicks(c, 'hidden', 3, { no_frustration: true })
    assert.deepEqual(await c.flush(0), [])
  }, 'rage_click'),
  check('C-FRU-3', 'frustration caps', async c => {
    await c.init()
    for (let i = 0; i < 11; i++) await clicks(c, 'button-' + i)
    assert.equal((await c.flush(10)).length, 10)
    await c.send('reset')
    await clicks(c, 'pay')
    await clicks(c, 'pay')
    assert.equal((await c.flush(11)).length, 11)
    await c.clock(5000)
    await clicks(c, 'pay')
    assert.equal((await c.flush(12)).length, 12)
  }, 'rage_click'),
  check('C-FRU-3', 'frustration switches', async c => {
    await c.init({ frustration: false })
    await clicks(c, 'disabled')
    assert.deepEqual(await c.flush(0), [])
    await c.adapter.restart()
    await c.init({ performance_sample_rate: 0 })
    await c.send('opt_out')
    await clicks(c, 'out')
    assert.deepEqual(await c.flush(0), [])
    await c.send('opt_in')
    await clicks(c, 'in')
    assert.deepEqual((await c.flush()).map(e => e.props.$kind), ['rage_click'])
  }, 'rage_click'),
  check('C-FRU-1', 'dead click', async c => {
    await c.init()
    await clicks(c, 'idle', 1, { then: 'nothing' })
    assert.deepEqual((await c.flush()).map(e => e.props.$kind), ['dead_click'])
    await clicks(c, 'changed', 1)
    await clicks(c, 'link', 1, { target: { kind: 'link' }, then: 'nothing' })
    assert.equal((await c.flush()).length, 1)
    await clicks(c, 'burst', 5, { then: 'nothing' })
    const events = await c.flush(2)
    assert.deepEqual(events.map(e => e.event), ['$frustration', '$frustration'])
    assert.deepEqual(events.map(e => e.props.$kind), ['dead_click', 'rage_click'])
    assert.deepEqual(c.requests().flatMap(r => r.problems), [])
  }, 'dead_click'),
  ...['rage_click', 'dead_click'].map(capability =>
    check('C-WIRE-4', 'frustration refused with ' + capability, async ({ init, track, warnings, flush }) => {
      await init()
      const before = warnings.length
      await track('$frustration', { $kind: 'rage_click' })
      assert.ok(warnings.length > before)
      await track('valid')
      assert.deepEqual((await flush()).map(e => e.event), ['valid'])
    }, capability)),
].map(s => ({ ...s, minContract: '1.3' }))
