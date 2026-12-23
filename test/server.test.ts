import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import { test, expect } from 'vitest'
import { startServer } from '../src/server.js'

const { _url, ...body } = JSON.parse(readFileSync('fixtures/requests/plain.json', 'utf8'))
const json = JSON.stringify(body)

test('records plain and gzip, returning 503 only once', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(() => server.close())
  server.mode({ status: 503 }, 1)
  const post = (gzip: boolean) => fetch(server.url + _url, {
    method: 'POST', body: gzip ? gzipSync(json) : json,
    headers: gzip ? { 'content-encoding': 'gzip' } : {},
    signal: AbortSignal.timeout(1500),
  })
  expect((await post(true)).status).toBe(503)
  expect((await post(false)).status).toBe(200)
  expect(server.requests()).toHaveLength(2)
  for (const request of server.requests())
    expect(request).toMatchObject({ url: _url, body, problems: [], at: expect.any(Number) })
  expect(server.requests()[0].headers['content-encoding']).toBe('gzip')
})

test('stall records invalid batches without answering', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(() => server.close())
  server.mode('stall')
  const response = fetch(server.url, {
    method: 'POST', body: '{}', signal: AbortSignal.timeout(2000),
  }).then(() => 'answered', () => 'disconnected')
  await expect.poll(() => server.requests().length).toBe(1)
  expect(server.requests()[0].problems).toContain('missing key in URL query')
  expect(await Promise.race([response, delay(60, 'pending')])).toBe('pending')
})

test('offline breaks the connection', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(() => server.close())
  server.mode('offline')
  await expect(fetch(server.url + _url, {
    method: 'POST', body: json, signal: AbortSignal.timeout(1500),
  })).rejects.toThrow(/fetch failed/)
  expect(server.requests()).toHaveLength(1)
})

test('detects gzip by bytes and retains exact POST payloads regardless of headers', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(() => server.close())
  for (const raw of [gzipSync(json), Buffer.from(json)]) {
    await fetch(server.url + _url, {
      method: 'POST', body: raw,
      headers: raw[0] === 31 ? {} : { 'content-encoding': 'gzip' },
    })
    expect(server.requests().at(-1)).toMatchObject({ raw, body, method: 'POST', problems: [] })
  }
})

test('attachment policy selects error attachments only', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(() => server.close())
  const props = { $attachments: [{ id: 'a', kind: 'log', bytes: 3 }] }
  const events = [{ event: '$error', props }, { event: 'other', props }]
  const post = () => fetch(server.url + _url, {
    method: 'POST', body: JSON.stringify({ ...body, events }),
  }).then(r => r.text())
  expect(await post()).toBe('{}')
  server.attachments('all')
  expect(await post()).toBe('{"ok":true,"attachments":[{"id":"a","token":"t-a"}]}')
  server.attachments(() => [])
  expect(await post()).toBe('{"ok":true,"attachments":[]}')
})

test('uploads have separate records and response modes', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(() => server.close())
  const url = '/v1/attachments/a?key=test'
  const put = (prefix = '') => fetch(server.url + prefix + url, { method: 'PUT', body: 'abc' })
  expect((await put()).status).toBe(200)
  expect(server.requests()).toHaveLength(0)
  expect(server.uploads()).toMatchObject([{ method: 'PUT', url, raw: Buffer.from('abc'),
    headers: expect.any(Object), at: expect.any(Number) }])
  server.uploadMode({ status: 503 }, 1)
  expect((await put('/prefix')).status).toBe(503)
  expect((await put()).status).toBe(200)
})
