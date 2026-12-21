import { once } from 'node:events'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { validateBatch } from './wire.js'

type Mode = 'ok' | { status: number } | { slow: number } | 'stall' | 'offline'
export type Recorded = {
  method: string | undefined
  raw: Buffer
  url: string
  headers: IncomingHttpHeaders
  body: unknown
  problems: string[]
  at: number
}

export async function startServer() {
  const records: Recorded[] = []
  let mode: Mode = 'ok'
  let remaining = 0
  const server = createServer(async (req, res) => {
    const action = remaining > 0 ? mode : 'ok'
    remaining--
    const at = Date.now()
    const url = req.url ?? '/'
    const headers = req.headers
    let body: unknown
    let raw: Buffer = Buffer.alloc(0)
    try {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk)
      raw = Buffer.concat(chunks)
      const plain = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw
      body = JSON.parse(plain.toString())
    } catch {
      if (req.aborted) return
    }
    const problems = validateBatch(body, url)
    if (body === undefined) problems.unshift('invalid gzip or JSON')
    records.push({ method: req.method, raw, url, headers, body, problems, at })
    if (action === 'offline') return res.destroy()
    if (action === 'stall') return
    if (typeof action === 'object' && 'slow' in action) {
      const timer = setTimeout(() => res.writeHead(200).end('{}'), action.slow)
      res.once('close', () => clearTimeout(timer))
      return
    }
    res.writeHead(action === 'ok' ? 200 : action.status).end('{}')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('expected TCP address')
  return {
    url: 'http://127.0.0.1:' + address.port,
    requests: () => records.slice(),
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
