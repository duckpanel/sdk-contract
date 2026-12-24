import assert from 'node:assert/strict'
import type { Scenario } from '../runner.js'
import { check } from './helpers.js'

function fatal(events: { event: string, props: Record<string, unknown> }[], type: string, mechanism: string) {
  assert.deepEqual(events.map(e => e.event), ['$error'])
  const p = events[0].props
  assert.equal(p.$error_type, type)
  assert.equal(p.$mechanism, mechanism)
  assert.equal(p.$handled, false)
  assert.equal(p.$fatal, true)
  return p
}

const hangsOff: Parameters<typeof check>[2] = async ({ init, send, track, flush }) => {
  await init({ performance: { hangs: false } })
  await send('perf_hang', { duration_ms: 2500 })
  await track('probe')
  assert.deepEqual((await flush()).map(e => e.event), ['probe'])
}

export const hangs: Scenario[] = [
  check('C-PERF-1', 'hang number', async ({ init, screen, send, clock, flush }) => {
    await init()
    await screen('Feed')
    const durations = async () => (await flush(0)).filter(e => e.event === '$hang')
      .map(e => [e.props.$duration_ms, e.props.$screen_name])
    await send('perf_hang', { duration_ms: 499 })
    assert.deepEqual(await durations(), [])
    await send('perf_hang', { duration_ms: 600 })
    assert.deepEqual(await durations(), [[600, 'Feed']])
    await send('perf_hang', { duration_ms: 600 })
    assert.deepEqual(await durations(), [[600, 'Feed']])
    await clock(10000)
    await send('perf_hang', { duration_ms: 700 })
    assert.deepEqual(await durations(), [[600, 'Feed'], [700, 'Feed']])
  }, 'hangs'),
  check('C-PERF-1', 'hang threshold clamp', async ({ init, warnings, send, clock, flush }) => {
    const before = warnings.length
    await init({ hang_threshold_ms: 100 })
    assert.ok(warnings.length > before)
    await send('perf_hang', { duration_ms: 260 })
    await clock(10000)
    await send('perf_hang', { duration_ms: 240 })
    assert.deepEqual((await flush()).map(e => [e.event, e.props.$duration_ms]), [['$hang', 260]])
  }, 'hangs'),
  check('C-HANG-1', 'hang error', async ({ init, send, clock, flush }) => {
    await init()
    await send('perf_hang', { duration_ms: 2500 })
    const events = await flush(2)
    assert.deepEqual(events.map(e => e.event).sort(), ['$error', '$hang'])
    const p = events.find(e => e.event === '$error')!.props
    assert.equal(p.$error_type, 'Hang')
    assert.equal(p.$mechanism, 'hang')
    assert.equal(p.$handled, false)
    assert.equal(p.$fatal, false)
    assert.ok(Array.isArray(p.$frames) && p.$frames.length)
    await clock(10000)
    await send('perf_hang', { duration_ms: 1999 })
    assert.deepEqual((await flush(3)).slice(2).map(e => e.event), ['$hang'])
  }, 'hangs', 'hang_errors'),
  check('C-PERF-6', 'hangs off', hangsOff, 'hangs'),
  check('C-HANG-1', 'hang errors off', hangsOff, 'hangs', 'hang_errors'),
  check('C-HANG-1', 'hang then kill', async ({ init, send, adapter, flush }) => {
    await init()
    await send('perf_hang', { duration_ms: 2500, recovers: false })
    await adapter.kill()
    await init()
    const p = fatal(await flush(), 'Hang', 'hang')
    assert.ok(Array.isArray(p.$frames) && p.$frames.length)
  }, 'hangs', 'hang_errors'),
  check('C-HANG-2', 'exit records', async ({ init, send, adapter, flush }) => {
    await init()
    let count = 0
    for (const reason of ['anr', 'oom', 'oom_probable']) {
      await send('last_exit', { reason })
      await adapter.restart()
      await init()
      const events = await flush(count + 1)
      const p = fatal(events.slice(count++), reason === 'anr' ? 'ANR' : 'OutOfMemory', reason === 'anr' ? 'anr' : 'oom')
      if (reason === 'oom_probable') assert.equal(p.$probable, true)
    }
  }, 'exit_reasons'),
  check('C-HANG-2', 'off', async ({ init, send, adapter, track, flush }) => {
    await init({ capture_errors: false })
    await send('last_exit', { reason: 'anr' })
    await adapter.restart()
    await init({ capture_errors: false })
    await track('probe')
    assert.deepEqual((await flush()).map(e => e.event), ['probe'])
  }, 'exit_reasons'),
  check('C-HANG-2', 'record wins', async ({ init, send, adapter, flush }) => {
    await init()
    await send('perf_hang', { duration_ms: 2500, recovers: false })
    await send('last_exit', { reason: 'anr' })
    await adapter.kill()
    await init()
    fatal(await flush(), 'ANR', 'anr')
  }, 'hangs', 'hang_errors', 'exit_reasons'),
  check('C-HANG-2', 'crash wins', async ({ init, send, crash, flush, wait, events }) => {
    await init()
    await send('last_exit', { reason: 'exit' })
    await crash()
    await init()
    await flush()
    const errors = () => events().filter(e => e.event === '$error')
    await wait(() => errors().length > 1, 300, false)
    assert.deepEqual(errors().map(e => e.props.$mechanism), ['signal'])
  }, 'native_frames', 'exit_reasons'),
].map(s => ({ ...s, minContract: '1.3' }))
