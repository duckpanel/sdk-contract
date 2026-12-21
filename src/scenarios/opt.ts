import assert from 'node:assert/strict'
import { check } from './helpers.js'

export const opt = [
  check('C-OPT-1', 'saved consent', async ({ adapter, init, send }) => {
    await init({ opt_out_by_default: true })
    assert.equal(await send('has_opted_out'), true)
    await send('opt_in')
    await adapter.restart()
    await init({ opt_out_by_default: true })
    assert.equal(await send('has_opted_out'), false)
    await send('opt_out')
    await adapter.restart()
    await init()
    assert.equal(await send('has_opted_out'), true)
  }, 'storage'),
  check('C-OPT-2', 'wipe pending work', async ({ init, send, track, capture, server, wait, requests, batches }) => {
    server.mode('offline')
    await init({ max_queued_events: 100, flush_at: 200 })
    for (let i = 0; i < 101; i++) await track('old')
    await capture('old report')
    await send('flush')
    await wait(() => requests().length > 0)
    await track('queued')
    await send('opt_out')
    server.mode('ok')
    const offset = batches().length
    await send('opt_in')
    await capture('new report')
    await send('flush')
    await wait(() => batches().length > offset)
    const after = batches().slice(offset)
    assert.deepEqual(after.flatMap(b => b.events.map(e => e.props.$error_message)), ['new report'])
    assert.equal(after[0].sdk.dropped ?? 0, 0)
    assert.deepEqual(after[0].events[0].props.$trail, [])
  }),
  check('C-OPT-3', 'ignore calls but allow reset', async ({ init, track, send, flush, capture, warnings }) => {
    await init()
    await track('before')
    const [first] = await flush()
    await send('opt_out')
    const before = warnings.length
    await send('reset')
    await send('identify', { user_id: 'hidden' })
    for (const cmd of ['register', 'set', 'set_once', 'add']) await send(cmd, { props: { hidden: 1 } })
    await track('hidden')
    await capture()
    await send('opt_in')
    await track('after')
    const events = await flush(2)
    assert.deepEqual(events.map(e => e.event), ['before', 'after'])
    assert.ok(!('hidden' in events[1].props))
    assert.notEqual(events[1].distinct_id, first.distinct_id)
    assert.notEqual(events[1].distinct_id, 'hidden')
    assert.equal(warnings.length, before)
  }),
  check('C-OPT-4', 'cancel retries', async ({ init, track, send, server, requests, wait }) => {
    server.mode({ status: 503 }, 1)
    await init({ flush_at: 1, flush_interval_ms: 1000 })
    await track('old')
    await wait(() => requests().length === 1)
    await send('opt_out')
    await track('hidden')
    await send('flush')
    await wait(() => requests().length > 1, 1650, false)
    await send('opt_in')
    await track('new')
    await wait(() => requests().length === 2)
    await wait(() => requests().length > 2, 500, false)
  }),
  check('C-OPT-5', 'resume current identity', async ({ init, track, send, flush }) => {
    await init()
    await track('before')
    const [first] = await flush()
    await track('discard')
    await send('opt_out')
    await send('opt_in')
    await track('after')
    const events = await flush(2)
    assert.deepEqual(events.map(e => e.event), ['before', 'after'])
    assert.equal(events[1].distinct_id, first.distinct_id)
  }),
]
