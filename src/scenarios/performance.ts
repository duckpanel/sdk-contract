import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Scenario } from '../runner.js'
import { check } from './helpers.js'
import { mergeOrder } from './identity.js'

const cases = JSON.parse(readFileSync(new URL('../../fixtures/naming-cases.json', import.meta.url), 'utf8'))

export const performance: Scenario[] = [
  check('C-PERF-1', 'app start', async ({ init, send, flush, warnings }) => {
    await init()
    await send('perf_start', { duration_ms: 812, kind: 'cold' })
    await send('perf_start', { duration_ms: 60001, kind: 'warm' })
    const before = warnings.length
    await send('perf_start', { duration_ms: -1, kind: 'cold' })
    assert.ok(warnings.length > before)
    const starts = (await flush()).filter(e => e.event === '$app_start')
    assert.equal(starts.length, 1)
    assert.equal(starts[0].props.$duration_ms, 812)
    assert.equal(starts[0].props.$start_kind, 'cold')
  }, 'app_start'),
  check('C-PERF-1', 'screen load', async ({ init, screen, send, clock, flush }) => {
    await init()
    await screen('Home')
    const loads = async (n: number) => (await flush(n)).filter(e => e.event === '$screen_load')
    await send('perf_screen', { duration_ms: 240 })
    const [first] = await loads(1)
    assert.equal(first.props.$screen_name, 'Home')
    assert.equal(first.props.$duration_ms, 240)
    for (let i = 0; i < 60; i++) await send('perf_screen', { duration_ms: 10 })
    assert.equal((await loads(60)).length, 60)
    await clock(60000)
    await send('perf_screen', { duration_ms: 10 })
    assert.equal((await loads(61)).length, 61)
  }, 'screen_load'),
  check('C-PERF-1', 'web vitals', async ({ init, send, flush }) => {
    await init()
    await send('route', { path: '/p/42?x=1' })
    await send('perf_vitals', { lcp_ms: 1200.4, fcp_ms: 800, cls: 0.1234 })
    await send('background')
    const vitals = (await flush()).filter(e => e.event === '$web_vitals')
    assert.equal(vitals.length, 1)
    const { props } = vitals[0]
    assert.equal(props.$page, '/p/*')
    assert.equal(props.$lcp_ms, 1200)
    assert.equal(props.$fcp_ms, 800)
    assert.equal(props.$cls_milli, 123)
    assert.ok(!('$inp_ms' in props) && !('$ttfb_ms' in props))
  }, 'web_vitals', 'lifecycle'),
  check('C-PERF-2', 'no super properties', async ({ init, send, flush }) => {
    await init()
    await send('register', { props: { plan: 'pro', $platform: 'super' } })
    await send('time', { name: 'a' })
    await send('time_end', { name: 'a', props: { x: 1 } })
    const timing = (await flush()).find(e => e.event === '$timing')
    assert.ok(timing)
    const allowed = ['$name', '$duration_ms', 'x', '$platform', '$os', '$os_version',
      '$app_version', '$device_model', '$session_id']
    for (const key of Object.keys(timing.props)) assert.ok(allowed.includes(key), key)
    assert.notEqual(timing.props.$platform, 'super')
    assert.equal(timing.props.x, 1)
  }),
  check('C-PERF-5', 'screen names', async ({ init, screen, capture, send, flush, warnings }) => {
    await init()
    await capture()
    await screen('Order 8841')
    await capture()
    await send('route', { path: '/orders/8841?tab=2' })
    await capture()
    for (const name of ['x'.repeat(300), '']) {
      const before = warnings.length
      await screen(name)
      assert.ok(warnings.length > before)
      await capture()
    }
    const errors = (await flush(5)).filter(e => e.event === '$error')
    assert.deepEqual(errors.map(e => e.props.$screen_name),
      [undefined, 'Order 8841', '/orders/*', 'x'.repeat(200), 'x'.repeat(200)])
  }),
  check('C-PERF-5', 'route naming cases', async ({ send }) => {
    for (const { route, name } of cases.routes) assert.equal(await send('route_name', { route }), name)
  }),
  check('C-ERR-5', 'route crumb', async ({ init, send, capture, flush }) => {
    await init()
    await send('route', { path: '/orders/77' })
    await capture()
    const trail = (await flush()).find(e => e.event === '$error')?.props.$trail
    assert.ok(Array.isArray(trail) && trail.some(c => c.kind === 'screen' && c.message === '/orders/*'))
  }),
  check('C-AUTO-3', '1.3 merge', async client => {
    await mergeOrder(client)
    await client.send('time', { name: 'a' })
    await client.send('time_end', { name: 'a' })
    const timing = (await client.flush(3)).find(e => e.event === '$timing')
    assert.ok(timing && !('x' in timing.props))
  }),
].map(s => ({ ...s, minContract: '1.3' }))
