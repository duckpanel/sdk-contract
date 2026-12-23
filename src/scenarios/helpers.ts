import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import type { Scenario } from '../runner.js'

type Props = Record<string, unknown>
type Event = { event: string, distinct_id: string, time: number, props: Props, ttl_days?: number }
type Batch = { batch_id: string, sdk: { dropped?: number }, events: Event[] }

function client({ adapter, server }: Parameters<Scenario['run']>[0]) {
  const { warnings } = adapter
  const isServer = adapter.profile === 'server'
  function send(cmd: string, args: Props = {}) {
    if (isServer && ['track', 'set', 'set_once', 'add', 'capture_error'].includes(cmd))
      return adapter.send(cmd, { distinct_id: 'user-1', ...args })
    return adapter.send(cmd, args)
  }
  const requests = server.requests
  const batches = () => requests().map(r => r.body as Batch)
  const events = () => batches().flatMap(batch => batch.events)
  async function wait(condition: () => boolean, ms = 2000, expected = true) {
    const end = Date.now() + ms
    while (!condition() && Date.now() < end) await delay(15)
    assert.equal(condition(), expected, expected ? 'deadline exceeded' : 'unexpected delivery')
  }
  async function flush(count = 1) {
    await send('flush')
    await wait(() => events().length >= count)
    return events()
  }
  return {
    adapter, server, send, warnings, requests, batches, events, wait, flush,
    uploads: server.uploads,
    clock: (ms: number) => send('clock', { advance_ms: ms }),
    screen: (name: string) => send('screen', { name }),
    crash: adapter.crash,
    endpoint: (endpoint?: unknown) => send('endpoint', { endpoint }),
    init: (options: Props = {}, key = 'test') => send('init', {
      key, options: Number(adapter.hello.contract) >= 1.2 ? { endpoint: server.url, ...options } : options,
    }),
    track: (event: string, props: Props = {}, options: Props = {}, args: Props = {}) =>
      send('track', { event, props, options, ...args }),
    capture: (message = 'failure', args: Props = {}) =>
      send('capture_error', { message, context: { code: 7 }, ...args }),
    shutdown: () => send('shutdown'),
    async context(args: Props = {}) {
      const handle = await send('context', args)
      assert.ok(typeof handle === 'string')
      return handle
    },
    request_end() {
      assert.ok(adapter.hello.capabilities.includes('per_request'))
      return send('request_end')
    },
  }
}

export function check(rule: string, id: string, test: (c: ReturnType<typeof client>) => Promise<void>,
  ...needs: string[]): Scenario {
  return { id, rules: [rule], needs, run: ctx => test(client(ctx)) }
}

export function shared(...args: Parameters<typeof check>): Scenario {
  return { ...check(...args), profiles: ['device', 'server'] }
}
