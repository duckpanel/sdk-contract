import assert from 'node:assert/strict'
import type { Scenario } from '../runner.js'
import { check, shared } from './helpers.js'

export const timing: Scenario[] = [
  check('C-TIME-1', 'timing', async ({ init, send, clock, flush }) => {
    await init()
    await send('time', { name: 'checkout' })
    await clock(1234)
    await send('time_end', { name: 'checkout', props: { cart: 3 } })
    const events = await flush()
    assert.equal(events.length, 1)
    const [{ event, props }] = events
    assert.equal(event, '$timing')
    assert.equal(props.$name, 'checkout')
    assert.equal(props.$duration_ms, 1234)
    assert.equal(props.cart, 3)
  }),
  check('C-TIME-2', 'timer misuse', async ({ init, send, clock, flush, warnings }) => {
    await init()
    async function warns(cmd: string, name: string) {
      const before = warnings.length
      await send(cmd, { name })
      assert.ok(warnings.length > before, cmd + ' ' + name)
    }
    await warns('time_end', 'missing')
    await send('time', { name: 'a' })
    await clock(100)
    await warns('time', 'a')
    await clock(50)
    await send('time_end', { name: 'a' })
    for (let i = 0; i < 100; i++) await send('time', { name: 't' + i })
    await warns('time', 't100')
    await send('time_end', { name: 't100' })
    await send('time_end', { name: 't0' })
    const events = await flush(2)
    assert.deepEqual(events.map(e => [e.event, e.props.$name]), [['$timing', 'a'], ['$timing', 't0']])
    assert.equal(events[0].props.$duration_ms, 50)
  }),
  shared('C-TIME-3', '24 hours', async ({ adapter, init, send, clock, warnings, flush }) => {
    await init()
    async function measure(name: string, ms: number) {
      const server = adapter.profile === 'server'
      const timer = await send('time', server ? { name, distinct_id: 'user-1' } : { name })
      await clock(ms)
      const before = warnings.length
      await send('time_end', server ? { timer } : { name })
      return warnings.length > before
    }
    assert.ok(await measure('a', 86400001))
    await measure('b', 5)
    assert.deepEqual((await flush()).map(e => [e.event, e.props.$name, e.props.$duration_ms]), [['$timing', 'b', 5]])
  }),
  { ...check('C-SRV-11', 'server timing handle', async ({ init, context, send, clock, warnings, flush }) => {
    await init({ default_props: { plan: 'pro' } })
    const timer = await send('time', { name: 'job', distinct_id: 'u-9', context: await context({ props: { ctx: 1 } }) })
    assert.equal(typeof timer, 'string')
    await clock(40)
    await send('time_end', { timer, props: { ok: true } })
    let before = warnings.length
    await send('time_end', { timer })
    assert.ok(warnings.length > before)
    before = warnings.length
    await send('time', { name: 'missing' })
    assert.ok(warnings.length > before)
    const events = await flush()
    assert.equal(events.length, 1)
    const [{ event, distinct_id, props }] = events
    assert.equal(event, '$timing')
    assert.equal(distinct_id, 'u-9')
    assert.equal(props.$name, 'job')
    assert.equal(props.$duration_ms, 40)
    assert.equal(props.ok, true)
    assert.equal(props.$platform, 'server')
    assert.ok(!('plan' in props || 'ctx' in props))
  }), profiles: ['server'] as Scenario['profiles'] },
  shared('C-WIRE-4', 'performance names refused', async ({ init, track, warnings, flush }) => {
    await init()
    const before = warnings.length
    for (const name of ['$error', '$timing', '$app_start', '$screen_load', '$web_vitals', '$hang', '$frame_stats', '$network_stats', '$frustration', '$group_set'])
      await track(name)
    assert.ok(warnings.length >= before + 10)
    await track('valid')
    assert.deepEqual((await flush()).map(e => e.event), ['valid'])
  }),
  check('C-API-1', '1.3 calls', async ({ init, screen, send, flush }) => {
    await init()
    await screen('Home')
    await send('time', { name: 'home' })
    await send('time_end', { name: 'home' })
    assert.ok((await flush()).some(e => e.event === '$timing'))
  }),
].map(s => ({ ...s, minContract: '1.3' }))
