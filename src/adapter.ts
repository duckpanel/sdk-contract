import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

type Hello = {
  sdk: string
  version: string
  contract: '1.0' | '1.1' | '1.2' | '1.3'
  capabilities: string[]
  skips: Record<string, string>
}

async function bounded<T>(promise: Promise<T>, label: string) {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error(label + ' timed out')), 5000)
    })])
  } finally {
    clearTimeout(timer)
  }
}

export async function startAdapter(command: string, dir: string, endpoint: string) {
  const warnings: string[] = []
  let sequence = 0

  async function launch() {
    // Replace the shell so each signal targets the adapter itself.
    const child = spawn('/bin/sh', ['-c', 'exec ' + command], {
      env: { ...process.env, DUCKPANEL_CONFORMANCE_STATE_DIR: dir,
        DUCKPANEL_CONFORMANCE_ENDPOINT: endpoint },
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    const exited = new Promise<{ code: number | null, signal: NodeJS.Signals | null }>(resolve =>
      child.once('close', (code, signal) => resolve({ code, signal })))
    const lines = createInterface({ input: child.stdout })
    let pending: ReturnType<typeof Promise.withResolvers<unknown>> | undefined
    let failure: Error | undefined
    let hello: Hello
    function fail(error: Error) {
      failure ??= error
      pending?.reject(failure)
    }
    child.on('error', fail)
    child.stdin.on('error', fail)
    lines.on('error', fail)
    lines.on('close', () => fail(Error('adapter stdout closed')))
    lines.on('line', line => {
      try {
        const message = JSON.parse(line)
        if (hello && typeof message.warning === 'string') {
          warnings.push(message.warning)
          return
        }
        if (!pending) throw Error('unexpected adapter output')
        if (!hello) {
          const h = message.hello
          if (!['1.0', '1.1', '1.2', '1.3'].includes(h?.contract) || typeof h.sdk !== 'string' || typeof h.version !== 'string' ||
              !Array.isArray(h.capabilities) || !h.capabilities.every((v: unknown) => typeof v === 'string') ||
              !h.skips || typeof h.skips !== 'object' || Array.isArray(h.skips) ||
              !Object.values(h.skips).every(v => typeof v === 'string' && v.trim()))
            throw Error('invalid adapter hello')
          hello = h
          pending.resolve(h)
        } else if (message.id !== sequence) {
          throw Error('wrong reply id')
        } else if (message.ok === true && 'value' in message) {
          pending.resolve(message.value)
        } else if (message.ok === false && typeof message.error === 'string') {
          pending.reject(Error(message.error))
        } else throw Error('invalid adapter reply')
        pending = undefined
      } catch (error) {
        fail(error as Error)
      }
    })

    async function stop() {
      child.kill('SIGKILL')
      await bounded(exited, 'adapter exit')
    }
    async function send(cmd: string, args: Record<string, unknown> = {}) {
      if (failure) throw failure
      if (pending) throw Error('adapter command already pending')
      if ('id' in args || 'cmd' in args) throw Error('reserved command field, use user_id for identify')
      const line = JSON.stringify({ id: ++sequence, cmd, ...args })
      pending = Promise.withResolvers<unknown>()
      if (cmd === 'close') child.stdin.end(line + '\n')
      else child.stdin.write(line + '\n')
      return bounded(pending.promise, cmd)
    }
    try {
      pending = Promise.withResolvers<unknown>()
      await bounded(pending.promise, 'adapter hello')
      return { hello: hello!, send, stop, exited, terminate() {
        child.kill('SIGTERM')
        return bounded(exited, 'terminate')
      } }
    } catch (error) {
      await stop()
      throw error
    }
  }

  let current = await launch()
  return {
    stateDir: dir,
    get profile(): 'device' | 'server' {
      return current.hello.capabilities.includes('server') ? 'server' : 'device'
    },
    get hello() { return current.hello },
    warnings,
    send: (...args: Parameters<typeof current.send>) => current.send(...args),
    async restart() {
      await current.send('close')
      if ((await bounded(current.exited, 'close')).code !== 0) throw Error('adapter close failed')
      current = await launch()
    },
    async terminate() {
      const result = await current.terminate()
      current = await launch()
      return result
    },
    async crash() {
      await current.send('crash')
      const result = await bounded(current.exited, 'crash')
      current = await launch()
      return result
    },
    async kill() {
      await current.stop()
      current = await launch()
    },
    stop: () => current.stop(),
  }
}
