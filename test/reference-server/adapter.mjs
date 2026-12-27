import { dropReserved, releaseFields, validDepth, validGroups, validGroup, groupFields, k11, refusedNames } from '../event-properties.mjs'
import { createInterface } from 'node:readline'
import { gzipSync } from 'node:zlib'

const perRequest = process.env.REFERENCE_MODE === 'per_request'
const sdk = { name: 'reference-server', version: '1.3.0' }
const automatic = { $platform: 'server', $runtime: 'node', $runtime_version: process.versions.node }
const reply = value => console.log(JSON.stringify(value))
const warn = warning => reply({ warning })
const bytes = value => Buffer.byteLength(JSON.stringify(value))

function days({ months = 0, weeks = 0, days = 0 }, time) {
  const date = new Date(time)
  const day = date.getUTCDate()
  const target = date.getUTCMonth() + months
  date.setUTCMonth(target + 1, 0)
  date.setUTCDate(Math.min(day, date.getUTCDate()))
  return (date.getTime() - time) / 86400000 + weeks * 7 + days
}

function lifetime(ttl) {
  if (ttl === undefined) return
  if (ttl && typeof ttl === 'object' && !Array.isArray(ttl) &&
      Object.entries(ttl).every(([k, n]) =>
        ['months', 'weeks', 'days'].includes(k) && Number.isInteger(n) && n >= 0)) {
    const total = days(ttl, Date.now())
    if (total >= 1 && total <= 3650) return ttl
  }
  warn('duckpanel: ttl must be { months, weeks, days } in whole numbers, adding up to 1 to 3650 days; ignored')
}

let options, url, interval, retry, controller, closing, drained
let betweenRequests = false
let dropped = 0
const queue = []
const batches = []
const refused = new Set(refusedNames)
let clock = 0
const timers = new Map()
const contexts = new Map()
const limits = new Map()

export const DEFAULT_ENDPOINT = 'https://ingest.duckpanel.io'

function resolveEndpoint(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return DEFAULT_ENDPOINT
  if (typeof value === 'string' && /^https?:\/\//i.test(value) && !/[?#]/.test(value) && URL.canParse(value))
    return value.replace(/\/+$/, '')
  warn('duckpanel: invalid endpoint; expected an http(s) base URL without query or fragment')
  return null
}

function init(key, settings = {}) {
  if (options) return warn('already initialized')
  const endpoint = resolveEndpoint(settings.endpoint)
  if (!endpoint) return
  options = { ...settings, ttl: lifetime(settings.ttl) }
  Object.assign(automatic, releaseFields(options))
  function clamp(name, fallback, min, max) {
    const value = settings[name] ?? fallback
    options[name] = Math.max(min, Math.min(max, value))
    if (options[name] !== value) warn(`${name} out of range, using ${options[name]}`)
  }
  clamp('flush_at', 50, 1, 500)
  clamp('flush_interval_ms', 10000, 1000, 600000)
  clamp('max_queued_events', 10000, 100, 100000)
  clamp('shutdown_timeout_ms', 5000, 0, 60000)
  url = new URL(endpoint + '/v1/batch')
  url.searchParams.set('key', key)
  interval = setInterval(() => {
    if (!betweenRequests) flush()
  }, options.flush_interval_ms)
}

function pending() {
  return batches.reduce((sum, batch) => sum + batch.count, queue.length)
}

function enqueue(item) {
  if (pending() >= options.max_queued_events) {
    if (batches.length) dropped += batches.shift().count
    else {
      queue.shift()
      dropped++
    }
  }
  queue.push(item)
  if (queue.length >= options.flush_at) flush()
}

function flush() {
  while (queue.length) {
    const events = queue.splice(0, 500)
    const body = gzipSync(JSON.stringify({ batch_id: crypto.randomUUID(), sdk: { ...sdk, dropped }, events }))
    batches.push({ body, count: events.length, attempts: 0, due: 0 })
    dropped = 0
  }
  deliver()
}

async function deliver() {
  if (controller) return
  clearTimeout(retry)
  const batch = batches[0]
  if (!batch) return drained?.()
  const delay = batch.due - Date.now()
  if (delay > 0) {
    // A suspended worker resumes pending retries at the next request end.
    if (!betweenRequests || closing) retry = setTimeout(deliver, delay)
    return
  }
  controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30000)
  let status
  try {
    const response = await fetch(url, {
      method: 'POST', body: batch.body, signal: controller.signal, redirect: 'manual',
      headers: { 'Content-Encoding': 'gzip', 'Content-Type': 'application/json' },
    })
    await response.arrayBuffer()
    status = response.status
  } catch {
    // Network errors and timeouts follow the same retry schedule.
  } finally {
    clearTimeout(timeout)
    controller = undefined
  }
  // A full queue may have evicted this batch while the request was in flight.
  if (batch === batches[0]) {
    if (!status || status === 429 || status >= 500) {
      const base = Math.min(300000, 1000 * 2 ** batch.attempts++)
      batch.due = Date.now() + base * (0.8 + Math.random() * 0.4)
    } else batches.shift()
  }
  deliver()
}

function shutdown() {
  if (!options || closing) return closing
  clearInterval(interval)
  closing = new Promise(resolve => {
    const deadline = setTimeout(() => {
      clearTimeout(retry)
      controller?.abort()
      warn(`${pending()} undelivered events`)
      batches.length = 0
      resolve()
    }, options.shutdown_timeout_ms)
    drained = () => {
      clearTimeout(deadline)
      resolve()
    }
    flush()
  })
  return closing
}

function report(message, context, props) {
  let text = ''
  let size = 0
  for (const char of message) {
    size += Buffer.byteLength(char)
    if (size > 8192) break
    text += char
  }
  let error = {
    $error_type: 'Error', $error_message: text, $handled: true, $fatal: false, $mechanism: 'exception',
    $trail: [], $frames: [], $environment: options.environment ?? 'production',
    $release: options.release, $context: typeof context === 'object' ? context : undefined,
  }
  if (typeof options.before_send === 'function') error = options.before_send(error)
  if (!error) return
  const key = JSON.stringify([error.$error_type, error.$error_message, error.$frames.find(f => f.in_app)])
  const now = Date.now()
  const limit = limits.get(key) ?? { times: [], repeats: 0 }
  limits.delete(key)
  if (limits.size >= 1000) limits.delete(limits.keys().next().value)
  limits.set(key, limit)
  limit.times = limit.times.filter(t => now - t < 60000)
  if (limit.times.length >= 5) {
    limit.repeats++
    return
  }
  limit.times.push(now)
  if (limit.repeats) error.$repeats = limit.repeats
  limit.repeats = 0
  const full = { ...props, ...error }
  if (bytes(full) <= 65536) return full
  const minimal = { ...automatic, ...error }
  if (bytes(minimal) > 65536) delete minimal.$context
  return minimal
}

function record(call) {
  const scope = contexts.get(call.context)
  const distinct_id = 'distinct_id' in call ? call.distinct_id : scope?.distinct_id
  if (!distinct_id || typeof distinct_id !== 'string') return warn('invalid distinct_id')
  const time = call.options?.time ?? Date.now()
  let props = { ...options.default_props, ...automatic, ...scope?.props }
  let event
  if (call.cmd === 'time_end') {
    event = '$timing'
    props = { ...call.props, ...automatic, $name: call.name, $duration_ms: clock - call.start }
    dropReserved(props, warn)
    if (props.$duration_ms > 86400000) return warn('timer expired')
  } else if (call.cmd === 'capture_error') {
    event = '$error'
    props = report(call.message, call.context, props)
    if (!props) return
  } else if (call.cmd === 'group') {
    if (k11) throw Error('unsupported')
    if (!validGroup(call)) return warn('invalid group')
    if (!call.props || call.group_id === null) return
    event = '$group_set'
    Object.assign(props, groupFields(call))
  } else if (call.cmd === 'track') {
    event = call.event
    props = { ...props, ...call.props }
    dropReserved(props, warn)
    const groups = k11 ? undefined : call.options?.groups
    if (groups !== undefined) {
      if (validGroups(groups)) props.$groups = groups
      else {
        warn('invalid groups')
        if (process.argv.includes('--groups-keep-invalid')) props.$groups = groups
      }
    }
    if (typeof event !== 'string' || !event || [...event].length > 255 || refused.has(event) ||
        Object.keys(props).length > 255 || Object.values(props).some(v => bytes(v) > 8192 || !validDepth(v)))
      return warn('invalid event')
  } else {
    event = '$' + call.cmd
    props[event] = call.props
  }
  const item = { event, distinct_id, time, props }
  const override = event.startsWith('$') ? undefined : lifetime(call.options?.ttl)
  for (const ttl of [options.ttl, override]) {
    if (ttl) item.ttl_days = Math.min(item.ttl_days ?? 3650, days(ttl, time))
  }
  enqueue(item)
}

function command(call) {
  if (call.cmd === 'page') throw Error('unsupported')
  if (call.cmd === 'close') return shutdown()
  if (closing) return warn('client shut down')
  if (call.cmd === 'endpoint') {
    const value = resolveEndpoint(call.endpoint)
    return process.argv.includes('--fallback') ? value ?? DEFAULT_ENDPOINT : value
  }
  if (call.cmd === 'ttl_days') return days(call.ttl, call.time_ms)
  if (call.cmd === 'init') return init(call.key, call.options)
  if (!options) return warn('before init')
  betweenRequests = call.cmd === 'request_end'
  switch (call.cmd) {
    case 'clock':
      clock += call.advance_ms
      return
    case 'time': {
      const { name, distinct_id } = call
      if (!distinct_id || typeof distinct_id !== 'string') return warn('invalid distinct_id')
      if (!name || typeof name !== 'string' || [...name].length > 255) return warn('invalid timer name')
      const handle = crypto.randomUUID()
      timers.set(handle, { name, distinct_id, start: clock })
      return handle
    }
    case 'time_end': {
      const timer = timers.get(call.timer)
      if (!timer) return warn('unknown timer')
      timers.delete(call.timer)
      return record({ ...call, ...timer })
    }
    case 'shutdown': return shutdown()
    case 'context': {
      const handle = crypto.randomUUID()
      contexts.set(handle, call)
      return handle
    }
    case 'flush': return flush()
    case 'request_end':
      if (!perRequest) throw Error('unsupported request_end')
      clearTimeout(retry)
      contexts.clear()
      return
    case 'group':
    case 'track':
    case 'capture_error':
    case 'set':
    case 'set_once':
    case 'add': return record(call)
    default: throw Error('unsupported command')
  }
}

if (!perRequest) {
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, async () => {
      await shutdown()
      process.kill(process.pid, signal)
    })
  }
}
reply({ hello: {
  sdk: sdk.name, version: sdk.version, contract: '1.3', skips: {},
  capabilities: [
    ...(process.argv.includes('--k11') ? [] : ['groups', 'release_on_events']),
    'server', 'context', 'gzip', 'exceptions', perRequest ? 'per_request' : 'signals'],
} })
const lines = createInterface({ input: process.stdin })
for await (const line of lines) {
  const call = JSON.parse(line)
  try {
    reply({ id: call.id, ok: true, value: (await command(call)) ?? null })
    if (call.cmd === 'request_end' && !closing && options) flush()
    if (call.cmd === 'close') break
  } catch (error) {
    reply({ id: call.id, ok: false, error: error.message })
  }
}
await shutdown()
