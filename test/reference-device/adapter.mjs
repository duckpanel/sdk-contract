import { dropReserved, releaseFields, validGroup, groupFields, k11, refusedNames } from '../event-properties.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const sdk = { name: 'reference-device', version: '1.3.0' }
const reply = value => console.log(JSON.stringify(value))
const warn = warning => reply({ warning })
const refused = new Set(refusedNames)
const idFile = join(process.env.DUCKPANEL_CONFORMANCE_STATE_DIR, 'anonymous')
const crashFile = join(process.env.DUCKPANEL_CONFORMANCE_STATE_DIR, 'crash')
const hangErrors = !process.argv.includes('--hang-number')
const exitIgnoresCapture = process.argv.includes('--exit-ignores-capture')
const logs = !process.argv.includes('--no-logs')
const fatalUnhandled = process.argv.includes('--fatal-unhandled')
const infoDisagrees = process.argv.includes('--info-disagrees')
const hangFile = join(process.env.DUCKPANEL_CONFORMANCE_STATE_DIR, 'hang')
const exitFile = join(process.env.DUCKPANEL_CONFORMANCE_STATE_DIR, 'exit')
const runFile = join(process.env.DUCKPANEL_CONFORMANCE_STATE_DIR, 'run')
const previousRun = !process.argv.includes('--no-previous-run')
const recoverNow = process.argv.includes('--recover-now')
const recoverNewRun = process.argv.includes('--recover-new-run')
const recoverNewEnvironment = process.argv.includes('--recover-new-environment')
const recoverUnsaved = process.argv.includes('--recover-unsaved')
let hangThreshold, lastHang = -Infinity
const queue = []
const timers = new Map()
const trail = []
const loads = []
let vitals
let clock = 0
let registered = {}
let groups = {}

function saveGroups(next) {
  groups = next
  const run = JSON.parse(readFileSync(runFile, 'utf8'))
  writeFileSync(runFile, JSON.stringify({ ...run, groups }))
}

function groupProps() {
  return Object.keys(groups).length ? { $groups: groups } : {}
}

let lastEvent
let pageSource = {}

function webSource({ url, referrer }) {
  const page = new URL(url)
  const host = referrer && new URL(referrer).hostname
  const fields = {}
  if (host && host !== page.hostname) fields.$referrer_host = host
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
    const value = page.searchParams.get(key)
    if (value) fields['$' + key] = [...value].slice(0, 100).join('')
  }
  return fields
}
let session = crypto.randomUUID()
let options, url, distinct_id, optedOut, screen

let source = {}, noCapture = false, lastShot = -Infinity
const held = new Map()

function compressLog(lines) {
  const recent = []
  let remaining = 256 * 1024
  for (const line of lines.slice(-500).reverse()) {
    const bytes = Buffer.from(line)
    let end = Math.min(bytes.length, 2048)
    while ((bytes[end] & 0xc0) === 0x80) end--
    if (end > remaining) break
    recent.push(bytes.toString('utf8', 0, end))
    remaining -= end + 1
  }
  return gzipSync(recent.reverse().join('\n'))
}

function beforeAttachment(info) {
  if (options.before_attachment !== 'test') return true
  if (info.kind === 'screenshot') return false
  const { lines, ...fields } = info
  info.lines = [JSON.stringify({ ...fields, count: lines.length })]
  return true
}

function discard(id) {
  const item = held.get(id)
  if (!item) return
  clearTimeout(item.timer)
  item.controller.abort()
  held.delete(id)
}

function attachments({ $handled, $fatal }) {
  if ($handled && options.attach_on !== 'all') return
  const list = []
  const info = { screen_name: screen, error_type: 'Error', handled: $handled, fatal: infoDisagrees ? !$fatal : $fatal }
  function hold(kind, data, type) {
    let total = data.length
    for (const item of held.values()) total += item.data.length
    if (held.size >= 10 || total > 5 * 1024 * 1024) return
    const id = crypto.randomUUID()
    const timer = setTimeout(discard, 86400000, id).unref()
    held.set(id, { data, type, timer, controller: new AbortController() })
    list.push({ id, kind, bytes: data.length })
  }
  if (options.attach_screenshot && source.screenshot && !noCapture && clock - lastShot >= 2000 &&
      (options.mask === false || source.masking === 'ok')) {
    const blocked = options.no_screenshot_on?.some(pattern =>
      !screen || new RegExp('^' + pattern.split('*').map(RegExp.escape).join('.*') + '$', 's').test(screen))
    if (!blocked && beforeAttachment({ ...info, kind: 'screenshot' })) {
      const { format, bytes, reencoded_bytes } = source.screenshot
      const size = bytes > 300 * 1024 ? reencoded_bytes : bytes
      if (size > 0 && size <= 300 * 1024 && ['jpeg', 'png', 'webp'].includes(format)) {
        hold('screenshot', Buffer.alloc(size), 'image/' + format)
        lastShot = clock
      }
    }
  }
  if (options.attach_logs && source.log?.length) {
    const log = { ...info, kind: 'log', lines: source.log }
    if (beforeAttachment(log)) hold('log', compressLog(log.lines), 'text/plain')
  }
  return list.length ? list : undefined
}

function newIdentity() {
  distinct_id = crypto.randomUUID()
  writeFileSync(idFile, distinct_id)
}

function routeName(path) {
  return path.split(/[?#]/, 1)[0].split('/').map(segment =>
    /^\d+$/.test(segment) || /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(segment) ||
    /^(?=.*\d)[\da-f]{12,}$/i.test(segment) || /^(?=.*\d)[a-z\d_-]{16,}$/i.test(segment)
      ? '*' : segment).join('/')
}

const frameBounds = [4, 8, 12, 17, 25, 33, 50, 75, 100, 150, 250, 400, 700, 1000, 2000, Infinity]
const callBounds = [10, 25, 50, 100, 150, 250, 400, 600, 1000, 1500, 2500, 4000, 6000, 10000, 30000, Infinity]
const frames = new Map()
const calls = new Map()
let windowEnd, sampled, networkName

function configurePerformance() {
  const rate = options.performance_sample_rate === undefined ? 1 : options.performance_sample_rate
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) warn('invalid performance sample rate')
  const file = join(process.env.DUCKPANEL_CONFORMANCE_STATE_DIR, 'sample')
  if (!existsSync(file)) writeFileSync(file, String(Math.random()))
  sampled = Number(readFileSync(file, 'utf8')) < (Number.isFinite(rate) ? Math.max(0, Math.min(rate, 1)) : 1)
  networkName = options.network_name === 'test'
    ? (url, method, name) => url.includes('/drop/') ? null : url.includes('/rename/') ? 'renamed' : name
    : undefined
}

function endpointName(endpoint) {
  return endpoint.host + routeName(endpoint.pathname)
}

function bucket(duration, bounds) {
  if (!Number.isFinite(duration) || duration < 0) {
    warn('invalid duration')
    return -1
  }
  windowEnd ??= clock + 60000
  const ms = Math.round(duration)
  return bounds.findIndex(bound => ms <= bound)
}

function measureCall({ url: raw, method, duration_ms, status }) {
  if (typeof raw !== 'string' || !URL.canParse(raw) || typeof method !== 'string' || !method.trim())
    return warn('invalid call')
  const endpoint = new URL(raw)
  if (endpoint.origin === url.origin) return
  let $method = method.toUpperCase()
  let $endpoint = endpointName(endpoint)
  if (networkName) $endpoint = networkName(raw, $method, $endpoint)
  if ($endpoint === null) return
  const index = bucket(duration_ms, callBounds)
  if (index < 0) return
  let key = JSON.stringify([$endpoint, $method])
  if (!calls.has(key) && calls.size >= 50) {
    $endpoint = 'other'
    $method = 'OTHER'
    key = 'other'
  }
  if (!calls.has(key)) calls.set(key, { $endpoint, $method, $buckets: Array(16).fill(0), $failed: 0 })
  const stats = calls.get(key)
  stats.$buckets[index]++
  if (status == null || (status >= 500 && status < 600)) stats.$failed++
}

function clearWindow() {
  frames.clear()
  calls.clear()
  windowEnd = undefined
}

function finishWindow() {
  for (const [$scene, $buckets] of frames) record('$frame_stats', { $scene, $buckets })
  for (const stats of calls.values()) record('$network_stats', stats)
  clearWindow()
}

const pending = []
let signals = 0
const sentAt = new Map()

function newSession() {
  session = crypto.randomUUID()
  lastEvent = undefined
  signals = 0
  sentAt.clear()
}

function click({ x, y, target, no_frustration, then }) {
  if (then === 'change') for (const burst of pending) burst.dead.length = 0
  if (options.frustration === false || no_frustration || target.kind === 'text_field') return
  let burst = pending.at(-1)
  if (!burst || Math.hypot(x - burst.x, y - burst.y) > 30) {
    burst = { x, y, target, count: 0, dead: [] }
    pending.push(burst)
  }
  burst.count++
  burst.due = clock + 1000
  if (burst.count < 3 && target.kind === 'button' && then !== 'change')
    burst.dead.push({ x, y, target })
}

function finishClicks(end) {
  while (pending.length && pending[0].due <= end) {
    const burst = pending.shift()
    clock = burst.due
    if (burst.count >= 3) signal(burst)
    else for (const item of burst.dead) signal(item)
  }
  clock = end
}

function signal({ x, y, target, count = 1 }) {
  if (clock - lastEvent > 1800000) newSession()
  let name = target.kind
  if (target.id) name += '#' + routeName(target.id)
  if (target.test_id) name += '[data-testid=' + routeName(target.test_id) + ']'
  if (process.argv.includes('--frustration-text')) name += [target.text, target.label, target.value].join('')
  const $target = [...name].slice(0, 120).join('')
  if (!process.argv.includes('--no-frustration-cap') &&
      (signals >= 10 || clock - sentAt.get($target) < 5000)) return
  signals++
  sentAt.set($target, clock)
  record('$frustration', { $target, $kind: count >= 3 ? 'rage_click' : 'dead_click',
    $count: count >= 3 ? Math.min(50, count) : undefined, $screen_name: screen,
    $x: Math.round(x / 2), $y: Math.round(y) })
}

function ordinary(event, props) {
  record(event, k11 ? registered : { ...registered, ...groupProps(), $screen_name: screen }, props)
}

function record(event, props, caller) {
  const summary = event === '$frame_stats' || event === '$network_stats'
  const fields = { ...props, $platform: 'web', ...releaseFields(options ?? {}) }
  if (!summary) {
    if (clock - lastEvent > 1800000) {
      newSession()
    }
    fields.$session_id = session
    if (!k11 && (lastEvent === undefined || process.argv.includes('--mark-every-event')))
      Object.assign(fields, pageSource, { $session_start: true })
    lastEvent = clock
  }
  queue.push({ event, distinct_id, time: Date.now(), props: { ...fields, ...caller } })
}

let uploading = false
async function upload() {
  if (uploading) return
  uploading = true
  for (const [id, item] of held) {
    if (!item.token) continue
    const target = new URL(url)
    target.pathname = target.pathname.replace(/batch$/, 'attachments/' + id)
    const headers = { authorization: 'Bearer ' + item.token, 'content-type': item.type }
    for (let attempt = 0; attempt < 5 && held.has(id); attempt++) {
      try {
        const response = await fetch(target, {
          method: 'PUT', headers, body: item.data, redirect: 'manual', signal: item.controller.signal,
        })
        await response.body?.cancel()
        if (response.status !== 429 && response.status < 500) break
      } catch {
        if (!held.has(id)) break
      }
      if (attempt < 4) {
        const delay = 1000 * 2 ** attempt * (0.8 + Math.random() * 0.4)
        await sleep(delay, undefined, { signal: item.controller.signal }).catch(() => {})
      }
    }
    discard(id)
  }
  uploading = false
}

async function flush() {
  while (!optedOut && queue.length) {
    const events = queue.splice(0, 500)
    const body = JSON.stringify({ batch_id: crypto.randomUUID(), sdk, events })
    let wanted
    try {
      const response = await fetch(url, { method: 'POST', body, redirect: 'manual' })
      const answer = await response.json().catch(() => null)
      if (response.ok && Array.isArray(answer?.attachments)) wanted = answer.attachments
    } finally {
      for (const event of events) {
        if (event.event !== '$error') continue
        for (const { id } of event.props.$attachments ?? []) {
          const token = wanted?.find(entry => entry?.id === id)?.token
          const item = held.get(id)
          if (item && typeof token === 'string' && token) item.token = token
          else discard(id)
        }
      }
      void upload()
    }
  }
}

function finishPage() {
  if (vitals) record('$web_vitals', vitals)
  vitals = undefined
}

function report(type, mechanism, fatal, frames = []) {
  record('$error', {
    ...registered, ...groupProps(), $error_type: type, $error_message: type, $mechanism: mechanism,
    $handled: false, $fatal: fatal, $frames: frames, $trail: trail.slice(), $screen_name: screen,
    $environment: options.environment ?? 'production', $release: options.release, $app_version: options.app_version,
  })
}

function saveReport(file) {
  const event = queue.pop()
  delete event.props.$session_start
  for (const key of Object.keys(pageSource)) delete event.props[key]
  writeFileSync(file, JSON.stringify(event))
}

// A report about an earlier run, as a faulty SDK would send it when a test flag asks.
function recovered(event) {
  const { props } = event
  delete props.$session_start
  for (const key of Object.keys(pageSource)) delete props[key]
  if (recoverNow) event.time = Date.now()
  if (recoverNewRun) Object.assign(props, { $release: options.release, $app_version: options.app_version })
  if (recoverNewEnvironment) props.$environment = options.environment ?? 'production'
  if (recoverUnsaved) {
    for (const key of ['$release', '$app_version', '$environment', '$session_id', '$screen_name', '$groups']) delete props[key]
    props.$trail = []
  }
  queue.push(event)
}

function readExit(run) {
  if (existsSync(exitFile)) {
    if ((options.capture_errors !== false || exitIgnoresCapture) && !optedOut) {
      const { reason, time } = JSON.parse(readFileSync(exitFile, 'utf8'))
      if (reason === 'anr') report('ANR', 'anr', true)
      else if (reason === 'exit') report(reason, 'exit', true)
      else {
        report('OutOfMemory', 'oom', true)
        if (reason === 'oom_probable') queue.at(-1).props.$probable = true
      }
      // The exit record knows the run only from the run file: no trail or screen was saved.
      const event = queue.pop()
      event.time = time
      Object.assign(event.props, { $release: run.release, $update_id: run.update_id, $app_version: run.app_version,
        $environment: run.environment, $session_id: run.session, $trail: [], $screen_name: undefined })
      recovered(event)
    }
    unlinkSync(exitFile)
  } else if (hangErrors && existsSync(hangFile) && options.capture_errors !== false && !optedOut && options.performance?.hangs !== false) {
    recovered(JSON.parse(readFileSync(hangFile, 'utf8')))
  }
  if (existsSync(hangFile)) unlinkSync(hangFile)
}

function command(call) {
  const { cmd, name, props } = call
  if (k11 && ['page', 'click', 'group'].includes(cmd)) throw Error('unsupported command')
  switch (cmd) {
    case 'page':
      pageSource = webSource(call)
      return
    case 'init':
      options = call.options
      configurePerformance()
      hangThreshold = Math.max(250, options.hang_threshold_ms ?? 500)
      if (options.hang_threshold_ms < 250) warn('hang threshold clamped')
      url = new URL(options.endpoint + '/v1/batch')
      url.searchParams.set('key', call.key)
      optedOut = options.opt_out_by_default ?? false
      if (existsSync(idFile)) distinct_id = readFileSync(idFile, 'utf8')
      else newIdentity()
      if (existsSync(crashFile) && existsSync(exitFile)) unlinkSync(exitFile)
      const run = existsSync(runFile) ? JSON.parse(readFileSync(runFile, 'utf8')) : {}
      groups = run.groups ?? {}
      readExit(run)
      if (process.argv.includes('--groups-forget-on-restart')) groups = {}
      lastEvent = undefined
      writeFileSync(runFile, JSON.stringify({ update_id: options.update_id, release: options.release, app_version: options.app_version,
        environment: options.environment ?? 'production', session, groups }))
      if (existsSync(crashFile)) {
        recovered(JSON.parse(readFileSync(crashFile, 'utf8')))
        unlinkSync(crashFile)
        return flush()
      }
      return
    case 'clock':
      finishClicks(clock + call.advance_ms)
      if (windowEnd !== undefined && clock >= windowEnd) finishWindow()
      return
    case 'route_name': return routeName(call.route)
    case 'endpoint_name': return endpointName(new URL(call.url))
    case 'has_opted_out': return optedOut
    case 'opt_in':
      optedOut = false
      return
    case 'opt_out':
    case 'reset':
      if (cmd === 'opt_out') optedOut = true
      else {
        saveGroups({})
        newIdentity()
        newSession()
      }
      queue.length = trail.length = 0
      registered = {}
      for (const id of held.keys()) discard(id)
      pending.length = 0
      timers.clear()
      clearWindow()
      loads.length = 0
      vitals = undefined
      screen = undefined
      return
    case 'background':
    case 'close':
      finishWindow()
      finishPage()
      return flush()
    case 'flush': return flush()
  }
  if (optedOut && !(cmd === 'group' && process.argv.includes('--groups-while-out'))) return
  if (props) dropReserved(props, warn)
  switch (cmd) {
    case 'click': return click(call)
    case 'group': {
      if (!validGroup(call)) return warn('invalid group')
      const next = { ...groups, [call.type]: call.group_id }
      if (call.group_id === null) delete next[call.type]
      if (Object.keys(next).length > 5) return warn('too many groups')
      saveGroups(next)
      if (!optedOut && props && call.group_id !== null) ordinary('$group_set', groupFields(call))
      return
    }
    case 'register':
      Object.assign(registered, props)
      return
    case 'identify': {
      if (!call.user_id) return warn('empty user id')
      if (call.user_id === distinct_id) return
      const $anon_distinct_id = distinct_id
      distinct_id = call.user_id
      writeFileSync(idFile, distinct_id)
      return ordinary('$identify', { $anon_distinct_id })
    }
    case 'set':
    case 'set_once':
    case 'add':
      return ordinary('$' + cmd, { ['$' + cmd]: props })
    case 'track':
      if (!call.event) return warn('empty event name')
      if (refused.has(call.event)) return warn('reserved event')
      ordinary(call.event, props)
      trail.push({ time: Date.now(), kind: 'event', message: call.event, data: {} })
      return
    case 'last_exit':
      return writeFileSync(exitFile, JSON.stringify({ reason: call.reason, time: Date.now() }))
    case 'perf_hang': {
      if (optedOut || options.performance?.hangs === false) return
      const { duration_ms, recovers = true } = call
      if (!Number.isFinite(duration_ms) || duration_ms < 0) return warn('invalid duration')
      if (duration_ms < hangThreshold) return
      if (recovers && clock - lastHang >= 10000) {
        lastHang = clock
        record('$hang', { $duration_ms: Math.round(duration_ms), $screen_name: screen })
      }
      if (hangErrors && options.capture_errors !== false && duration_ms >= (options.hang_error_ms ?? 2000)) {
        report('Hang', 'hang', !recovers, [{ kind: 'text', function: 'main', file: 'app.js', in_app: true }])
        if (!recovers) saveReport(hangFile)
      }
      return
    }
    case 'perf_frames':
      if (!sampled || options.performance?.frames === false) return
      for (const duration of call.durations_ms) {
        const index = bucket(duration, frameBounds)
        if (index < 0) continue
        let scene = screen ?? 'unknown'
        if (!frames.has(scene) && frames.size >= 10) scene = 'other'
        if (!frames.has(scene)) frames.set(scene, Array(16).fill(0))
        frames.get(scene)[index]++
      }
      return
    case 'perf_calls':
      if (!sampled || options.performance?.network === false) return
      for (const measurement of call.calls) measureCall(measurement)
      return
    case 'perf_start':
    case 'perf_screen': {
      if (cmd === 'perf_start' ? options.performance?.app_start === false
        : !sampled || options.performance?.screen_load === false) return
      const { duration_ms, kind } = call
      if (!Number.isFinite(duration_ms) || duration_ms < 0 || duration_ms > 60000)
        return warn('invalid duration')
      const $duration_ms = Math.round(duration_ms)
      if (cmd === 'perf_start') {
        if (!['cold', 'warm'].includes(kind)) return warn('invalid start kind')
        return record('$app_start', { $duration_ms, $start_kind: kind })
      }
      while (loads[0] <= clock - 60000) loads.shift()
      if (!screen || loads.length >= 60) return
      loads.push(clock)
      return record('$screen_load', { $duration_ms, $screen_name: screen })
    }
    case 'perf_vitals':
      if (options.performance?.web_vitals === false) return
      for (const key of ['lcp_ms', 'inp_ms', 'fcp_ms', 'ttfb_ms', 'cls']) {
        const value = call[key]
        if (value === undefined) continue
        if (!Number.isFinite(value) || value < 0) {
          warn('invalid vital')
          continue
        }
        vitals ??= { $page: screen }
        if (key === 'cls') vitals.$cls_milli = Math.round(value * 1000)
        else vitals['$' + key] = Math.round(value)
      }
      return
    case 'route':
    case 'screen': {
      if (cmd === 'route') finishPage()
      const value = cmd === 'route' ? routeName(call.path) : name
      if (!value) return warn('empty screen')
      if ([...value].length > 200) warn('screen truncated')
      screen = [...value].slice(0, 200).join('')
      trail.push({ time: Date.now(), kind: 'screen', message: screen, data: {} })
      return
    }
    case 'crash':
      record('$error', {
        ...groupProps(), $error_type: 'SIGABRT', $error_message: 'Aborted', $handled: false, $fatal: true,
        $mechanism: 'signal', $screen_name: screen, $trail: trail.slice(),
        $environment: options.environment ?? 'production', $release: options.release, $app_version: options.app_version,
        $frames: ['0x100010', '0x100020'].map(addr => ({ kind: 'native', addr, module: 0 })),
        $modules: [{ name: 'libreference.so', base: '0x100000', debug_id: 'a'.repeat(40), arch: 'arm64' }],
      })
      saveReport(crashFile)
      return
    case 'attachment_source':
      source = call
      return
    case 'mark_no_capture':
      noCapture = call.on
      return
    case 'capture_error': {
      if (optedOut || options.capture_errors === false) return
      const props = {
        ...registered, ...groupProps(), $error_type: 'Error', $error_message: call.message, $handled: !call.unhandled,
        $fatal: fatalUnhandled && !!call.unhandled, $mechanism: 'exception', $context: call.context, $screen_name: screen,
        $trail: trail.slice(), $frames: [], $environment: options.environment ?? 'production', $release: options.release,
        $app_version: options.app_version,
      }
      props.$attachments = attachments(props)
      return record('$error', props)
    }
    case 'time':
      if (!name || typeof name !== 'string' || [...name].length > 255) return warn('invalid timer name')
      if (timers.has(name)) warn('timer restarted')
      else if (timers.size >= 100) return warn('too many timers')
      timers.set(name, clock)
      return
    case 'time_end': {
      if (!timers.has(name)) return warn('unknown timer')
      const duration = clock - timers.get(name)
      timers.delete(name)
      if (duration > 86400000) return warn('timer expired')
      const extra = process.argv.includes('--groups-on-timing') ? groupProps() : {}
      return record('$timing', { ...props, ...extra, $name: name, $duration_ms: duration })
    }
    default: throw Error('unsupported command')
  }
}

reply({ hello: {
  sdk: sdk.name, version: sdk.version, contract: '1.3', skips: {},
  capabilities: [
    ...(process.argv.includes('--k11') ? [] : ['rage_click', 'dead_click', 'web_source', 'groups', 'session_start', 'release_on_events', 'screen_on_events']),
    'lifecycle', 'app_start', 'screen_load', 'web_vitals', 'hangs', ...(hangErrors ? ['hang_errors'] : []),
    'frames', 'network', 'native_frames', 'exit_reasons', 'screenshot', 'masking', ...(logs ? ['logs'] : []),
    ...(previousRun ? ['previous_run'] : [])],
} })
for await (const line of createInterface({ input: process.stdin })) {
  const call = JSON.parse(line)
  try {
    reply({ id: call.id, ok: true, value: (await command(call)) ?? null })
    if (call.cmd === 'crash') process.kill(process.pid, 'SIGABRT')
    if (call.cmd === 'close') break
  } catch (error) {
    reply({ id: call.id, ok: false, error: error.message })
  }
}
