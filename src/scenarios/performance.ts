import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Scenario } from '../runner.js'
import { check } from './helpers.js'
import { mergeOrder } from './identity.js'

const cases = JSON.parse(readFileSync(new URL('../../fixtures/naming-cases.json', import.meta.url), 'utf8'))

const api = 'https://api.example.com'
const call = (url: string, duration_ms = 10, status = 200) => ({ url, method: 'GET', duration_ms, status })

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
      '$app_version', '$device_model', '$session_id', '$session_start', '$release', '$update_id', '$environment']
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
  { ...check('C-PERF-3', 'frame histogram', async ({ init, screen, send, clock, flush, wait, events }) => {
    await init()
    await screen('Game')
    await send('perf_frames', { durations_ms: [3, 4, 5, 16, 17, 18, 700, 701, 2001] })
    await clock(59999)
    await flush(0)
    await wait(() => events().some(e => e.event === '$frame_stats'), 300, false)
    await clock(1)
    const frames = (await flush()).filter(e => e.event === '$frame_stats')
    assert.equal(frames.length, 1)
    const { props } = frames[0]
    assert.equal(props.$scene, 'Game')
    assert.deepEqual(props.$buckets, [2, 1, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1])
    assert.ok(!('$session_id' in props))
  }, 'frames'), rules: ['C-PERF-3', 'C-PERF-2'] },
  check('C-PERF-3', 'call histogram', async ({ init, send, clock, flush }) => {
    await init()
    const users = api + '/users'
    await send('perf_calls', { calls: [
      { ...call(users + '/1'), method: 'get' }, call(users + '/2', 11), call(users + '/3', 30001, 503),
      { url: users, method: 'POST', duration_ms: 5 },
    ] })
    await clock(60000)
    const stats = (await flush(2)).filter(e => e.event === '$network_stats')
    assert.equal(stats.length, 2)
    for (const { props } of stats) {
      assert.equal(props.$failed, 1)
      assert.ok(!('$session_id' in props))
    }
    const get = stats.find(e => e.props.$method === 'GET')?.props
    const post = stats.find(e => e.props.$method === 'POST')?.props
    assert.equal(get?.$endpoint, 'api.example.com/users/*')
    assert.deepEqual(get.$buckets, [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])
    assert.equal(post?.$endpoint, 'api.example.com/users')
    assert.deepEqual(post.$buckets, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  }, 'network'),
  check('C-PERF-3', 'folding', async ({ init, screen, send, clock, flush }) => {
    await init()
    const scenes = Array.from({ length: 11 }, (_, i) => 'S' + i)
    for (const scene of scenes) {
      await screen(scene)
      await send('perf_frames', { durations_ms: [16] })
    }
    await clock(60000)
    const frames = (await flush(11)).filter(e => e.event === '$frame_stats')
    assert.deepEqual(frames.map(e => e.props.$scene).sort(), [...scenes.slice(0, 10), 'other'])
    const endpoints = Array.from({ length: 51 }, (_, i) => 'api.example.com/e-a' + i)
    await send('perf_calls', { calls: endpoints.map(e => call('https://' + e)) })
    await clock(60000)
    const stats = (await flush(62)).filter(e => e.event === '$network_stats')
    assert.deepEqual(stats.map(e => [e.props.$endpoint, e.props.$method]).sort(),
      [...endpoints.slice(0, 50).map(e => [e, 'GET']), ['other', 'OTHER']].sort())
  }, 'frames', 'network'),
  check('C-PERF-3', 'early end', async ({ init, send, wait, events }) => {
    await init()
    await send('perf_frames', { durations_ms: [16] })
    await send('background')
    await wait(() => events().some(e => e.event === '$frame_stats' && e.props.$scene === 'unknown'))
  }, 'frames', 'lifecycle'),
  check('C-PERF-1', 'invalid measurement', async ({ init, send, clock, flush, warnings }) => {
    await init()
    const before = warnings.length
    await send('perf_calls', { calls: [call(api), call(api, -5), call(api)] })
    assert.ok(warnings.length > before)
    await clock(60000)
    const stats = (await flush()).filter(e => e.event === '$network_stats')
    assert.deepEqual(stats.map(e => e.props.$buckets), [[2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]])
  }, 'network'),
  check('C-PERF-4', 'endpoint naming cases', async ({ send }) => {
    for (const { url, name } of cases.endpoints) assert.equal(await send('endpoint_name', { url }), name)
  }, 'network'),
  check('C-PERF-4', 'own calls and callback', async ({ init, send, clock, flush, server }) => {
    await init({ network_name: 'test' })
    await send('perf_calls', { calls: [call(server.url + '/v1/batch?key=test'),
      call(api + '/drop/1'), call(api + '/rename/1'), call(api + '/keep/1')] })
    await clock(60000)
    const stats = (await flush(2)).filter(e => e.event === '$network_stats')
    assert.deepEqual(stats.map(e => e.props.$endpoint).sort(), ['api.example.com/keep/*', 'renamed'])
  }, 'network'),
  check('C-PERF-7', 'screen on events', async ({ init, track, screen, send, flush }) => {
    await init()
    await track('a')
    await screen('Shop')
    await track('b')
    await screen('Cart')
    await track('c')
    await send('identify', { user_id: 'user' })
    const events = await flush(4)
    assert.deepEqual(events.map(e => e.event), ['a', 'b', 'c', '$identify'])
    assert.ok(!('$screen_name' in events[0].props))
    assert.deepEqual(events.slice(1).map(e => e.props.$screen_name), ['Shop', 'Cart', 'Cart'])
  }, 'screen_on_events'),
  check('C-PERF-6', 'switches', async ({ init, screen, send, track, flush }) => {
    await init({ performance: { screen_load: false } })
    await screen('A')
    await send('perf_screen', { duration_ms: 10 })
    await track('probe')
    assert.deepEqual((await flush()).map(e => e.event), ['probe'])
  }, 'screen_load'),
  check('C-PERF-6', 'sample rate zero', async ({ init, adapter, screen, send, clock, track, flush }) => {
    await init({ performance_sample_rate: 0 })
    const { capabilities } = adapter.hello
    await screen('A')
    await send('perf_screen', { duration_ms: 10 })
    if (capabilities.includes('frames')) await send('perf_frames', { durations_ms: [16] })
    if (capabilities.includes('network')) await send('perf_calls', { calls: [call(api)] })
    await clock(60000)
    await track('probe')
    assert.deepEqual((await flush()).map(e => e.event), ['probe'])
    if (capabilities.includes('app_start')) {
      await send('perf_start', { duration_ms: 100, kind: 'cold' })
      assert.deepEqual((await flush(2)).map(e => e.event), ['probe', '$app_start'])
    }
  }, 'screen_load'),
  ...[1.5, 'x', -1].map(rate => check('C-PERF-6', 'sample rate clamp ' + rate, async ({ init, warnings }) => {
    const before = warnings.length
    await init({ performance_sample_rate: rate })
    assert.ok(warnings.length > before)
  })),
].map(s => ({ ...s, minContract: '1.3' }))
