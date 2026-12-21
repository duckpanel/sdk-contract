#!/usr/bin/env node
import { run } from './runner.js'
import { scenarios } from './scenarios/index.js'

const index = process.argv.indexOf('--adapter')
const command = index < 0 ? undefined : process.argv[index + 1]
const usage = 'Usage: sdk-conformance --adapter "<command>"'

if (process.argv.includes('--help')) {
  console.log(usage)
} else if (command?.trim()) {
  process.exitCode = await run(command, scenarios)
} else {
  console.error(usage)
  process.exitCode = 2
}
