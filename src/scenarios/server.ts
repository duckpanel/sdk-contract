import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import type { Scenario } from '../runner.js'
import { check } from './helpers.js'

function serverCheck(rules: string[], id: string, test: Parameters<typeof check>[2],
  ...needs: string[]): Scenario {
  return { ...check(rules[0], id, test, ...needs), rules, profiles: ['server'] }
}

export const server = [
  serverCheck(['C-SRV-1'], 'server declaration', async ({ adapter }) => {
    assert.ok(adapter.hello.capabilities.includes('server'))
  }),
  serverCheck(['C-SRV-2'], 'unsupported device calls', async ({ init, send }) => {
    await init()
    for (const [cmd, args] of [
      ['identify', { user_id: 'other' }], ['register', { props: { x: 1 } }],
      ['reset', {}], ['opt_out', {}], ['opt_in', {}],
    ] as const) await assert.rejects(send(cmd, args), /unsupported/i)
  }),
  serverCheck(['C-SRV-2', 'C-SRV-3'], 'per-call identity', async ({ init, track, warnings, flush, batches }) => {
    await init()
    await track('one')
    for (const distinct_id of [undefined, '', 42]) {
      const before = warnings.length
      await track('invalid', {}, {}, { distinct_id })
      assert.ok(warnings.length > before, 'expected invalid ID warning')
    }
    await track('two', {}, {}, { distinct_id: 'user-2' })
    assert.deepEqual((await flush(2)).map(e => [e.event, e.distinct_id]), [['one', 'user-1'], ['two', 'user-2']])
    assert.equal(batches().length, 1)
  }),
  serverCheck(['C-SRV-4'], 'memory only', async ({ adapter, init, server, track, events, wait, send }) => {
    server.mode('offline')
    await init({ flush_at: 1, shutdown_timeout_ms: 100 })
    await track('offline')
    await wait(() => events().length > 0)
    assert.deepEqual(await readdir(adapter.stateDir), [])
    await adapter.restart()
    const offset = events().length
    server.mode('ok')
    await init()
    await send('flush')
    await wait(() => events().length > offset, 1500, false)
    assert.deepEqual(await readdir(adapter.stateDir), [])
  }),
  serverCheck(['C-SRV-4', 'C-BATCH-4'], 'count eviction once', async ({ init, track, flush, batches }) => {
    await init({ max_queued_events: 100, flush_at: 200 })
    for (let i = 0; i < 102; i++) await track(String(i))
    await flush(100)
    await track('next')
    await flush(101)
    assert.deepEqual(batches().map(b => b.sdk.dropped ?? 0), [2, 0])
  }),
  serverCheck(['C-SRV-5'], 'server properties', async ({ init, track, flush }) => {
    await init({ default_props: { $platform: 'default', base: true, key: 'default' } })
    await track('first', { key: 'caller' })
    await track('second', { $platform: 'caller' })
    const [{ props }, second] = await flush(2)
    assert.equal(props.$platform, 'server')
    assert.ok(typeof props.$runtime === 'string' && props.$runtime && props.$runtime === props.$runtime.toLowerCase())
    for (const key of ['$session_id', '$os', '$os_version', '$locale', '$screen', '$device_model', '$browser'])
      assert.ok(!(key in props), key)
    assert.equal(props.base, true)
    assert.equal(props.key, 'caller')
    assert.equal(second.props.$platform, 'caller')
  }),
  serverCheck(['C-SRV-5', 'C-SRV-6'], 'interleaved contexts', async ({ init, context, track, flush }) => {
    await init({ default_props: { key: 'default' } })
    const a = await context({ distinct_id: 'a', props: { key: 'a', private: true, $platform: 'context' } })
    const b = await context({ distinct_id: 'b', props: { key: 'b' } })
    await track('first', {}, {}, { context: a, distinct_id: undefined })
    await track('second', {}, {}, { context: b, distinct_id: undefined })
    await track('override', { key: 'caller' }, {}, { context: a, distinct_id: 'c' })
    await track('again', {}, {}, { context: a, distinct_id: undefined })
    const events = await flush(4)
    assert.deepEqual(events.map(e => [e.distinct_id, e.props.key]), [['a', 'a'], ['b', 'b'], ['c', 'caller'], ['a', 'a']])
    assert.equal(events[0].props.$platform, 'context')
    assert.equal(events[0].props.private, true)
    assert.ok(!('private' in events[1].props))
  }, 'context'),
  serverCheck(['C-SRV-7'], 'shutdown drains', async ({ init, track, shutdown, events, warnings, wait }) => {
    await init({ flush_at: 1 })
    await track('one')
    await track('two')
    await shutdown()
    assert.deepEqual(events().map(e => e.event), ['one', 'two'])
    const before = warnings.length
    await track('late')
    assert.ok(warnings.length > before)
    await wait(() => events().length > 2, 350, false)
  }),
  serverCheck(['C-SRV-7'], 'offline shutdown', async ({ server, init, track, shutdown, warnings }) => {
    server.mode('offline')
    await init({ shutdown_timeout_ms: 1000 })
    await track('one')
    await track('two')
    const before = warnings.length
    const start = performance.now()
    await shutdown()
    assert.ok(performance.now() - start <= 2000)
    assert.ok(warnings.slice(before).some(w => /\b2\b/.test(w)), 'expected undelivered count')
  }),
  serverCheck(['C-SRV-7'], 'termination', async ({ adapter, init, track, events }) => {
    await init()
    await track('pending')
    const { code, signal } = await adapter.terminate()
    // The runtime's default exit: death by the signal, or a clean stop (the BEAM exits 0).
    assert.ok(signal === 'SIGTERM' || code === 143 || code === 0, 'exit ' + JSON.stringify({ code, signal }))
    assert.deepEqual(events().map(e => e.event), ['pending'])
  }, 'signals'),
  serverCheck(['C-SRV-8'], 'response before delivery', async ({ init, server, track, request_end, wait, events }) => {
    server.mode({ slow: 3000 })
    await init()
    await track('pending')
    const start = performance.now()
    await request_end()
    assert.ok(performance.now() - start < 1000)
    await wait(() => events().length > 0)
    assert.equal(events()[0].event, 'pending')
  }, 'per_request'),
  serverCheck(['C-SRV-8'], 'retry at request end', async ({ init, server, track, request_end, wait, batches, requests }) => {
    server.mode('offline')
    await init()
    await track('offline')
    await request_end()
    await wait(() => batches().length > 0)
    server.mode('ok')
    await delay(1300)
    await request_end()
    await wait(() => batches().length >= 2)
    const [first, retry] = batches()
    assert.ok(requests()[1].at - requests()[0].at >= 790)
    assert.ok(first.batch_id && first.batch_id === retry.batch_id)
    assert.deepEqual(retry.events, first.events)
    assert.equal(retry.events[0].event, 'offline')
  }, 'per_request'),
  serverCheck(['C-SRV-9'], 'empty error trails and rate limit', async ({ init, track, capture, flush, wait, events }) => {
    await init()
    await track('step')
    for (let i = 0; i < 7; i++) await capture()
    await flush(6)
    await wait(() => events().length > 6, 350, false)
    for (const e of events().slice(1)) {
      assert.equal(e.event, '$error')
      assert.deepEqual(e.props.$trail, [])
      assert.equal(e.props.$environment, 'production')
    }
  }),
  serverCheck(['C-SRV-10'], 'explicit time', async ({ init, track, flush }) => {
    await init()
    const time = 1700000000123
    await track('import', {}, { time })
    assert.equal((await flush())[0].time, time)
  }),
]
