import { expect, test } from 'vitest'
import { scenarios } from '../src/scenarios/index.js'

// C-SRV-7 keeps the runtime's default exit on SIGTERM. Most runtimes die by the signal
// (signal SIGTERM or status 143); the BEAM stops its applications and exits 0.
const scenario = scenarios.find(s => s.id === 'termination')!
const batch = { batch_id: 'x', sdk: {}, events: [{ event: 'pending', distinct_id: 'u', time: 1, props: {} }] }

function context(exit: { code: number | null, signal: string | null }) {
  const adapter = {
    hello: { capabilities: ['server', 'signals'] }, warnings: [], profile: 'server',
    send: async () => null, terminate: async () => exit,
  }
  return { adapter, server: { requests: () => [{ body: batch }] } } as never
}

test.each([
  { code: null, signal: 'SIGTERM' }, { code: 143, signal: null }, { code: 0, signal: null },
])('termination accepts a default exit %o', async exit => {
  await expect(scenario.run(context(exit))).resolves.toBeUndefined()
})

test.each([{ code: 1, signal: null }, { code: null, signal: 'SIGKILL' }])('termination refuses %o', async exit => {
  await expect(scenario.run(context(exit))).rejects.toThrow()
})
