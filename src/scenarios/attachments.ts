import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Scenario } from '../runner.js'
import { check } from './helpers.js'

const pages = JSON.parse(readFileSync(new URL('../../fixtures/no-screenshot-cases.json', import.meta.url), 'utf8'))
type Client = Parameters<Parameters<typeof check>[2]>[0]
const shot = { attach_screenshot: true }

async function setup(c: Client, options: Record<string, unknown> = shot, masking = 'ok') {
  await c.init(options)
  await c.send('attachment_source', { screenshot: { format: 'png', bytes: 1000 }, masking, log: ['a', 'b'] })
}

async function capture(c: Client, kind?: 'screenshot' | 'log', unhandled = true) {
  const count = c.events().length
  await c.capture('failure ' + count, { unhandled })
  const errors = (await c.flush(count + 1)).slice(count).filter(e => e.event === '$error')
  assert.equal(errors.length, 1)
  const list = errors[0].props.$attachments
  if (!kind) return assert.equal(list, undefined)
  assert.ok(Array.isArray(list))
  assert.equal(list.length, 1)
  const { id, bytes } = list[0]
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  assert.ok(Number.isInteger(bytes) && bytes > 0)
  assert.deepEqual(list, [{ id, kind, bytes: kind === 'screenshot' ? 1000 : bytes }])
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
  }, 'screenshot', 'hangs'),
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
].map(s => ({ ...s, minContract: '1.3' }))
