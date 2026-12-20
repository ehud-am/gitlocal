import { describe, it, expect, vi } from 'vitest'
import { buildPtyEnv, createSessionManager, defaultShellLaunch, PtyLoadError, PTY_LOAD_FAILURE_MESSAGE } from '../../../src/terminal/session-manager.js'

const SH = { shell: '/bin/sh', args: ['-l'] }
import type { PtyLike, PtyFactory } from '../../../src/terminal/session-manager.js'

interface FakePty extends PtyLike {
  emitData(chunk: string): void
  emitExit(exitCode: number, signal?: number | null): void
  writes: string[]
  resizes: Array<{ cols: number; rows: number }>
  killed: boolean
}

function createFakePty(): FakePty {
  const dataCallbacks: Array<(data: string) => void> = []
  const exitCallbacks: Array<(event: { exitCode: number; signal?: number | null }) => void> = []
  const writes: string[] = []
  const resizes: Array<{ cols: number; rows: number }> = []
  let killed = false

  return {
    onData: (cb) => {
      dataCallbacks.push(cb)
    },
    onExit: (cb) => {
      exitCallbacks.push(cb)
    },
    write: (data) => {
      writes.push(data)
    },
    resize: (cols, rows) => {
      resizes.push({ cols, rows })
    },
    kill: () => {
      killed = true
    },
    emitData: (chunk) => {
      for (const cb of dataCallbacks) cb(chunk)
    },
    emitExit: (exitCode, signal = null) => {
      for (const cb of exitCallbacks) cb({ exitCode, signal })
    },
    writes,
    resizes,
    get killed() {
      return killed
    },
  }
}

function fakeFactory(pty: PtyLike): PtyFactory {
  return vi.fn(async () => pty)
}

describe('session-manager', () => {
  it('transitions starting -> running as the pty factory resolves', async () => {
    const pty = createFakePty()
    let resolveFactory: (value: PtyLike) => void = () => {}
    const factory: PtyFactory = () =>
      new Promise((resolve) => {
        resolveFactory = resolve
      })
    const manager = createSessionManager(factory, SH)

    const createPromise = manager.createSession({ cwd: '/tmp' })
    // The session is inserted into the registry before the factory resolves, so 'starting'
    // is observable mid-flight — this is the behavior data-model.md and T013 require.
    await Promise.resolve()
    const [starting] = manager.listSessions()
    expect(starting?.status).toBe('starting')

    resolveFactory(pty)
    const result = await createPromise
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.session.status).toBe('running')
    expect(manager.listSessions()[0]?.status).toBe('running')
  })

  it('never writes anything to the pty on its own — only ever a plain shell', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    await manager.createSession({ cwd: '/tmp' })

    pty.emitData('$ ')
    pty.emitData('more output\n')
    expect(pty.writes).toEqual([])
  })

  it('flows pty output to subscribers and buffers it for late subscribers', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    pty.emitData('hello ')
    const onData = vi.fn()
    const onExit = vi.fn()
    const subscription = manager.subscribe(result.session.id, onData, onExit)
    expect(subscription?.bufferedOutput).toBe('hello ')

    pty.emitData('world')
    expect(onData).toHaveBeenCalledWith('world')
  })

  it('marks a session exited on pty exit and notifies exit listeners', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const onData = vi.fn()
    const onExit = vi.fn()
    manager.subscribe(result.session.id, onData, onExit)

    pty.emitExit(1, 15)
    expect(onExit).toHaveBeenCalledTimes(1)
    const session = manager.getSession(result.session.id)
    expect(session?.status).toBe('exited')
    expect(session?.exitInfo).toEqual({ code: 1, signal: '15' })
  })

  it('keeps an exited session registered while a listener is still attached, and removes it once unsubscribed', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const subscription = manager.subscribe(result.session.id, vi.fn(), vi.fn())
    pty.emitExit(0)
    expect(manager.getSession(result.session.id)).not.toBeNull()

    subscription?.unsubscribe()
    expect(manager.getSession(result.session.id)).toBeNull()
  })

  it('removes a session immediately on exit when nobody is subscribed', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    pty.emitExit(0)
    expect(manager.getSession(result.session.id)).toBeNull()
  })

  it('ignores a duplicate exit event once a session is already exited', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const onExit = vi.fn()
    manager.subscribe(result.session.id, vi.fn(), onExit)
    pty.emitExit(0)
    pty.emitExit(1)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(manager.getSession(result.session.id)?.exitInfo).toEqual({ code: 0, signal: null })
  })

  it('closeSession kills a running pty and marks it exited, and returns false for an unknown id', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // Keep a listener attached so the session stays inspectable after close, per
    // removeIfNoListeners()'s "only drop once nobody is subscribed" semantics.
    manager.subscribe(result.session.id, vi.fn(), vi.fn())

    expect(manager.closeSession('does-not-exist')).toBe(false)
    expect(manager.closeSession(result.session.id)).toBe(true)
    expect(pty.killed).toBe(true)
    expect(manager.getSession(result.session.id)?.status).toBe('exited')

    // Closing an already-exited session (pty still set, but status is neither 'running' nor
    // 'starting') must be a safe no-op rather than killing the pty a second time.
    expect(manager.closeSession(result.session.id)).toBe(true)
  })

  it('writeInput and resize forward to the pty only while running, and no-op otherwise', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(manager.writeInput(result.session.id, 'ls\n')).toBe(true)
    expect(manager.resize(result.session.id, 100, 40)).toBe(true)
    expect(pty.writes).toEqual(['ls\n'])
    expect(pty.resizes).toEqual([{ cols: 100, rows: 40 }])

    expect(manager.writeInput('missing', 'ls\n')).toBe(false)
    expect(manager.resize('missing', 100, 40)).toBe(false)

    pty.emitExit(0)
    expect(manager.writeInput(result.session.id, 'ls\n')).toBe(false)
    expect(manager.resize(result.session.id, 100, 40)).toBe(false)
  })

  it('clamps out-of-range resize dimensions before forwarding to the pty', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(manager.resize(result.session.id, -5, 999_999)).toBe(true)
    expect(manager.resize(result.session.id, 42.9, 30)).toBe(true)
    expect(pty.resizes).toEqual([
      { cols: 1, rows: 1000 },
      { cols: 42, rows: 30 },
    ])
  })

  it('rejects session creation once the concurrent session limit is reached', async () => {
    const manager = createSessionManager(() => Promise.resolve(createFakePty()), SH)

    for (let i = 0; i < 20; i++) {
      const result = await manager.createSession({ cwd: '/tmp' })
      expect(result.ok).toBe(true)
    }

    const overflow = await manager.createSession({ cwd: '/tmp' })
    expect(overflow.ok).toBe(false)
    if (overflow.ok) return
    expect(overflow.error).toBe('session_limit_reached')
  })

  it('subscribe returns null for an unknown session id', async () => {
    const manager = createSessionManager(fakeFactory(createFakePty()), SH)
    expect(manager.subscribe('missing', vi.fn(), vi.fn())).toBeNull()
  })

  it('returns pty_unavailable and drops the session when the factory rejects', async () => {
    const factory: PtyFactory = vi.fn(async () => {
      throw new Error('spawn failed')
    })
    const manager = createSessionManager(factory, SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result).toEqual({
      ok: false,
      error: 'pty_unavailable',
      message: 'Failed to start a terminal session on this platform.',
    })
    expect(manager.listSessions()).toEqual([])
  })

  it('tells the user how to allow node-pty when its native binding cannot load', async () => {
    const factory: PtyFactory = vi.fn(async () => {
      throw new PtyLoadError(new Error('Cannot find module pty.node'))
    })
    const manager = createSessionManager(factory, SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result).toEqual({ ok: false, error: 'pty_unavailable', message: PTY_LOAD_FAILURE_MESSAGE })
    expect(PTY_LOAD_FAILURE_MESSAGE).toContain('--allow-scripts=node-pty')
    expect(manager.listSessions()).toEqual([])
  })

  it('describes a non-Error load failure', () => {
    expect(new PtyLoadError('missing').message).toBe('node-pty could not be loaded: missing')
    expect(new PtyLoadError(new Error('gone')).message).toBe('node-pty could not be loaded: gone')
  })

  it('returns pty_unavailable without spawning when the platform is unsupported', async () => {
    const factory = fakeFactory(createFakePty())
    const manager = createSessionManager(factory, SH)
    const originalPlatform = process.platform
    Object.defineProperty(process, 'platform', { value: 'aix', configurable: true })
    try {
      const result = await manager.createSession({ cwd: '/tmp' })
      expect(result).toEqual({
        ok: false,
        error: 'pty_unavailable',
        message: 'Terminal sessions are not supported on this platform.',
      })
      expect(factory).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
    }
  })

  it('truncates the buffered output once it exceeds the max buffer size', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const MAX_BUFFERED_OUTPUT_CHARS = 200_000
    pty.emitData('a'.repeat(MAX_BUFFERED_OUTPUT_CHARS))
    pty.emitData('b'.repeat(100))

    const subscription = manager.subscribe(result.session.id, vi.fn(), vi.fn())
    expect(subscription?.bufferedOutput.length).toBe(MAX_BUFFERED_OUTPUT_CHARS)
    expect(subscription?.bufferedOutput.endsWith('b'.repeat(100))).toBe(true)
    expect(subscription?.bufferedOutput.startsWith('a')).toBe(true)
  })

  it('keeps the most recent output across many small chunks, capped at the max buffer size', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    for (let index = 0; index < 5000; index += 1) pty.emitData(`${String(index).padStart(4, '0')}${'x'.repeat(46)}\n`)

    const buffered = manager.subscribe(result.session.id, vi.fn(), vi.fn())!.bufferedOutput
    expect(buffered.length).toBe(200_000)
    expect(buffered.endsWith(`4999${'x'.repeat(46)}\n`)).toBe(true)
    // 5000 chunks of 51 chars = 255,000; the oldest 55,000 chars (chunks 0000-1077, and the
    // first 22 chars of chunk 1078) were dropped.
    expect(buffered.startsWith(`${'x'.repeat(28)}\n1079`)).toBe(true)
  })

  it('falls back to the default shell command across platform and $SHELL combinations', async () => {
    const originalPlatform = process.platform
    const originalShell = process.env.SHELL
    try {
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
      expect(() => createSessionManager(fakeFactory(createFakePty()))).not.toThrow()

      Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
      process.env.SHELL = '/bin/zsh'
      expect(() => createSessionManager(fakeFactory(createFakePty()))).not.toThrow()

      delete process.env.SHELL
      expect(() => createSessionManager(fakeFactory(createFakePty()))).not.toThrow()
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
      if (originalShell === undefined) delete process.env.SHELL
      else process.env.SHELL = originalShell
    }
  })

  it('records a null exit code when the pty reports none', async () => {
    const pty = createFakePty()
    const manager = createSessionManager(fakeFactory(pty), SH)
    const result = await manager.createSession({ cwd: '/tmp' })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    manager.subscribe(result.session.id, vi.fn(), vi.fn())
    pty.emitExit(undefined as unknown as number)
    expect(manager.getSession(result.session.id)?.exitInfo).toEqual({ code: null, signal: null })
  })

  it('closeSession on a still-starting session marks it exited without killing a pty', async () => {
    let resolveFactory: (value: PtyLike) => void = () => {}
    const factory: PtyFactory = () =>
      new Promise((resolve) => {
        resolveFactory = resolve
      })
    const manager = createSessionManager(factory, SH)

    const createPromise = manager.createSession({ cwd: '/tmp' })
    await Promise.resolve()
    const [starting] = manager.listSessions()
    expect(starting?.status).toBe('starting')
    // Keep a listener attached so the session stays inspectable after close, per
    // removeIfNoListeners()'s "only drop once nobody is subscribed" semantics.
    manager.subscribe(starting!.id, vi.fn(), vi.fn())

    expect(manager.closeSession(starting!.id)).toBe(true)
    expect(manager.getSession(starting!.id)?.status).toBe('exited')

    resolveFactory(createFakePty())
    await createPromise
  })

  it('lists multiple concurrent sessions independently', async () => {
    const manager = createSessionManager(fakeFactory(createFakePty()), SH)
    const a = await manager.createSession({ cwd: '/tmp/a' })
    const b = await manager.createSession({ cwd: '/tmp/b' })
    expect(a.ok && b.ok).toBe(true)
    const ids = manager.listSessions().map((s) => s.id)
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
  })

  it('never recomputes an already-open tab\'s cwd after creation, even as later sessions use a different cwd (FR-012, T040)', async () => {
    const manager = createSessionManager(fakeFactory(createFakePty()), SH)
    const first = await manager.createSession({ cwd: '/repo/src' })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    await manager.createSession({ cwd: '/repo/lib' })
    await manager.createSession({ cwd: '/repo/docs' })

    expect(manager.getSession(first.session.id)?.cwd).toBe('/repo/src')
    expect(manager.listSessions().find((s) => s.id === first.session.id)?.cwd).toBe('/repo/src')
  })

  it('supports 6+ concurrent sessions with no cross-talk between their I/O streams (SC-003)', async () => {
    const ptys = Array.from({ length: 6 }, () => createFakePty())
    let nextPty = 0
    const factory: PtyFactory = vi.fn(async () => ptys[nextPty++])
    const manager = createSessionManager(factory, SH)

    const sessions = []
    for (let i = 0; i < ptys.length; i++) {
      const result = await manager.createSession({ cwd: `/tmp/${i}` })
      expect(result.ok).toBe(true)
      if (result.ok) sessions.push(result.session)
    }
    expect(new Set(sessions.map((s) => s.id)).size).toBe(6)

    const received: string[][] = sessions.map(() => [])
    const subscriptions = sessions.map((s, i) => manager.subscribe(s.id, (chunk) => received[i].push(chunk), vi.fn()))
    expect(subscriptions.every((sub) => sub !== null)).toBe(true)

    // Emit distinct output on each session's own pty and confirm it only ever reaches that
    // session's subscriber — never a sibling session's.
    ptys.forEach((pty, i) => pty.emitData(`output-from-session-${i}`))
    received.forEach((chunks, i) => expect(chunks).toEqual([`output-from-session-${i}`]))

    // Writing input to one session must not touch any other session's pty.
    expect(manager.writeInput(sessions[2].id, 'echo hi\n')).toBe(true)
    expect(ptys[2].writes).toEqual(['echo hi\n'])
    ptys.forEach((pty, i) => {
      if (i !== 2) expect(pty.writes).toEqual([])
    })

    // Closing one session must leave the others running and unaffected.
    expect(manager.closeSession(sessions[4].id)).toBe(true)
    expect(ptys[4].killed).toBe(true)
    expect(manager.getSession(sessions[4].id)?.status).toBe('exited')
    sessions.forEach((s, i) => {
      if (i !== 4) expect(manager.getSession(s.id)?.status).toBe('running')
    })
  })
})

describe('buildPtyEnv', () => {
  it('advertises xterm-256color with truecolor and drops undefined variables', () => {
    const env = buildPtyEnv({ HOME: '/home/me', TERM: 'dumb', EMPTY: undefined, LANG: 'de_DE.UTF-8' })
    expect(env).toEqual({ HOME: '/home/me', TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: 'de_DE.UTF-8' })
  })

  it('falls back to a UTF-8 locale only when no locale variable is set', () => {
    expect(buildPtyEnv({}).LANG).toBe('en_US.UTF-8')
    expect(buildPtyEnv({ LC_ALL: 'C.UTF-8' }).LANG).toBeUndefined()
    expect(buildPtyEnv({ LC_CTYPE: 'UTF-8' }).LANG).toBeUndefined()
  })
})

describe('defaultShellLaunch', () => {
  it('starts the user shell as a login shell so profile PATH entries load', () => {
    expect(defaultShellLaunch('darwin', { SHELL: '/bin/zsh' })).toEqual({ shell: '/bin/zsh', args: ['-l'] })
    expect(defaultShellLaunch('linux', { SHELL: '/usr/bin/fish' })).toEqual({ shell: '/usr/bin/fish', args: ['-l'] })
  })

  it('falls back to the account shell, then /bin/sh, when SHELL is unset', () => {
    expect(defaultShellLaunch('darwin', {}, () => '/bin/zsh')).toEqual({ shell: '/bin/zsh', args: ['-l'] })
    expect(defaultShellLaunch('darwin', {}, () => null)).toEqual({ shell: '/bin/sh', args: ['-l'] })
    expect(defaultShellLaunch('linux', {}, () => { throw new Error('no passwd entry') })).toEqual({ shell: '/bin/sh', args: ['-l'] })
    expect(defaultShellLaunch().args).toEqual(process.platform === 'win32' ? [] : ['-l'])
  })

  it('uses PowerShell without a login flag on Windows', () => {
    expect(defaultShellLaunch('win32', { SHELL: '/bin/bash' })).toEqual({ shell: 'powershell.exe', args: [] })
  })

  it('passes the shell and its arguments to the pty factory', async () => {
    const calls: unknown[] = []
    const manager = createSessionManager(async (options) => { calls.push(options); return createFakePty() }, { shell: '/bin/zsh', args: ['-l'] })
    await manager.createSession({ cwd: '/tmp' })
    expect(calls[0]).toMatchObject({ shell: '/bin/zsh', args: ['-l'], cwd: '/tmp' })
  })
})
