import { once } from 'node:events'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { validateBatch } from './wire.js'

type Mode = 'ok' | { status: number } | { slow: number } | 'stall' | 'offline'
type Policy = 'none' | 'all' | ((ids: string[]) => string[])
export type Upload = {
  method: string | undefined
  raw: Buffer
  url: string
  headers: IncomingHttpHeaders
  at: number
}
export type Recorded = Upload & {
  body: unknown
  problems: string[]
}

export async function startServer() {
  const records: Recorded[] = []
  const uploads: Upload[] = []
  let policy: Policy = 'none'
  let mode: Mode = 'ok'
  let remaining = 0
  let uploadMode: Mode = 'ok'
  let uploadsRemaining = 0
  const server = createServer(async (req, res) => {
    const at = Date.now()
    const url = req.url ?? '/'
    const upload = req.method === 'PUT' && /\/v1\/attachments\/[^/]+$/.test(url.split('?')[0])
    const action = upload
      ? (uploadsRemaining-- > 0 ? uploadMode : 'ok')
      : (remaining-- > 0 ? mode : 'ok')
    const chunks: Buffer[] = []
    try {
      for await (const chunk of req) chunks.push(chunk)
    } catch {
      if (req.aborted) return
    }
    const raw = Buffer.concat(chunks)
    const record = { method: req.method, raw, url, headers: req.headers, at }
    let answer = '{}'
    if (upload) uploads.push(record)
    else {
      let body: unknown
      try {
        const plain = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw
        body = JSON.parse(plain.toString())
      } catch {
        // Record malformed batches for the scenario to inspect.
      }
      const problems = validateBatch(body, url)
      if (body === undefined) problems.unshift('invalid gzip or JSON')
      records.push({ ...record, body, problems })
      if (policy !== 'none') {
        const ids: string[] = []
        const events = (body as { events?: unknown })?.events
        if (Array.isArray(events)) {
          for (const event of events) {
            if (event?.event !== '$error' || !Array.isArray(event.props?.$attachments)) continue
            for (const item of event.props.$attachments)
              if (typeof item?.id === 'string') ids.push(item.id)
          }
        }
        const selected = policy === 'all' ? ids : policy(ids)
        answer = JSON.stringify({ ok: true, attachments: selected.map(id => ({ id, token: 't-' + id })) })
      }
    }
    if (action === 'offline') return res.destroy()
    if (action === 'stall') return
    if (typeof action === 'object' && 'slow' in action) {
      const timer = setTimeout(() => res.writeHead(200).end(answer), action.slow)
      res.once('close', () => clearTimeout(timer))
      return
    }
    res.writeHead(action === 'ok' ? 200 : action.status).end(answer)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('expected TCP address')
  return {
    url: 'http://127.0.0.1:' + address.port,
    requests: () => records.slice(),
    uploads: () => uploads.slice(),
    attachments(next: Policy) {
      policy = next
    },
    uploadMode(next: Mode, count = Infinity) {
      uploadMode = next
      uploadsRemaining = count
    },
    mode(next: Mode, count = Infinity) {
      mode = next
      remaining = count
    },
    close() {
      return new Promise<void>(resolve => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    },
  }
}
