import { createServer } from 'node:net'

// A fixed port keeps the browser origin (http://127.0.0.1:<port>) the same across launches, so
// what the UI keeps in localStorage (theme, recent files, prompt choices) survives a restart.
// A random port changed the origin, and with it all of that, on every launch.
export const DEFAULT_PORT = 4417

export function preferredPort(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.GITLOCAL_PORT)
  return Number.isInteger(value) && value > 0 && value < 65536 ? value : DEFAULT_PORT
}

// Resolves to `port` when it is free on 127.0.0.1, else to 0 (any free port), so a second
// running GitLocal still starts.
export function choosePort(port: number, hostname = '127.0.0.1'): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(0))
    probe.listen(port, hostname, () => {
      probe.close(() => resolve(port))
    })
  })
}
