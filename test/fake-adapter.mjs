import { createInterface } from 'node:readline'
import { existsSync, writeFileSync } from 'node:fs'

const file = process.env.DUCKPANEL_CONFORMANCE_STATE_DIR + '/saved'
const send = message => console.log(JSON.stringify(message))
send({ hello: {
  sdk: 'fake', version: '1.0.0', contract: process.argv[2] ?? '1.0',
  capabilities: ['gzip', ...process.argv.slice(3)], skips: { 'C-3': 'native only' },
} })
for await (const line of createInterface({ input: process.stdin })) {
  const { id, cmd, user_id } = JSON.parse(line)
  if (process.argv[2]) {
    send({ id, ok: true, value: cmd === 'context' ? 'handle' : line })
    continue
  }
  if (cmd === 'track') {
    send({ id, ok: false, error: 'bad event' })
    continue
  }
  if (cmd === 'identify') {
    writeFileSync(file, user_id)
    send({ warning: 'notice' })
  }
  const value = cmd === 'identify' ? user_id :
    cmd === 'init' ? process.env.DUCKPANEL_CONFORMANCE_ENDPOINT : existsSync(file)
  send({ id, ok: true, value })
  if (cmd === 'close') break
}
