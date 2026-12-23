import expect from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startAdapter } from './adapter.js'
import { Report } from './report.js'
import { startServer } from './server.js'

type Context = {
  adapter: Awaited<ReturnType<typeof startAdapter>>
  server: Awaited<ReturnType<typeof startServer>>
  expect: typeof expect
}

export type Scenario = {
  id: string
  rules: string[]
  minContract?: '1.2' | '1.3'
  profiles?: ('device' | 'server')[]
  needs?: string[]
  run(ctx: Context): Promise<void>
}

export async function run(command: string, scenarios: Scenario[], write: (line: string) => void = console.log) {
  const report = new Report()
  let contract: Context['adapter']['hello']['contract'] | undefined
  let profile: Context['adapter']['profile'] | undefined
  for (const scenario of scenarios) {
    const profiles = scenario.profiles ?? ['device']
    if (contract && scenario.minContract && Number(contract) < Number(scenario.minContract)) continue
    if (profile && !profiles.includes(profile)) continue
    const server = await startServer()
    let dir: string | undefined
    let adapter: Context['adapter'] | undefined
    const skips = new Map<string, string>()
    let failure: string | undefined
    try {
      dir = await mkdtemp(join(tmpdir(), 'duckpanel-'))
      adapter = await startAdapter(command, dir, server.url)
      contract = adapter.hello.contract
      if (scenario.minContract && Number(contract) < Number(scenario.minContract)) continue
      profile = adapter.profile
      if (!profiles.includes(profile)) continue
      const { capabilities, skips: declared } = adapter.hello
      const missing = scenario.needs?.find(cap => !capabilities.includes(cap))
      for (const rule of scenario.rules) {
        if (declared[rule]) skips.set(rule, declared[rule])
        else if (missing) skips.set(rule, 'missing capability ' + missing)
      }
      if (scenario.rules.some(rule => !skips.has(rule)))
        await scenario.run({ adapter, server, expect })
    } catch (error) {
      failure = scenario.id + ': ' + (error instanceof Error ? error.message : String(error))
    } finally {
      try {
        await adapter?.stop()
      } finally {
        await server.close()
        if (dir) await rm(dir, { recursive: true, force: true })
      }
    }
    for (const rule of scenario.rules) {
      const skip = skips.get(rule)
      if (skip) report.add(rule, 'SKIP', skip)
      else if (failure) report.add(rule, 'FAIL', failure)
      else report.add(rule, 'PASS')
    }
  }
  return report.print(write)
}
