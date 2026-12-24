import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import type { Scenario } from '../runner.js'
import { check } from './helpers.js'

const pages = JSON.parse(readFileSync(new URL('../../fixtures/no-screenshot-cases.json', import.meta.url), 'utf8'))
type Client = Parameters<Parameters<typeof check>[2]>[0]
const shot = { attach_screenshot: true }

async function setup(c: Client, options: Record<string, unknown> = shot, masking = 'ok') {
  await c.init(options)
  await c.send('attachment_source', { screenshot: { format: 'png', bytes: 1000 }, masking, log: ['a', 'b'] })
}

async function report(c: Client, unhandled = true) {
  const count = c.events().length
  await c.capture('failure ' + count, { unhandled })
  const errors = (await c.flush(count + 1)).slice(count).filter(e => e.event === '$error')
  assert.equal(errors.length, 1)
  return errors[0].props
}

async function capture(c: Client, kind?: 'screenshot' | 'log', unhandled = true, size = 1000) {
  const props = await report(c, unhandled)
  const list = props.$attachments
  if (!kind) return assert.equal(list, undefined)
  assert.ok(Array.isArray(list))
  assert.equal(list.length, 1)
  const { id, bytes } = list[0]
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  assert.ok(Number.isInteger(bytes) && bytes > 0)
  assert.deepEqual(list, [{ id, kind, bytes: kind === 'screenshot' ? size : bytes }])
  return { id, bytes, props }
}

async function upload(c: Client) {
  await c.wait(() => c.uploads().length > 0)
  return c.uploads()[0]
}

export const attachments: Scenario[] = [
  check('C-ATT-1', 'off by default', async c => {
    await setup(c, {})
    await capture(c)
  }, 'screenshot'),
  check('C-ATT-1', 'listed', async c => {
    await setup(c)
    await c.screen('Home')
    await capture(c, 'screenshot')
  }, 'screenshot'),
  check('C-ATT-1', 'log listed', async c => {
    await setup(c, { attach_logs: true })
    await capture(c, 'log')
  }, 'logs'),
  check('C-ATT-2', 'eligibility', async c => {
    await setup(c)
    await capture(c, undefined, false)
    await capture(c, 'screenshot')
    await capture(c)
    await capture(c)
    await c.clock(2000)
    await capture(c, 'screenshot')
  }, 'screenshot'),
  check('C-ATT-2', 'handled with attach_on all', async c => {
    await setup(c, { ...shot, attach_on: 'all' })
    await capture(c, 'screenshot', false)
  }, 'screenshot'),
  check('C-ATT-2', 'not on hangs', async c => {
    await setup(c)
    await c.send('perf_hang', { duration_ms: 2500 })
    const hang = (await c.flush(2)).find(e => e.event === '$error')
    assert.equal(hang?.props.$mechanism, 'hang')
    assert.equal(hang.props.$attachments, undefined)
  }, 'screenshot', 'hangs', 'hang_errors'),
  check('C-ATT-3', 'per-page cases', async c => {
    await setup(c, { ...shot, no_screenshot_on: pages.no_screenshot_on })
    for (const item of pages.cases) {
      if (item.screen !== null) {
        await c.screen(item.screen)
        await c.clock(2000)
      }
      await capture(c, item.shot ? 'screenshot' : undefined)
    }
  }, 'screenshot'),
  check('C-ATT-3', 'marker', async c => {
    await setup(c)
    await c.send('mark_no_capture', { on: true })
    await capture(c)
    await c.send('mark_no_capture', { on: false })
    await c.clock(2000)
    await capture(c, 'screenshot')
  }, 'screenshot'),
  check('C-ATT-5', 'fail closed', async c => {
    await setup(c, shot, 'unavailable')
    await capture(c)
  }, 'screenshot'),
  check('C-ATT-5', 'log survives unavailable masking', async c => {
    await setup(c, { ...shot, attach_logs: true }, 'unavailable')
    await capture(c, 'log')
  }, 'screenshot', 'logs'),
  check('C-ATT-5', 'mask off', async c => {
    await setup(c, { ...shot, mask: false }, 'unavailable')
    await capture(c, 'screenshot')
  }, 'screenshot'),
  {
    ...check('C-ATT-7', 'not wanted', async c => {
      await setup(c)
      await capture(c, 'screenshot')
      await c.wait(() => c.uploads().length > 0, 1500, false)
    }, 'screenshot'),
    rules: ['C-ATT-7', 'C-WIRE-1'],
  },
  check('C-ATT-7', 'wanted only', async c => {
    await setup(c, { ...shot, attach_logs: true })
    c.server.attachments(ids => {
      const list = c.events().find(e => e.event === '$error')?.props.$attachments
      return ids.filter(id => Array.isArray(list) && list.some(a => a.id === id && a.kind === 'screenshot'))
    })
    const list = (await report(c)).$attachments
    assert.ok(Array.isArray(list))
    assert.deepEqual(list.map(a => a.kind).sort(), ['log', 'screenshot'])
    const { id } = list.find(a => a.kind === 'screenshot')
    const u = await upload(c)
    assert.equal(u.method, 'PUT')
    assert.equal(u.url, `/v1/attachments/${id}?key=test`)
    assert.equal(u.headers.authorization, 'Bearer t-' + id)
    assert.equal(u.headers['content-type'], 'image/png')
    assert.equal(u.raw.length, 1000)
    await c.wait(() => c.uploads().length > 1, 1500, false)
  }, 'screenshot', 'logs'),
  check('C-ATT-7', 'retry', async c => {
    await setup(c)
    c.server.uploadMode({ status: 503 }, 1)
    c.server.attachments('all')
    const item = await capture(c, 'screenshot')
    await c.wait(() => c.uploads().length >= 2, 3000)
    const [first, second] = c.uploads()
    assert.equal(first.url, `/v1/attachments/${item?.id}?key=test`)
    assert.equal(second.url, first.url)
    assert.ok(second.at - first.at >= 790)
    assert.equal(c.uploads().length, 2)
  }, 'screenshot'),
  check('C-ATT-7', '409 completes', async c => {
    await setup(c)
    c.server.uploadMode({ status: 409 })
    c.server.attachments('all')
    await capture(c, 'screenshot')
    await upload(c)
    await c.wait(() => c.uploads().length > 1, 1500, false)
  }, 'screenshot'),
  ...['opt_out', 'reset'].map(cmd => check('C-ATT-7', cmd.replace('_', '-') + ' deletes', async c => {
    await setup(c)
    c.server.uploadMode('offline')
    c.server.attachments('all')
    await capture(c, 'screenshot')
    await upload(c)
    await c.send(cmd)
    await c.wait(() => c.uploads().length > 1, 2500, false)
  }, 'screenshot')),
  ...[204800, 358400].map(reencoded_bytes => check('C-ATT-6', 'screenshot size ' + reencoded_bytes, async c => {
    await c.init(shot)
    await c.send('attachment_source', { screenshot: { format: 'png', bytes: 409600, reencoded_bytes }, masking: 'ok' })
    c.server.attachments('all')
    if (reencoded_bytes === 358400) return void await capture(c)
    await capture(c, 'screenshot', true, 204800)
    assert.equal((await upload(c)).raw.length, 204800)
  }, 'screenshot')),
  check('C-ATT-6', 'log caps', async c => {
    await c.init({ attach_logs: true })
    const log = Array.from({ length: 599 }, (_, i) => 'L' + (i + 1))
    await c.send('attachment_source', { log: [...log, 'é'.repeat(3000)] })
    c.server.attachments('all')
    const item = await capture(c, 'log')
    const u = await upload(c)
    assert.equal(u.headers['content-type'], 'text/plain')
    assert.equal(u.raw.length, item?.bytes)
    const lines = gunzipSync(u.raw).toString().split('\n')
    assert.match(lines.pop()!, /^é{1,1024}$/)
    assert.deepEqual(lines, log.slice(100))
  }, 'logs'),
  check('C-ATT-4', 'screenshot veto', async c => {
    await setup(c, { ...shot, before_attachment: 'test' })
    await c.screen('Home')
    await capture(c)
  }, 'screenshot'),
  check('C-ATT-4', 'veto', async c => {
    await setup(c, { ...shot, attach_logs: true, before_attachment: 'test' })
    await c.screen('Home')
    c.server.attachments('all')
    const item = await capture(c, 'log')
    const line = gunzipSync((await upload(c)).raw).toString()
    assert.ok(!line.includes('\n'))
    assert.deepEqual(JSON.parse(line), {
      kind: 'log', screen_name: 'Home', error_type: item?.props.$error_type,
      handled: item?.props.$handled, fatal: item?.props.$fatal, count: 2,
    })
  }, 'logs'),
].map(s => ({ ...s, minContract: '1.3' }))
