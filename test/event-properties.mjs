// With --k11 the reference adapters behave like an SDK built before these 1.3 additions.
export const k11 = process.argv.includes('--k11')
export const refusedNames = ['$error', '$timing', '$app_start', '$screen_load', '$web_vitals', '$hang', '$frame_stats',
  '$network_stats', ...(k11 ? [] : ['$frustration', '$group_set'])]

const reserved = ['$session_start', '$groups', '$referrer_host', '$utm_source', '$utm_medium',
  '$utm_campaign', '$utm_term', '$utm_content']

export function dropReserved(props, warn) {
  if (k11) return
  for (const key of reserved) {
    if (!Object.hasOwn(props, key)) continue
    delete props[key]
    warn('reserved property ' + key)
  }
}

export function releaseFields(options) {
  const fields = {}
  if (k11) return fields
  const environment = options.environment ?? 'production'
  if (environment !== 'production' || process.argv.includes('--production-environment'))
    fields.$environment = environment
  if (options.release != null) fields.$release = options.release
  if (options.update_id != null) fields.$update_id = options.update_id
  return fields
}

export function validDepth(value, remaining = 3) {
  return !value || typeof value !== 'object' ||
    (remaining > 0 && Object.values(value).every(v => validDepth(v, remaining - 1)))
}

function validType(type) {
  return typeof type === 'string' && /^[a-z0-9_]{1,40}$/.test(type)
}

function validId(id) {
  return typeof id === 'string' && id.length > 0 &&
    (process.argv.includes('--groups-utf16-length') ? id.length : [...id].length) <= 255
}

export function validGroups(groups) {
  return groups && typeof groups === 'object' && !Array.isArray(groups) &&
    Object.keys(groups).length <= 5 && Object.entries(groups).every(([type, id]) =>
      validType(type) && validId(id))
}

export function validGroup({ type, group_id, props }) {
  return validType(type) && (group_id === null || validId(group_id)) &&
    (props === undefined || (props && typeof props === 'object' && !Array.isArray(props) &&
      Object.keys(props).length <= 255 && Buffer.byteLength(JSON.stringify(props)) <= 8192 && validDepth(props)))
}

export function groupFields(call) {
  return { $group_type: call.type, $group_id: call.group_id, $set: call.props }
}
