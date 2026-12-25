const reserved = ['$session_start', '$groups', '$referrer_host', '$utm_source', '$utm_medium',
  '$utm_campaign', '$utm_term', '$utm_content']

export function dropReserved(props, warn) {
  for (const key of reserved) {
    if (!Object.hasOwn(props, key)) continue
    delete props[key]
    warn('reserved property ' + key)
  }
}

export function releaseFields(options) {
  const fields = {}
  const environment = options.environment ?? 'production'
  if (environment !== 'production' || process.argv.includes('--production-environment'))
    fields.$environment = environment
  if (options.release != null) fields.$release = options.release
  if (options.update_id != null) fields.$update_id = options.update_id
  return fields
}
