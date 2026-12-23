import assert from 'node:assert/strict'
import { check, shared } from './helpers.js'

export const api = [
  check('C-API-1', 'public calls', async ({ adapter, init, send, track, flush }) => {
    assert.ok(['1.0', '1.1', '1.2', '1.3'].includes(adapter.hello.contract), 'contract ' + adapter.hello.contract)
    await init()
    await send('register', { props: { level: 1 } })
    await send('identify', { user_id: 'user' })
    for (const cmd of ['set', 'set_once', 'add']) await send(cmd, { props: { points: 1 } })
    await send('reset')
    await send('opt_out')
    await send('opt_in')
    assert.equal(await send('has_opted_out'), false)
    await track('ready')
    assert.equal((await flush())[0].event, 'ready')
  }),
  shared('C-API-2', 'second init', async ({ init, track, flush, requests, warnings }) => {
    await init()
    const before = warnings.length
    await init({}, 'other')
    await track('open')
    await flush()
    assert.equal(requests()[0].url, '/v1/batch?key=test')
    assert.ok(warnings.length > before)
  }),
  shared('C-API-3', 'before init', async ({ adapter, init, send, track, flush }) => {
    await track('early')
    if (adapter.profile === 'device') {
      await send('register', { props: { early: true } })
      await send('opt_out')
    }
    await init()
    await track('ready')
    const events = await flush()
    assert.deepEqual(events.map(e => e.event), ['ready'])
    assert.ok(!('early' in events[0].props))
  }),
  shared('C-API-4', 'early warning', async ({ track, warnings, init }) => {
    await track('early')
    await init()
    assert.ok(warnings.length)
  }),
  shared('C-API-5', 'explicit flush', async ({ init, track, flush }) => {
    await init()
    await track('a')
    await track('b')
    assert.deepEqual((await flush(2)).map(e => e.event), ['a', 'b'])
  }),
]
