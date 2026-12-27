import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { deaths } from './errors.js'
import type { Scenario } from '../runner.js'
import { check, shared } from './helpers.js'

const company = { company: 'acme' }
const account = { type: 'company', group_id: 'acme', props: { plan: 'pro' } }

function checkSet(event: { event: string, props: Record<string, unknown> }) {
  assert.equal(event.event, '$group_set')
  assert.equal(event.props.$group_type, account.type)
  assert.equal(event.props.$group_id, account.group_id)
  assert.deepEqual(event.props.$set, account.props)
}

const remembered = check('C-GRP-1', 'groups', async ({ init, track, send, flush, adapter, capture }) => {
  await init()
  await track('before')
  await send('group', account)
  await send('group', { type: 'team', group_id: 't1' })
  await track('both')
  const [before, set, both] = await flush(3)
  assert.ok(!('$groups' in before.props))
  checkSet(set)
  assert.deepEqual(set.props.$groups, company)
  assert.equal(both.event, 'both')
  assert.deepEqual(both.props.$groups, { ...company, team: 't1' })
  await send('group', { type: 'team', group_id: null })
  await adapter.restart()
  await init()
  await track('after')
  await capture()
  const events = await flush(5)
  for (const name of ['after', '$error'])
    assert.deepEqual(events.find(e => e.event === name)?.props.$groups, company)
  await send('reset')
  await track('reset')
  const reset = await flush(6)
  assert.equal(reset.length, 6)
  assert.ok(!('$groups' in reset[5].props))
}, 'groups')

const everyEvent = check('C-GRP-1', 'groups on every event', async ({ init, send, track, clock, flush }) => {
  await init()
  await send('group', { type: 'company', group_id: 'acme' })
  await send('identify', { user_id: 'user' })
  await send('set', { props: { plan: 'pro' } })
  await track('purchase')
  await send('time', { name: 'checkout' })
  await clock(100)
  await send('time_end', { name: 'checkout' })
  const events = await flush(4)
  for (const name of ['$identify', '$set', 'purchase'])
    assert.deepEqual(events.find(e => e.event === name)?.props.$groups, company)
  const timing = events.find(e => e.event === '$timing')
  assert.ok(timing)
  assert.ok(!('$groups' in timing.props))
}, 'groups')

const limits = check('C-GRP-2', 'group limits', async ({ init, send, warnings, track, flush }) => {
  await init()
  async function reject(invalid: Record<string, unknown>) {
    const before = warnings.length
    await send('group', { ...account, type: 'a', ...invalid })
    assert.ok(warnings.length > before)
  }
  await reject({ type: 'Company' })
  const groups = { a: '1', b: '2', c: '3', d: '4', e: '5' }
  for (const [type, group_id] of Object.entries(groups)) await send('group', { type, group_id })
  await reject({ group_id: '' })
  await reject({ group_id: 'x'.repeat(256) })
  await reject({ type: 'sixth' })
  await reject({ props: [] })
  await track('unchanged')
  const events = await flush()
  assert.deepEqual(events.map(e => e.event), ['unchanged'])
  assert.deepEqual(events[0].props.$groups, groups)
}, 'groups')

const idLength = check('C-GRP-2', 'group id length', async ({ init, send, warnings, track, flush }) => {
  await init()
  const id = '😀'.repeat(255)
  const before = warnings.length
  await send('group', { type: 'company', group_id: id })
  assert.equal(warnings.length, before)
  await send('group', { type: 'team', group_id: '😀'.repeat(256) })
  assert.ok(warnings.length > before)
  await track('sized')
  const events = await flush()
  assert.deepEqual(events.map(e => e.event), ['sized'])
  assert.deepEqual(events[0].props.$groups, { company: id })
}, 'groups')

const whileOut = check('C-GRP-3', 'groups while opted out', async ({ init, send, track, flush }) => {
  await init()
  await send('group', { type: 'company', group_id: 'acme' })
  await send('opt_out')
  await send('group', { type: 'company', group_id: 'other', props: { plan: 'x' } })
  await send('group', { type: 'team', group_id: 't1' })
  await send('opt_in')
  await track('back')
  const events = await flush()
  assert.deepEqual(events.map(e => e.event), ['back'])
  assert.deepEqual(events[0].props.$groups, company)
}, 'groups')

const previousAccounts = deaths.map(([name, need, death]) =>
  check('C-GRP-3', 'previous run accounts after ' + name, async c => {
    const { init, send, track, flush, events, wait } = c
    await init()
    await send('group', { type: 'company', group_id: 'acme' })
    await track('before')
    await flush()
    await death(c)
    await delay(1500)
    await init()
    await track('after')
    await send('flush')
    const recovered = () => events().find(e => e.event === '$error' && e.props.$fatal === true)
    await wait(() => !!recovered())
    assert.deepEqual(recovered()!.props.$groups, company, "report lacks the earlier run's accounts")
  }, 'groups', 'previous_run', need))

const perCall = check('C-GRP-4', 'per-call groups', async ({ init, track, send, flush, warnings }) => {
  await init()
  await track('with', {}, { groups: company })
  await track('without')
  await send('group', { ...account, distinct_id: 'user-2' })
  const before = warnings.length
  await track('invalid', {}, { groups: { Company: 'acme' } })
  assert.ok(warnings.length > before)
  const events = await flush(4)
  assert.deepEqual(events.map(e => e.event), ['with', 'without', '$group_set', 'invalid'])
  assert.deepEqual(events[0].props.$groups, company)
  assert.ok(!('$groups' in events[1].props))
  checkSet(events[2])
  assert.equal(events[2].distinct_id, 'user-2')
  assert.ok(!('$groups' in events[3].props))
}, 'groups')

const perCallEdges = check('C-GRP-4', 'per-call group edges', async ({ init, track, send, flush, warnings }) => {
  await init()
  const distinct_id = 'user-2'
  let before = warnings.length
  await send('group', { distinct_id, type: 'company', group_id: 'acme' })
  assert.equal(warnings.length, before)
  await send('group', { ...account, distinct_id, type: 'Company' })
  assert.ok(warnings.length > before)
  before = warnings.length
  await track('six', {}, { groups: { a: '1', b: '2', c: '3', d: '4', e: '5', f: '6' } })
  assert.ok(warnings.length > before)
  before = warnings.length
  await track('long', {}, { groups: { company: '😀'.repeat(256) } })
  assert.ok(warnings.length > before)
  const wide = { company: '😀'.repeat(255) }
  before = warnings.length
  await track('wide', {}, { groups: wide })
  assert.equal(warnings.length, before)
  const events = await flush(3)
  assert.deepEqual(events.map(e => e.event), ['six', 'long', 'wide'])
  assert.ok(!('$groups' in events[0].props))
  assert.ok(!('$groups' in events[1].props))
  assert.deepEqual(events[2].props.$groups, wide)
}, 'groups')

export const groups: Scenario[] = [
  { ...remembered, rules: [...remembered.rules, 'C-GRP-3'], minContract: '1.3' },
  { ...everyEvent, minContract: '1.3' },
  { ...limits, minContract: '1.3' },
  { ...idLength, minContract: '1.3' },
  { ...whileOut, minContract: '1.3' },
  ...previousAccounts.map(s => ({ ...s, minContract: '1.3' as const })),
  { ...perCall, rules: [...perCall.rules, 'C-GRP-2'], profiles: ['server'], minContract: '1.3' },
  { ...perCallEdges, rules: [...perCallEdges.rules, 'C-GRP-2'], profiles: ['server'], minContract: '1.3' },
  { ...shared('C-WIRE-4', 'group set refused', async ({ init, track, warnings, flush }) => {
    await init()
    const before = warnings.length
    await track('$group_set', { $group_type: 'company', $group_id: 'acme', $set: {} })
    assert.ok(warnings.length > before)
    await track('valid')
    assert.deepEqual((await flush()).map(e => e.event), ['valid'])
  }, 'groups'), minContract: '1.3' },
]
