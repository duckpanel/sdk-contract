import assert from 'node:assert/strict'
import type { Scenario } from '../runner.js'
import { check, shared } from './helpers.js'

const staging = { release: 'r1', environment: 'staging' }

function source(props: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(props).filter(([key]) =>
    key.startsWith('$referrer') || key.startsWith('$utm_')))
}

export const session: Scenario[] = [
  check('C-ID-5', 'session mark', async ({ init, track, send, flush, adapter }) => {
    await init()
    await track('a')
    await track('b')
    const [a, b] = await flush(2)
    assert.equal(a.props.$session_start, true)
    assert.ok(!('$session_start' in b.props))
    await send('reset')
    await track('c')
    assert.equal((await flush(3))[2].props.$session_start, true)
    await adapter.restart()
    await init()
    await track('d')
    assert.equal((await flush(4))[3].props.$session_start, true)
  }, 'session_start'),
  check('C-ID-5', 'session mark after refused event', async ({ init, track, flush, warnings }) => {
    await init()
    const before = warnings.length
    await track('')
    assert.ok(warnings.length > before)
    await track('a')
    const [a] = await flush()
    assert.equal(a.event, 'a')
    assert.equal(a.props.$session_start, true)
  }, 'session_start'),
  check('C-ID-5', 'session mark on app start', async ({ init, send, track, flush }) => {
    await init()
    await send('perf_start', { duration_ms: 100, kind: 'cold' })
    await track('a')
    const [start, a] = await flush(2)
    assert.equal(start.event, '$app_start')
    assert.equal(start.props.$session_start, true)
    assert.ok(!('$session_start' in a.props))
  }, 'session_start', 'app_start'),
  check('C-WIRE-4', 'reserved properties', async ({ init, send, track, flush, warnings }) => {
    await init()
    const before = warnings.length
    await send('register', { props: { $session_start: 'x' } })
    await track('a', { $session_start: false })
    await track('b', { $session_start: true })
    const [a, b] = await flush(2)
    assert.equal(a.props.$session_start, true)
    assert.ok(!('$session_start' in b.props))
    assert.ok(warnings.length >= before + 3)
  }, 'session_start'),
  check('C-PLAT-15', 'web source', async ({ send, init, track, flush, warnings }) => {
    await send('page', {
      url: 'https://shop.example/landing?utm_source=news&utm_campaign=spring&x=1',
      referrer: 'https://www.search.example/q?words=secret',
    })
    await init()
    await track('first')
    await track('second')
    const before = warnings.length
    await track('a', { $utm_source: 'own' })
    assert.ok(warnings.length > before)
    const events = await flush(3)
    assert.equal(events[0].props.$session_start, true)
    assert.deepEqual(source(events[0].props), {
      $referrer_host: 'www.search.example', $utm_source: 'news', $utm_campaign: 'spring',
    })
    for (const event of events.slice(1)) assert.deepEqual(source(event.props), {})
    assert.doesNotMatch(JSON.stringify(events), /secret|landing|shop\.example|\/q\?|x=1|"\$?x"/)
  }, 'web_source', 'session_start'),
  check('C-PLAT-15', 'same-host referrer', async ({ send, init, track, flush }) => {
    await send('page', { url: 'https://shop.example/', referrer: 'https://SHOP.example:8080/from' })
    await init()
    await track('a')
    const [a] = await flush()
    assert.ok(!('$referrer_host' in a.props))
  }, 'web_source', 'session_start'),
  shared('C-AUTO-4', 'release on events', async ({ init, track, capture, flush, adapter }) => {
    await init(staging)
    await track('a')
    await capture()
    const events = await flush(2)
    for (const name of ['a', '$error']) {
      const event = events.find(e => e.event === name)
      assert.equal(event?.props.$release, 'r1')
      assert.equal(event?.props.$environment, 'staging')
    }
    await adapter.restart()
    await init({ release: 'r2', environment: 'production' })
    await track('b')
    const b = (await flush(3)).find(e => e.event === 'b')
    assert.ok(b)
    assert.equal(b.props.$release, 'r2')
    assert.ok(!('$environment' in b.props))
  }, 'release_on_events'),
  check('C-AUTO-4', 'release on performance events', async ({ init, send, flush }) => {
    await init(staging)
    await send('time', { name: 'a' })
    await send('time_end', { name: 'a' })
    const timing = (await flush()).find(e => e.event === '$timing')
    assert.equal(timing?.props.$release, 'r1')
    assert.equal(timing?.props.$environment, 'staging')
  }, 'release_on_events'),
].map(s => ({ ...s, minContract: '1.3' }))
