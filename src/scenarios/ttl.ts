import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { check, shared } from './helpers.js'

const cases = JSON.parse(readFileSync(new URL('../../fixtures/ttl-cases.json', import.meta.url), 'utf8'))
const warning = 'duckpanel: ttl must be { months, weeks, days } in whole numbers, adding up to 1 to 3650 days; ignored'

export const ttl = [
  shared('C-TTL-1', 'wire lifetime', async ({ init, track, flush }) => {
    await init()
    await track('plain')
    await track('maximum', {}, { ttl: { days: 3650 } })
    const [plain, max] = await flush(2)
    assert.ok(!('ttl_days' in plain))
    assert.equal(max.ttl_days, 3650)
    assert.ok(!('ttl_days' in plain.props || 'ttl_days' in max.props))
  }),
  shared('C-TTL-2', 'mixed parts', async ({ init, track, flush }) => {
    await init({ ttl: { weeks: 2, days: 1 } })
    await track('default')
    await track('mixed', {}, { ttl: { months: 0, weeks: 1, days: 2 } })
    assert.deepEqual((await flush(2)).map(e => e.ttl_days), [15, 9])
  }),
  shared('C-TTL-3', 'UTC calendar', async ({ send }) => {
    assert.equal(cases.length, 8)
    for (const { ttl, time_ms, days } of cases)
      assert.equal(await send('ttl_days', { ttl, time_ms }), days, JSON.stringify({ ttl, time_ms }))
  }),
  shared('C-TTL-4', 'invalid defaults and overrides', async ({ init, track, flush, warnings }) => {
    await init({ ttl: { months: 120 } })
    await track('default')
    const invalid = [7, {}, { years: 1 }, { days: '1' }, { weeks: -1 }, { months: 0.5 }, { days: 0 }, { days: 3651 }]
    for (const ttl of invalid) await track('invalid', {}, { ttl })
    const events = await flush(invalid.length + 1)
    assert.ok(events.every(e => !('ttl_days' in e)))
    assert.deepEqual(warnings.filter(w => w.includes('ttl')), Array(invalid.length + 1).fill(warning))
  }),
  shared('C-TTL-5', 'shorter of default and override', async ({ init, track, flush }) => {
    await init({ ttl: { months: 1 } })
    await track('default')
    await track('long', {}, { ttl: { days: 40 } })
    await track('short', {}, { ttl: { days: 1 } })
    for (const e of await flush(3)) {
      const date = new Date(e.time)
      const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2, 0))
      const next = new Date(date)
      next.setUTCMonth(date.getUTCMonth() + 1, Math.min(date.getUTCDate(), last.getUTCDate()))
      assert.equal(e.ttl_days, e.event === 'short' ? 1 : (next.getTime() - e.time) / 86400000)
    }
  }),
  shared('C-TTL-6', 'internal events', async ({ adapter, init, send, track, capture, flush }) => {
    await init({ ttl: { days: 9 } })
    await track('$custom', {}, { ttl: { days: 1 } })
    if (adapter.profile === 'server') await send('set', { props: { points: 1 } })
    else await send('identify', { user_id: 'user' })
    await capture()
    assert.deepEqual((await flush(3)).map(e => [e.event, e.ttl_days]),
      [['$custom', 9], [adapter.profile === 'server' ? '$set' : '$identify', 9], ['$error', 9]])
  }),
  check('C-TTL-7', 'queued lifetime', async ({ init, track, adapter, server, flush, events }) => {
    server.mode('offline')
    await init()
    await track('saved', {}, { ttl: { weeks: 1 } })
    await adapter.restart()
    const offset = events().length
    server.mode('ok')
    await init({ ttl: { days: 2 } })
    const saved = (await flush(offset + 1))[offset]
    assert.equal(saved.event, 'saved')
    assert.equal(saved.ttl_days, 7)
  }, 'storage'),
]
