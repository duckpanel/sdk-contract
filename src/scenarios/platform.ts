import assert from 'node:assert/strict'
import { check, shared } from './helpers.js'

export const platform = [
  check('C-PLAT-1', 'device metadata', async ({ init, track, flush }) => {
    await init({ app_version: '1.2.3' })
    await track('device')
    const { $app_version, $screen } = (await flush())[0].props
    assert.equal($app_version, '1.2.3')
    if ($screen !== undefined) assert.match($screen as string, /^\d+x\d+$/)
  }, 'device_info'),
  shared('C-PLAT-4', 'exception context', async ({ init, capture, flush }) => {
    await init()
    await capture()
    assert.deepEqual((await flush())[0].props.$context, { code: 7 })
  }, 'exceptions'),
  check('C-PLAT-5', 'available package version', async ({ init, track, flush }) => {
    await init()
    await track('version')
    assert.match((await flush())[0].props.$app_version as string, /\S/)
  }, 'app_version'),
  check('C-PLAT-6', 'stored anonymous ID', async ({ init, track, adapter, flush, events, wait }) => {
    await init()
    await track('first')
    const [first] = await flush()
    await adapter.restart()
    await init()
    await track('next')
    await adapter.send('flush')
    await wait(() => events().some(e => e.event === 'next'))
    const next = events().find(e => e.event === 'next')!
    assert.ok(first.distinct_id)
    assert.equal(next.distinct_id, first.distinct_id)
  }, 'storage'),
  ...['close', 'background', 'kill'].map(action =>
    check('C-PLAT-7', 'recover after ' + action, async ({ init, server, track, send, adapter, events, flush, wait }) => {
      server.mode('offline')
      await init()
      await track('pending')
      if (action === 'background') await send('background')
      // Godot permits one second of loss. Browser storage must survive immediately.
      if (action === 'kill' && /godot/i.test(adapter.hello.sdk))
        await wait(() => events().length > 0, 1350, false)
      if (action === 'close') await adapter.restart()
      else await adapter.kill()
      const offset = events().length
      server.mode('ok')
      await init()
      assert.equal((await flush(offset + 1))[offset].event, 'pending')
    }, 'storage', ...(action === 'background' ? ['lifecycle'] : []))),
  check('C-PLAT-8', 'background flush', async ({ init, track, send, wait, events }) => {
    await init()
    await track('background')
    await send('background')
    await wait(() => events().some(e => e.event === 'background'))
  }, 'lifecycle'),
  check('C-PLAT-9', 'plain beacon', async ({ init, track, send, wait, requests }) => {
    await init()
    await track('hidden')
    await send('background')
    await wait(() => requests().some(r => r.raw[0] !== 31 && !!r.body))
  }, 'beacon'),
  check('C-PLAT-9', 'beacon size limit', async ({ init, track, send, wait, requests }) => {
    await init()
    const props = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i, 'x'.repeat(8000)]))
    await track('small')
    await send('background')
    await wait(() => requests().some(r => r.raw[0] !== 31 && !!r.body))
    await track('large', props)
    await send('background')
    await wait(() => requests().some(r => r.raw.length > 61440 && r.raw[0] !== 31), 500, false)
  }, 'beacon'),
  shared('C-PLAT-10', 'gzip request', async ({ init, track, flush, requests }) => {
    await init()
    await track('gzip')
    await flush()
    assert.equal(requests()[0].raw.readUInt16BE(), 0x1f8b)
  }, 'gzip'),
  check('C-PLAT-13', 'default environment', async ({ init, capture, flush }) => {
    await init()
    await capture()
    assert.match((await flush())[0].props.$environment as string, /^(development|production)$/)
  }, 'dev_environment'),
  shared('C-PLAT-14', 'declared platform skips', async ({ adapter }) => {
    for (const [rule, reason] of Object.entries(adapter.hello.skips)) {
      assert.match(rule, /^C-(PLAT-([1-9]|1[0-3])|ERR-6|PERF-[1-6]|HANG-[12]|NAT-[24]|ATT-[1-7])$/)
      assert.ok(reason.trim())
    }
  }),
]
