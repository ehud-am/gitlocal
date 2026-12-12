import { describe, expect, it, vi } from 'vitest'
import { PassThrough } from 'node:stream'
import {
  CLI_COMMANDS_HINT,
  attachCliCommands,
  formatServiceStatus,
  parseCliCommand,
} from '../../src/cli-commands.js'

const STATUS = {
  version: '1.2.3',
  url: 'http://127.0.0.1:4321',
  folder: '/work/repo',
  startedAt: new Date('2026-01-01T00:00:00Z'),
  pid: 42,
}

function setup() {
  const input = new PassThrough()
  const output = new PassThrough()
  let written = ''
  output.on('data', (chunk) => {
    written += chunk.toString()
  })
  const handlers = { open: vi.fn(), quit: vi.fn(), status: vi.fn(() => STATUS) }
  const stop = attachCliCommands({ input, output, ...handlers })
  const send = async (line: string) => {
    input.write(`${line}\n`)
    await new Promise((resolve) => setImmediate(resolve))
  }
  return { handlers, stop, send, output: () => written }
}

describe('parseCliCommand', () => {
  it('maps letters and words, ignoring case and spaces', () => {
    expect(parseCliCommand('o')).toBe('open')
    expect(parseCliCommand(' OPEN ')).toBe('open')
    expect(parseCliCommand('q')).toBe('quit')
    expect(parseCliCommand('quit')).toBe('quit')
    expect(parseCliCommand('exit')).toBe('quit')
    expect(parseCliCommand('S')).toBe('status')
    expect(parseCliCommand('status')).toBe('status')
    expect(parseCliCommand('?')).toBe('help')
    expect(parseCliCommand('h')).toBe('help')
    expect(parseCliCommand('help')).toBe('help')
  })

  it('returns null for an empty line and unknown for anything else', () => {
    expect(parseCliCommand('   ')).toBeNull()
    expect(parseCliCommand('x')).toBe('unknown')
  })
})

describe('formatServiceStatus', () => {
  it('shows version, URL, folder, uptime and PID', () => {
    const text = formatServiceStatus(STATUS, new Date('2026-01-01T01:02:03Z'))
    expect(text).toContain('GitLocal 1.2.3 is running')
    expect(text).toContain('URL:     http://127.0.0.1:4321')
    expect(text).toContain('Folder:  /work/repo')
    expect(text).toContain('Uptime:  1h 2m')
    expect(text).toContain('PID:     42')
  })

  it('formats short uptimes and an empty folder', () => {
    const base = { ...STATUS, folder: '' }
    expect(formatServiceStatus(base, new Date('2026-01-01T00:00:09Z'))).toContain('Uptime:  9s')
    expect(formatServiceStatus(base, new Date('2026-01-01T00:03:04Z'))).toContain('Uptime:  3m 4s')
    expect(formatServiceStatus(base, new Date('2025-12-31T00:00:00Z'))).toContain('Uptime:  0s')
    expect(formatServiceStatus(base)).toContain('(none, folder picker)')
  })
})

describe('attachCliCommands', () => {
  it('opens the browser on o and open', async () => {
    const { handlers, send, stop } = setup()
    await send('o')
    await send('open')
    expect(handlers.open).toHaveBeenCalledTimes(2)
    stop()
  })

  it('prints the status on s', async () => {
    const { handlers, send, output, stop } = setup()
    await send('s')
    expect(handlers.status).toHaveBeenCalledTimes(1)
    expect(output()).toContain('GitLocal 1.2.3 is running')
    stop()
  })

  it('prints help, ignores empty lines and names unknown commands', async () => {
    const { handlers, send, output, stop } = setup()
    await send('')
    await send('help')
    await send('xyz')
    expect(output()).toContain(CLI_COMMANDS_HINT)
    expect(output()).toContain('Unknown command "xyz".')
    expect(handlers.open).not.toHaveBeenCalled()
    stop()
  })

  it('quits on q and stops reading', async () => {
    const { handlers, send } = setup()
    await send('q')
    expect(handlers.quit).toHaveBeenCalledTimes(1)
    await send('o')
    expect(handlers.open).not.toHaveBeenCalled()
  })
})
