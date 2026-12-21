import { expect, test } from 'vitest'
import { run } from '../src/runner.js'

const command = '"' + process.execPath + '" test/fake-adapter.mjs'

test('drives two scenarios, respecting both sources of skips', async () => {
  const lines: string[] = []
  const code = await run(command, [
    { id: 'identity', rules: ['C-1', 'C-3'], needs: ['gzip'], async run({ adapter, server, expect }) {
      expect.equal(await adapter.send('init', { key: 'test', options: {} }), server.url)
      expect.equal(await adapter.send('has_opted_out'), false)
      expect.equal(await adapter.send('identify', { user_id: 'abc' }), 'abc')
      expect.deepEqual(adapter.warnings, ['notice'])
      await adapter.restart()
      expect.equal(await adapter.send('has_opted_out'), true)
      await adapter.kill()
      expect.equal(await adapter.send('has_opted_out'), true)
    } },
    { id: 'missing', rules: ['C-4'], needs: ['beacon'], async run() { throw Error('ran') } },
  ], line => lines.push(line))
  expect(lines).toEqual(['PASS C-1', 'SKIP C-3 native only', 'SKIP C-4 missing capability beacon'])
  expect(code).toBe(0)
})

test('failure wins over pass, pass over skip, one line per rule', async () => {
  const lines: string[] = []
  const code = await run(command, [
    { id: 'assert', rules: ['C-1', 'C-2'], async run({ expect }) { expect.fail('one\ntwo') } },
    { id: 'pass', rules: ['C-1', 'C-5'], async run({ adapter, expect }) {
      expect.equal(await adapter.send('has_opted_out'), false)
    } },
    { id: 'skip', rules: ['C-5'], needs: ['beacon'], async run() {} },
    { id: 'error', rules: ['C-6'], async run({ adapter }) { await adapter.send('track') } },
  ], line => lines.push(line))
  expect(lines).toEqual(['FAIL C-1 assert: one two', 'FAIL C-2 assert: one two',
    'PASS C-5', 'FAIL C-6 error: bad event'])
  expect(code).toBe(1)
})
