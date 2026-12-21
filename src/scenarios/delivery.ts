import assert from 'node:assert/strict'
import { check, shared } from './helpers.js'

export const delivery = [
  shared('C-BATCH-1', 'threshold', async ({ init, track, wait, events }) => {
    await init({ flush_at: 2 })
    await track('one')
    await wait(() => events().length > 0, 150, false)
    await track('two')
    await wait(() => events().length === 2)
  }),
  shared('C-BATCH-1', '1 s interval', async ({ init, track, wait, events, requests }) => {
    const start = Date.now()
    await init({ flush_interval_ms: 1000 })
    await track('timer')
    await wait(() => events().length === 1, 1600)
    const elapsed = requests()[0].at - start
    assert.ok(elapsed >= 900 && elapsed <= 1600, 'interval took ' + elapsed + ' ms')
  }),
  shared('C-BATCH-2', 'default threshold', async ({ init, track, events, wait, batches }) => {
    await init()
    for (let i = 0; i < 50; i++) await track(String(i))
    await wait(() => events().length >= 50)
    assert.equal(batches()[0].events.length, 50)
  }),
  shared('C-BATCH-2', 'clamp flush threshold', async ({ init, warnings, track, wait, events }) => {
    await init({ flush_at: 0 })
    // Never feed an event into an unchecked zero-sized batch loop.
    assert.ok(warnings.length, 'missing flush_at warning')
    await track('one')
    await wait(() => events().length === 1)
  }),
  shared('C-BATCH-2', 'lower interval clamp', async ({ init, track, events, requests, wait, warnings }) => {
    const start = Date.now()
    await init({ flush_interval_ms: 100 })
    await track('clamp')
    await wait(() => events().length > 0, 1600)
    assert.ok(requests()[0].at - start >= 900)
    assert.ok(warnings.length)
  }),
  ...[{ flush_at: 501 }, { flush_interval_ms: 600001 },
    { max_queued_events: 99 }, { max_queued_events: 100001 }].map(options =>
    shared('C-BATCH-2', 'range ' + JSON.stringify(options), async ({ adapter, init, warnings, send }) => {
      await init(options)
      if (adapter.profile === 'device') await send('has_opted_out')
      assert.ok(warnings.length, 'expected clamp warning')
    })),
  shared('C-BATCH-3', 'oldest queued first', async ({ init, track, flush, batches }) => {
    await init({ max_queued_events: 100, flush_at: 200 })
    for (let i = 0; i < 102; i++) await track(String(i))
    assert.deepEqual((await flush()).map(e => e.event), Array.from({ length: 100 }, (_, i) => String(i + 2)))
    assert.equal(batches()[0].sdk.dropped, 2)
  }),
  check('C-BATCH-3', 'offline outbox eviction', async ({ init, server, track, adapter, wait, events }) => {
    server.mode('offline')
    await init({ max_queued_events: 100, flush_at: 50 })
    for (let i = 0; i < 101; i++) await track(String(i))
    await wait(() => events().length >= 50)
    await adapter.restart()
    const offset = events().length
    server.mode('ok')
    await init()
    await adapter.send('flush')
    await wait(() => events().length >= offset + 51)
    assert.deepEqual(events().slice(offset).map(e => Number(e.event)).sort((a, b) => a - b),
      Array.from({ length: 51 }, (_, i) => i + 50))
  }, 'storage'),
  check('C-BATCH-4', 'drops reset at build', async ({ init, server, track, adapter, wait, batches }) => {
    server.mode('offline')
    await init({ max_queued_events: 100, flush_at: 50 })
    for (let i = 0; i < 200; i++) await track(String(i))
    await adapter.restart()
    server.mode('ok')
    const offset = batches().length
    await init()
    await wait(() => batches().length >= offset + 2)
    assert.deepEqual(batches().slice(offset).map(b => b.sdk.dropped), [50, 50])
  }, 'storage'),
  ...[429, 503, 'offline', 204, 400].map(status =>
    shared('C-RETRY-1', 'response ' + status, async ({ init, server, track, wait, requests, batches }) => {
      const retry = status === 429 || status === 503 || status === 'offline'
      server.mode(typeof status === 'number' ? { status } : 'offline', retry ? 2 : 1)
      await init({ flush_at: 1 })
      await track('retry')
      await wait(() => requests().length > 0)
      await wait(() => requests().length > 1, 1800, retry)
      if (!retry) return
      await wait(() => requests().length >= 3, 3000)
      const [a, b, c] = requests()
      assert.ok(b.at - a.at >= 790 && b.at - a.at <= 1750, 'first retry outside jitter and scheduling tolerance')
      assert.ok(c.at - b.at >= 1590 && c.at - b.at <= 2950, 'second retry outside jitter and scheduling tolerance')
      const [first, second, third] = batches()
      assert.ok(first.batch_id && first.batch_id === second.batch_id && first.batch_id === third.batch_id)
    })),
  shared('C-RETRY-2', 'serial requests', async ({ init, server, track, wait, requests }) => {
    server.mode('stall')
    await init({ flush_at: 1 })
    await track('a')
    await wait(() => requests().length === 1)
    await track('b')
    await wait(() => requests().length > 1, 700, false)
  }),
  shared('C-RETRY-2', 'frozen retry', async ({ init, server, track, wait, requests, batches }) => {
    server.mode({ status: 503 }, 1)
    await init({ flush_at: 1 })
    await track('retry')
    await wait(() => requests().length >= 2, 2500)
    assert.ok(batches()[0].batch_id)
    assert.ok(requests()[0].raw.equals(requests()[1].raw), 'retry bytes changed')
  }),
  shared('C-RETRY-3', '30 s request timeout', async ({ init, server, track, wait, requests, batches }) => {
    server.mode('stall', 1)
    await init({ flush_at: 1 })
    await track('timeout')
    await wait(() => requests().length >= 2, 38000)
    assert.ok(requests()[1].at - requests()[0].at >= 30000)
    assert.equal(batches()[1].batch_id, batches()[0].batch_id)
  }),
  check('C-RETRY-4', 'saved retry immediately due', async ({ init, server, track, wait, requests, adapter, batches }) => {
    server.mode({ status: 503 })
    await init({ flush_at: 1 })
    await track('restart')
    await wait(() => requests().length >= 3, 5500)
    await wait(() => requests().length > 3, 300, false)
    await adapter.restart()
    server.mode('ok')
    await init()
    await wait(() => requests().length >= 4, 900)
    assert.equal(batches()[3].batch_id, batches()[0].batch_id)
  }, 'storage'),
]
