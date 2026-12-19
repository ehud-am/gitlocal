import { createServer, type Server } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PORT, choosePort, preferredPort } from '../../../src/services/port.js'

let held: Server | null = null

afterEach(async () => {
  await new Promise<void>((resolve) => (held ? held.close(() => resolve()) : resolve()))
  held = null
})

function listen(port: number): Promise<number> {
  return new Promise((resolve) => {
    held = createServer()
    held.listen(port, '127.0.0.1', () => {
      const address = held!.address()
      resolve(typeof address === 'object' && address ? address.port : 0)
    })
  })
}

describe('preferredPort', () => {
  it('reads GITLOCAL_PORT and falls back to the default for missing or invalid values', () => {
    expect(preferredPort({ GITLOCAL_PORT: '5123' })).toBe(5123)
    expect(preferredPort({})).toBe(DEFAULT_PORT)
    expect(preferredPort({ GITLOCAL_PORT: 'abc' })).toBe(DEFAULT_PORT)
    expect(preferredPort({ GITLOCAL_PORT: '70000' })).toBe(DEFAULT_PORT)
    expect(preferredPort().toString()).toMatch(/^\d+$/)
  })
})

describe('choosePort', () => {
  it('returns the port when it is free', async () => {
    const port = await listen(0)
    await new Promise<void>((resolve) => held!.close(() => resolve()))
    held = null
    expect(await choosePort(port)).toBe(port)
  })

  it('returns 0 when the port is taken', async () => {
    const port = await listen(0)
    expect(await choosePort(port)).toBe(0)
  })
})
