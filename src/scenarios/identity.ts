import assert from 'node:assert/strict'
import { check, shared } from './helpers.js'

const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i
const platforms = /^(web|ios|android|windows|macos|linux)$/

export const mergeOrder: Parameters<typeof check>[2] = async ({ init, send, track, flush }) => {
  await init()
  await send('register', { props: { x: 1, $platform: 'super', $session_id: 'super' } })
  await track('first')
  await track('second', { x: 2, $platform: 'caller', $session_id: 'caller' })
  const [a, b] = await flush(2)
  assert.equal(a.props.x, 1)
  for (const key of ['$platform', '$session_id']) {
    assert.ok(a.props[key] && a.props[key] !== 'super')
    assert.equal(b.props[key], 'caller')
  }
  assert.equal(b.props.x, 2)
}

export const identity = [
  check('C-AUTO-1', 'build target', async ({ adapter, init, track, flush }) => {
    await init()
    await track('target')
    const target = (await flush())[0].props.$platform
    if (/web|browser/i.test(adapter.hello.sdk)) assert.equal(target, 'web')
    else if (/godot/i.test(adapter.hello.sdk)) {
      assert.equal(target, ({ darwin: 'macos', win32: 'windows' } as Record<string, string>)[process.platform] ?? process.platform)
    } else if (target !== adapter.hello.sdk.toLowerCase()) assert.match(target as string, platforms)
  }),
  check('C-AUTO-2', 'OS and locale', async ({ init, track, flush }) => {
    await init()
    await track('device')
    const { $os, $locale } = (await flush())[0].props
    assert.match($os as string, platforms)
    if ($locale !== undefined) {
      assert.equal(typeof $locale, 'string')
      assert.equal(Intl.getCanonicalLocales($locale as string).length, 1)
    }
  }),
  check('C-AUTO-3', 'merge order', mergeOrder),
  check('C-ID-1', 'anonymous link', async ({ init, send, track, flush, warnings }) => {
    await init()
    await track('anon')
    for (const user_id of ['user', 'user']) await send('identify', { user_id })
    const before = warnings.length
    await send('identify', { user_id: '' })
    await track('known')
    const events = await flush()
    assert.deepEqual(events.map(e => e.event), ['anon', '$identify', 'known'])
    assert.match(events[0].distinct_id, uuid)
    assert.equal(events[1].props.$anon_distinct_id, events[0].distinct_id)
    assert.deepEqual(events.slice(1).map(e => e.distinct_id), ['user', 'user'])
    assert.ok(warnings.length > before)
  }),
  shared('C-ID-2', 'nested user updates', async ({ adapter, init, send, flush }) => {
    await init()
    const props = { points: 2 }
    const ids = ['first', 'second', 'third']
    for (const [i, cmd] of ['set', 'set_once', 'add'].entries())
      await send(cmd, adapter.profile === 'server' ? { props, distinct_id: ids[i] } : { props })
    const events = await flush(3)
    assert.deepEqual(events.map(e => e.event), ['$set', '$set_once', '$add'])
    if (adapter.profile === 'server') assert.deepEqual(events.map(e => e.distinct_id), ids)
    for (const e of events) assert.deepEqual(e.props[e.event], props)
  }),
  check('C-ID-3', 'reset including trail', async ({ init, send, track, capture, flush }) => {
    await init()
    await send('register', { props: { prior: true } })
    await track('old')
    await send('reset')
    await track('new')
    await capture()
    const [old, fresh, error] = await flush(3)
    assert.deepEqual([old.event, fresh.event, error.event], ['old', 'new', '$error'])
    assert.equal(old.props.prior, true)
    assert.ok(!('prior' in fresh.props))
    assert.match(fresh.distinct_id, uuid)
    assert.notEqual(old.distinct_id, fresh.distinct_id)
    assert.notEqual(old.props.$session_id, fresh.props.$session_id)
    const trail = error.props.$trail as { message: string }[]
    assert.deepEqual(trail.filter(c => ['old', 'new'].includes(c.message)).map(c => c.message), ['new'])
  }),
  check('C-ID-4', 'session per launch', async ({ adapter, init, track, flush, wait, events }) => {
    await init()
    await track('one')
    await track('two')
    const [first, second] = await flush(2)
    assert.ok(first.props.$session_id)
    assert.equal(first.props.$session_id, second.props.$session_id)
    await adapter.restart()
    await init()
    await track('next')
    await adapter.send('flush')
    await wait(() => events().some(e => e.event === 'next'))
    const next = events().find(e => e.event === 'next')!
    assert.ok(next.props.$session_id)
    assert.notEqual(first.props.$session_id, next.props.$session_id)
  }),
]
