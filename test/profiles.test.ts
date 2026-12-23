import { expect, test } from 'vitest'
import { setTimeout as delay } from 'node:timers/promises'
import { run } from '../src/runner.js'
import { check, shared } from '../src/scenarios/helpers.js'
import { startServer } from '../src/server.js'

const fake = '"' + process.execPath + '" test/fake-adapter.mjs '

test.each(['device', 'server'])('%s selects only its rules and preserves wire arguments', async profile => {
  const lines: string[] = []
  const sample = check('shared', 'sample', async c => {
    const line = await c.track('sample')
    if (profile === 'device') {
      expect(line).toBe('{"id":1,"cmd":"track","event":"sample","props":{},"options":{}}')
      expect(await c.capture()).toBe('{"id":2,"cmd":"capture_error","message":"failure","context":{"code":7}}')
    } else {
      expect(JSON.parse(String(line)).distinct_id).toBe('user-1')
      for (const cmd of ['set', 'set_once', 'add', 'capture_error']) {
        expect(JSON.parse(String(await c.send(cmd))).distinct_id).toBe('user-1')
      }
      const context = await c.context({ distinct_id: 'bound' })
      expect(JSON.parse(String(await c.track('other', {}, {}, { context, distinct_id: 'override' }))))
        .toMatchObject({ context: 'handle', distinct_id: 'override' })
      expect(JSON.parse(String(await c.send('track', { distinct_id: undefined })))).not.toHaveProperty('distinct_id')
      await c.request_end()
      await c.shutdown()
    }
  })
  await run(fake + (profile === 'server' ? '1.1 server per_request context' : '1.0'), [
    check('device', 'device', async () => { expect(profile).toBe('device') }),
    { ...sample, profiles: ['device', 'server'] },
    { id: 'server', rules: ['server'], profiles: ['server'], async run({ adapter }) {
      expect(await adapter.terminate()).toEqual({ code: null, signal: 'SIGTERM' })
      expect(await adapter.send('shutdown')).toContain('"cmd":"shutdown"')
    } },
  ], line => lines.push(line))
  expect(lines).toEqual(profile === 'device' ? ['PASS device', 'PASS shared'] : ['PASS shared', 'PASS server'])
})

test('rejects contract 1.4', async () => {
  const lines: string[] = []
  await run(fake + '1.4', [check('hello', 'version', async () => {})], line => lines.push(line))
  expect(lines).toEqual(['FAIL hello version: invalid adapter hello'])
})

test('slow records before delaying its 200', async () => {
  const server = await startServer()
  try {
    server.mode({ slow: 200 })
    const response = fetch(server.url).then(r => ({ status: r.status, at: Date.now() }))
    const deadline = Date.now() + 2000
    while (!server.requests().length && Date.now() < deadline) await delay(5)
    expect(server.requests()).toHaveLength(1)
    const recorded = Date.now()
    const result = await response
    expect(result.status).toBe(200)
    expect(result.at - recorded).toBeGreaterThanOrEqual(150)
  } finally {
    await server.close()
  }
})

test.each(['1.0', '1.1', '1.2', '1.2 server'])('%s gates endpoint commands and reports', async hello => {
  const lines: string[] = []
  const modern = hello.startsWith('1.2')
  await run(fake + hello, [
    shared('sample', 'sample', async c => {
      const options = modern ? JSON.stringify({ endpoint: c.server.url }) : '{}'
      expect(await c.init()).toBe(`{"id":1,"cmd":"init","key":"test","options":${options}}`)
      expect(await c.send('flush')).toBe('{"id":2,"cmd":"flush"}')
    }),
    { minContract: '1.2', ...shared('resolution', 'endpoint', async c => {
      expect(await c.endpoint()).toBe('{"id":1,"cmd":"endpoint"}')
      expect(await c.endpoint(null)).toBe('{"id":2,"cmd":"endpoint","endpoint":null}')
      expect(await c.endpoint(42)).toBe('{"id":3,"cmd":"endpoint","endpoint":42}')
    }) },
  ], line => lines.push(line))
  expect(lines).toEqual(modern ? ['PASS sample', 'PASS resolution'] : ['PASS sample'])
})

test.each(['1.2', '1.3'])('%s runs scenarios up to its contract', async contract => {
  const lines: string[] = []
  await run(fake + contract, [
    { minContract: '1.3', ...check('new', 'commands', async c => {
      expect(await c.clock(50)).toBe('{"id":1,"cmd":"clock","advance_ms":50}')
      expect(await c.screen('home')).toBe('{"id":2,"cmd":"screen","name":"home"}')
    }) },
    { minContract: '1.2', ...check('old', 'endpoint', async c => {
      expect(JSON.parse(String(await c.init())).options.endpoint).toBe(c.server.url)
    }) },
  ], line => lines.push(line))
  expect(lines).toEqual(contract === '1.2' ? ['PASS old'] : ['PASS new', 'PASS old'])
})

test('crash returns the exit and relaunches with the same state directory', async () => {
  const command = `"${process.execPath}" -e '
    const dir = process.env.DUCKPANEL_CONFORMANCE_STATE_DIR
    console.log(JSON.stringify({hello:{sdk:"fake",version:"1",contract:"1.3",capabilities:[],skips:{}}}))
    require("node:readline").createInterface({input:process.stdin}).on("line", line => {
      const {id, cmd} = JSON.parse(line)
      console.log(JSON.stringify({id, ok:true, value:[dir, process.pid]}))
      if (cmd === "crash") process.exit(7)
    })'`
  const lines: string[] = []
  await run(command, [check('crash', 'relaunch', async c => {
    const before = await c.send('init')
    expect(await c.crash()).toEqual({ code: 7, signal: null })
    const after = await c.send('init')
    expect(after).toEqual([c.adapter.stateDir, expect.any(Number)])
    expect(after).not.toEqual(before)
  })], line => lines.push(line))
  expect(lines).toEqual(['PASS crash'])
})
