import assert from 'node:assert/strict'
import { check, shared } from './helpers.js'

export const errors = [
  shared('C-ERR-1', 'error options', async ({ init, capture, flush }) => {
    await init({ capture_errors: true, environment: 'development', release: '1.2.3+4' })
    await capture()
    const [e] = await flush()
    assert.equal(e.props.$environment, 'development')
    assert.equal(e.props.$release, '1.2.3+4')
  }),
  shared('C-ERR-2', 'handled report', async ({ init, capture, flush }) => {
    await init()
    await capture()
    const [{ event, props }] = await flush()
    assert.equal(event, '$error')
    assert.equal(props.$error_message, 'failure')
    assert.ok(props.$error_type && props.$environment && props.$platform)
    assert.equal(props.$handled, true)
    assert.equal(props.$fatal, false)
    assert.ok(Array.isArray(props.$trail) && Array.isArray(props.$frames))
    for (const frame of props.$frames) {
      // Native stacks may lack columns, anonymous frames may lack names.
      assert.ok(frame.file || frame.function)
      for (const field of ['line', 'column'])
        if (field in frame) assert.ok(Number.isInteger(frame[field]))
      if ('in_app' in frame) assert.equal(typeof frame.in_app, 'boolean')
    }
  }),
  shared('C-ERR-3', 'report budget', async ({ adapter, init, send, capture, flush }) => {
    const props = Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['large' + i, 'x'.repeat(8000)]))
    if (adapter.profile === 'server') await init({ default_props: props })
    else {
      await init()
      await send('register', { props })
    }
    await capture()
    const [report] = await flush()
    assert.equal(report.event, '$error')
    assert.ok(Buffer.byteLength(JSON.stringify(report.props)) <= 65536, 'report exceeds 64 KiB')
    assert.ok(!('large0' in report.props))
  }),
  shared('C-ERR-3', 'UTF-8 truncation', async ({ init, capture, flush, requests }) => {
    await init()
    await capture('界'.repeat(3000))
    const message = (await flush())[0].props.$error_message as string
    assert.ok(/^界+$/.test(message) && Buffer.byteLength(message) <= 8192, 'invalid UTF-8 cut')
    assert.deepEqual(requests()[0].problems.filter(p => p.startsWith('events[')), [])
  }),
  shared('C-ERR-4', 'limit by message', async ({ init, capture, flush, events, wait }) => {
    await init()
    for (let i = 0; i < 7; i++) await capture()
    await capture('other')
    await flush(6)
    await wait(() => events().length > 6, 350, false)
    assert.deepEqual(events().map(e => e.props.$error_message), [...Array(5).fill('failure'), 'other'])
  }),
  check('C-ERR-5', 'event crumb', async ({ init, track, capture, flush }) => {
    await init()
    await track('step', { index: 2 })
    await capture()
    const trail = (await flush(2))[1].props.$trail as Record<string, unknown>[]
    const crumb = trail.find(c => c.kind === 'event' && c.message === 'step')
    assert.ok(crumb && Number.isInteger(crumb.t ?? crumb.time))
    assert.deepEqual(crumb.data, { index: 2 })
  }),
  check('C-ERR-6', 'kill on capture return', async ({ init, server, capture, adapter, events, flush }) => {
    server.mode('stall')
    await init()
    await capture()
    await adapter.kill()
    const offset = events().length
    server.mode('ok')
    await init()
    const report = (await flush(offset + 1))[offset]
    assert.equal(report.event, '$error')
    assert.equal(report.props.$error_message, 'failure')
  }, 'sync_storage'),
]
