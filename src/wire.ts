type Fields = Record<string, unknown>
function object(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function bytes(value: unknown) {
  return Buffer.byteLength(JSON.stringify(value))
}

function tooDeep(value: unknown, remaining = 3): boolean {
  return value !== null && typeof value === 'object' &&
    (!remaining || Object.values(value).some(child => tooDeep(child, remaining - 1)))
}

function account(type: unknown, id: unknown) {
  return typeof type === 'string' && /^[a-z0-9_]{1,40}$/.test(type) &&
    typeof id === 'string' && id.length > 0 && [...id].length <= 255
}

function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function property(name: string, value: unknown, report: Fields | undefined): string | undefined {
  if (webSource.includes(name) && typeof value !== 'string') return 'expected text'
  if (name === '$screen_name')
    return typeof value === 'string' && [...value].length <= 200 ? undefined : 'invalid screen name'
  if (report) {
    switch (name) {
      case '$context':
        return object(value) ? undefined : 'expected an object'
      case '$error_message':
        return typeof value === 'string' && Buffer.byteLength(value) <= 8192 ? undefined : 'expected text within 8192 bytes'
      case '$frames':
        if (!Array.isArray(value) || value.length > 100) return 'expected up to 100 frames'
        if (value.some(frame => !object(frame) || Object.values(frame).some(field =>
          typeof field === 'string' && Buffer.byteLength(field) > 1024))) return 'invalid frame or field over 1024 bytes'
        for (const frame of value) {
          if (frame.kind === undefined || frame.kind === 'text') continue
          if (frame.kind !== 'native' && frame.kind !== 'dotnet') return 'unknown frame kind'
          if (!natural(frame.module) || !Array.isArray(report.$modules) || frame.module >= report.$modules.length)
            return 'invalid module index'
          if (frame.kind === 'native') {
            if (typeof frame.addr !== 'string' || !/^0x[0-9a-f]{1,16}$/.test(frame.addr)) return 'invalid address'
          } else if (!natural(frame.token) || !natural(frame.il)) return 'invalid dotnet frame'
        }
        return
      case '$modules':
        if (!Array.isArray(value) || value.length > 50 || bytes(value) > 16384 ||
          value.some(m => !object(m) || typeof m.name !== 'string' || bytes(m) > 512)) return 'invalid modules'
        return
      case '$attachments':
        if (!Array.isArray(value) || value.length > 4 || bytes(value) > 1024 ||
          value.some(a => !object(a) || typeof a.id !== 'string' || !natural(a.bytes) ||
            (a.kind !== 'screenshot' && a.kind !== 'log'))) return 'invalid attachments'
        return
      case '$mechanism':
        if (!['exception', 'signal', 'hang', 'anr', 'oom', 'exit'].some(m => m === value)) return 'invalid mechanism'
        return
      case '$probable':
        return typeof value === 'boolean' ? undefined : 'expected boolean'
      case '$trail':
        if (!Array.isArray(value) || value.length > 100) return 'expected up to 100 crumbs'
        if (value.some(crumb => !object(crumb) || bytes(crumb) > 2048 ||
          !['event', 'screen', 'log', 'network', 'custom'].some(kind => kind === crumb.kind)))
          return 'invalid crumb or size over 2048 bytes'
        return
    }
  }
  if (tooDeep(value)) return 'depth exceeds 3'
  if (bytes(value) > 8192) return 'exceeds 8192 bytes'
}

const performanceFields: Record<string, string[]> = {
  $frustration: ['$kind', '$target', '$x', '$y', '$count', '$screen_name'],
  $timing: ['$name', '$duration_ms'],
  $app_start: ['$duration_ms', '$start_kind'],
  $screen_load: ['$screen_name', '$duration_ms'],
  $web_vitals: ['$page', '$lcp_ms', '$inp_ms', '$fcp_ms', '$ttfb_ms', '$cls_milli'],
  $hang: ['$duration_ms', '$screen_name'],
  $frame_stats: ['$scene', '$buckets'],
  $network_stats: ['$endpoint', '$method', '$buckets', '$failed'],
}
const webSource = ['$referrer_host', '$utm_source', '$utm_medium', '$utm_campaign', '$utm_term', '$utm_content']
const releaseFields = ['$release', '$update_id', '$environment']
const automatic = [...releaseFields, '$platform', '$os', '$os_version', '$app_version', '$device_model']
const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0

function performance(event: string, props: Fields, fail: (why: string) => void) {
  const fields = performanceFields[event]
  if (event === '$frustration') {
    const { $kind, $target, $x, $y, $count, $session_id } = props
    if (typeof $session_id !== 'string' || !$session_id) fail('invalid $session_id')
    if (typeof $target !== 'string' || !$target || [...$target].length > 120) fail('invalid $target')
    if (!natural($x) || $x > 1000 || !natural($y) || $y > 1000) fail('invalid click coordinates')
    if ($kind === 'rage_click') {
      if (!natural($count) || $count < 3 || $count > 50) fail('invalid $count')
    } else if ($kind !== 'dead_click' || '$count' in props) fail('invalid click kind or count')
  } else for (const key of fields) {
    const optional = event === '$web_vitals' && key !== '$page' || event === '$hang' && key === '$screen_name'
    if (optional && !(key in props)) continue
    const value = props[key]
    if (key === '$buckets') {
      if (!Array.isArray(value) || value.length !== 16 || !value.every(count))
        fail(key + ': expected 16 nonnegative integers')
    } else if (key === '$start_kind') {
      if (value !== 'cold' && value !== 'warm') fail(key + ': expected cold or warm')
    } else if (key.endsWith('_ms') || key === '$cls_milli' || key === '$failed') {
      if (!count(value)) fail(key + ': expected nonnegative integer')
    } else if (typeof value !== 'string') fail(key + ': expected text')
  }
  // C-SRV-11 uses C-SRV-5 automatic properties on server timings.
  const allowed = event === '$timing' && props.$platform === 'server'
    ? [...releaseFields, '$platform', '$runtime', '$runtime_version']
    : event.endsWith('_stats') ? automatic : [...automatic, '$session_id', '$session_start']
  for (const key of Object.keys(props)) {
    if (props.$session_start === true && webSource.includes(key)) continue
    if (fields.includes(key) || allowed.includes(key)) continue
    if (event !== '$timing' || key.startsWith('$')) fail(key + ': unexpected performance property')
  }
}

export function validateBatch(body: unknown, url: string): string[] {
  const reasons: string[] = []
  const target = URL.parse(url, 'http://127.0.0.1')
  if (!target?.searchParams.get('key')) reasons.push('missing key in URL query')
  if (!object(body)) return [...reasons, 'expected batch object']
  try {
    JSON.stringify(body, (_, value) => {
      if (['undefined', 'function', 'symbol'].includes(typeof value) ||
          (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError()
      return value
    })
  } catch {
    return [...reasons, 'invalid JSON']
  }
  if ('key' in body) reasons.push('key in body')
  if (typeof body.batch_id !== 'string' ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(body.batch_id)) reasons.push('expected UUID batch_id')
  const { sdk, events } = body
  if (object(sdk) && 'key' in sdk) reasons.push('key in body sdk')
  if (!object(sdk) || typeof sdk.name !== 'string' || typeof sdk.version !== 'string')
    reasons.push('expected sdk with string name and version')
  if (object(sdk) && 'dropped' in sdk &&
      (typeof sdk.dropped !== 'number' || !Number.isInteger(sdk.dropped) || sdk.dropped < 0))
    reasons.push('invalid sdk.dropped')
  if (!Array.isArray(events) || !events.length || events.length > 500)
    return [...reasons, 'expected 1–500 events']

  events.forEach((item, index) => {
    const fail = (why: string) => { reasons.push(`events[${index}]: ${why}`) }
    if (!object(item)) return fail('expected event object')
    const { event, time, distinct_id, ttl_days, props } = item
    if ('key' in item) fail('key in body event')
    if (typeof event !== 'string' || !event || [...event].length > 255) fail('invalid event name')
    if (!Number.isInteger(time)) fail('expected integer time')
    if (typeof distinct_id !== 'string' || !distinct_id) fail('invalid distinct_id')
    if ('ttl_days' in item && (typeof ttl_days !== 'number' || !Number.isInteger(ttl_days) ||
        ttl_days < 1 || ttl_days > 3650)) fail('ttl_days range is 1–3650 whole days')
    if (!object(props)) return fail('expected props object')
    const groups = props.$groups
    if ('$groups' in props && (!object(groups) || Object.keys(groups).length > 5 ||
        !Object.entries(groups).every(([type, id]) => account(type, id)) || event === '$frustration'))
      fail('invalid $groups')
    if (event === '$group_set' && (!account(props.$group_type, props.$group_id) ||
        !object(props.$set) || Object.keys(props.$set).length > 255)) fail('invalid $group_set')
    if ('$session_start' in props && (props.$session_start !== true || !props.$session_id || props.$platform === 'server'))
      fail('$session_start requires true and a device session')
    if ('ttl_days' in props) fail('ttl_days inside props')
    if (Object.keys(props).length > 255) fail('more than 255 props')
    if (typeof event === 'string' && Object.hasOwn(performanceFields, event)) performance(event, props, fail)
    if (event === '$error' && bytes(props) > 65536) fail('report exceeds 64 KiB')
    for (const [name, value] of Object.entries(props)) {
      const why = property(name, value, event === '$error' ? props : undefined)
      if (why) fail(`${name}: ${why}`)
    }
  })
  return reasons
}
