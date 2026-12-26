import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const text = readFileSync('fixtures/release-cases.json', 'utf8')
const cases = JSON.parse(text)
const prefix = '/v1/releases/'

function path(release: string) {
  let result = prefix
  for (const byte of Buffer.from(release)) {
    const char = String.fromCharCode(byte)
    result += /[A-Za-z0-9._~-]/.test(char) ? char : '%' + byte.toString(16).toUpperCase().padStart(2, '0')
  }
  return result
}

function registered(name: string) {
  const length = [...name].length
  return length > 0 && length <= 200
}

function webName(version: string | null, commit: string | null) {
  if (!commit) return null
  const hash = commit.toLowerCase()
  return version ? version + '+' + hash.slice(0, 7) : hash.slice(0, 12)
}

function repository(remote: string) {
  const clean = remote.split(/[?#]/)[0].replace(/\/+$/, '').replace(/\.git$/, '')
  if (!clean.includes('://')) {
    const scp = /^(?:[^@/:]+@)?([^@/:]+):(.+)$/.exec(clean)
    return scp ? 'https://' + scp[1] + '/' + scp[2] : null
  }
  const match = /^(https?|ssh|git):\/\/(?:[^/]*@)?([^/:]+)(:\d+)?(\/.*)?$/.exec(clean)
  if (!match) return null
  const [, scheme, host, port = '', pathname = ''] = match
  return scheme === 'ssh' || scheme === 'git'
    ? 'https://' + host + pathname
    : scheme + '://' + host + port + pathname
}

function validCommit(value?: string) {
  if (value && /^(?:[\da-f]{40}|[\da-f]{64})$/i.test(value)) return value.toLowerCase()
}

type Values = Partial<Record<'commit' | 'branch' | 'repository', string>>

function sources(options: Values, git: Values, env: Record<string, string>) {
  const first = (keys: string[]) => keys.map(key => env[key]).find(Boolean)
  const commit = options.commit || validCommit(git.commit) || validCommit(first(cases.commit_variables))
  const branch = options.branch || git.branch || first(cases.branch_variables)
  const remote = options.repository || git.repository || (env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY
    ? env.GITHUB_SERVER_URL + '/' + env.GITHUB_REPOSITORY : env.CI_PROJECT_URL)
  const url = remote && repository(remote)
  const result: Values = {}
  if (commit) result.commit = commit
  if (branch) result.branch = branch
  if (url) result.repository = url
  return result
}

function body(values: Record<string, unknown>) {
  const result: Record<string, string> = {}
  for (const key of ['commit', 'repository', 'branch', 'update_id']) {
    let value = values[key]
    if (value && typeof value === 'object' && 'repeat' in value && 'times' in value &&
        typeof value.repeat === 'string' && typeof value.times === 'number') {
      value = value.repeat.repeat(value.times)
    }
    if (typeof value === 'string' && value && [...value].length <= 500) result[key] = value
  }
  return result
}

test('release cases are portable and populated', () => {
  expect(text).not.toMatch(/\/(Users|home)\//)
  for (const key of ['paths', 'names', 'web_names', 'repositories', 'commit_variables',
    'branch_variables', 'sources', 'bodies']) {
    expect(Array.isArray(cases[key]), key).toBe(true)
    expect(cases[key].length, key).toBeGreaterThan(0)
  }
  for (const key of [...cases.commit_variables, ...cases.branch_variables]) {
    expect(key).toMatch(/^[A-Z][A-Z0-9_]+$/)
  }
})

test('release paths round trip', () => {
  for (const item of cases.paths) {
    expect(path(item.release)).toBe(item.path)
    expect(decodeURIComponent(item.path.slice(prefix.length))).toBe(item.release)
  }
})

test('registration counts code points', () => {
  for (const item of cases.names) {
    expect(registered((item.character ?? 'a').repeat(item.length))).toBe(item.registered)
  }
})

test('web release names', () => {
  for (const item of cases.web_names) expect(webName(item.version, item.commit)).toBe(item.release)
})

function checkRepository(url?: string | null) {
  if (url != null) expect(url).not.toMatch(/@|\.git$/)
}

test('browser addresses for remotes', () => {
  for (const item of cases.repositories) {
    expect(repository(item.remote), item.remote).toBe(item.repository)
    checkRepository(item.repository)
  }
})

test('release metadata sources', () => {
  for (const item of cases.sources) {
    expect(sources(item.options, item.git, item.env)).toEqual(item.expect)
    checkRepository(item.expect.repository)
  }
})

test('registration bodies', () => {
  for (const item of cases.bodies) {
    expect(body(item.values)).toEqual(item.body)
    checkRepository(item.body.repository)
  }
})

test('example registration request', () => {
  const { path, body } = cases.request
  expect(cases.paths).toContainEqual(expect.objectContaining({ path }))
  expect(cases.bodies).toContainEqual(expect.objectContaining({ body }))
  expect(cases.request).toEqual({
    method: 'PUT', path, body,
    headers: { authorization: 'Bearer <upload token>', 'content-type': 'application/json' },
  })
})
