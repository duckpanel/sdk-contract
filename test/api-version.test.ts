import { expect, test } from 'vitest'
import { scenarios } from '../src/scenarios/index.js'

test.each(['1.0', '1.1', '1.2', '1.3'])('C-API-1 accepts a device adapter declaring contract %s', async contract => {
  const scenario = scenarios.find(s => s.rules.includes('C-API-1') && (s.profiles ?? ['device']).includes('device'))!
  const batch = { batch_id: 'x', sdk: {}, events: [{ event: 'ready', distinct_id: 'a', time: 1, props: {} }] }
  const adapter = { hello: { contract }, warnings: [], send: async (cmd: string) => cmd === 'has_opted_out' ? false : null }
  const server = { requests: () => [{ body: batch }] }
  await expect(scenario.run({ adapter, server } as never)).resolves.toBeUndefined()
})
