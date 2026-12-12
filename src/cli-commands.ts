import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'

// Single-letter or full-word commands typed into the terminal that runs `gitlocal`.

export type CliCommand = 'open' | 'quit' | 'status' | 'help'

const COMMANDS: Record<string, CliCommand> = {
  o: 'open',
  open: 'open',
  q: 'quit',
  quit: 'quit',
  exit: 'quit',
  s: 'status',
  status: 'status',
  h: 'help',
  help: 'help',
  '?': 'help',
}

export const CLI_COMMANDS_HINT = 'Type o (open), s (status) or q (quit), then Enter.'

export function parseCliCommand(line: string): CliCommand | 'unknown' | null {
  const text = line.trim().toLowerCase()
  if (!text) return null
  return COMMANDS[text] ?? 'unknown'
}

export interface ServiceStatus {
  version: string
  url: string
  folder: string
  startedAt: Date
  pid: number
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

export function formatServiceStatus(status: ServiceStatus, now: Date = new Date()): string {
  return [
    `GitLocal ${status.version} is running`,
    `  URL:     ${status.url}`,
    `  Folder:  ${status.folder || '(none, folder picker)'}`,
    `  Uptime:  ${formatDuration(now.getTime() - status.startedAt.getTime())}`,
    `  PID:     ${status.pid}`,
  ].join('\n')
}

export interface CliCommandHandlers {
  input: Readable
  output: Writable
  open: () => void | Promise<void>
  quit: () => void
  status: () => ServiceStatus
}

/** Reads commands line by line from `input`. Returns a function that stops listening. */
export function attachCliCommands(handlers: CliCommandHandlers): () => void {
  const { input, output } = handlers
  const write = (text: string): void => {
    output.write(`${text}\n`)
  }
  const rl = createInterface({ input, terminal: false })
  rl.on('line', (line) => {
    const command = parseCliCommand(line)
    if (command === null) return
    switch (command) {
      case 'open':
        void handlers.open()
        break
      case 'quit':
        rl.close()
        handlers.quit()
        break
      case 'status':
        write(formatServiceStatus(handlers.status()))
        break
      case 'help':
        write(CLI_COMMANDS_HINT)
        break
      default:
        write(`Unknown command "${line.trim()}". ${CLI_COMMANDS_HINT}`)
    }
  })
  return () => rl.close()
}
