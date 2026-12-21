import assert from 'node:assert/strict'
import { shared } from './helpers.js'

const warning = 'duckpanel: invalid endpoint; expected an http(s) base URL without query or fragment'

export const endpoint = [
  shared('C-END-1', 'default endpoint', async ({ endpoint }) => {
    for (const value of [undefined, null, '', '   '])
      assert.equal(await endpoint(value), 'https://ingest.duckpanel.io')
  }),
  shared('C-END-2', 'explicit endpoint', async ({ endpoint }) => {
    assert.equal(await endpoint('https://ingest.acme.dev'), 'https://ingest.acme.dev')
    assert.equal(await endpoint('https://ingest.acme.dev///'), 'https://ingest.acme.dev')
    assert.equal(await endpoint('http://localhost:8090/duckpanel/'), 'http://localhost:8090/duckpanel')
  }),
  shared('C-END-2', 'endpoint path prefix', async ({ init, server, track, flush, requests }) => {
    await init({ endpoint: server.url + '/prefix/' })
    await track('prefixed')
    await flush()
    assert.equal(requests()[0].method, 'POST')
    assert.equal(requests()[0].url, '/prefix/v1/batch?key=test')
  }),
  shared('C-END-3', 'invalid endpoint resolution', async ({ endpoint, warnings }) => {
    for (const value of ['ftp://x.example', 'x.example', 'https://x.example/?a=1', 'https://x.example/#f', 42]) {
      const before = warnings.length
      assert.equal(await endpoint(value), null)
      assert.ok(warnings.slice(before).includes(warning))
    }
  }),
  shared('C-END-3', 'corrected endpoint', async ({ init, warnings, track, wait, requests, flush }) => {
    await init({ endpoint: 'ftp://x' })
    assert.ok(warnings.includes(warning))
    await track('ignored')
    await wait(() => requests().length > 0, 2000, false)
    await init()
    await track('delivered')
    assert.deepEqual((await flush()).map(e => e.event), ['delivered'])
  }),
].map(scenario => ({ ...scenario, minContract: '1.2' as const }))
