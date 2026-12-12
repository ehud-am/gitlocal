import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fsMock = vi.hoisted(() => ({ renameFails: false, readdirFails: false }))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    renameSync: (...args: Parameters<typeof actual.renameSync>) => {
      if (fsMock.renameFails) {
        const error = new Error('cross-device link') as NodeJS.ErrnoException
        error.code = 'EXDEV'
        throw error
      }
      return actual.renameSync(...args)
    },
    readdirSync: ((...args: Parameters<typeof actual.readdirSync>) => {
      if (fsMock.readdirFails) throw new Error('EACCES')
      return actual.readdirSync(...args)
    }) as typeof actual.readdirSync,
  }
})

import { configDir, configFilePath, legacyConfigDir } from '../../../src/services/config-dir.js'

const ENV_KEYS = ['HOME', 'XDG_CONFIG_HOME', 'GITLOCAL_CONFIG_DIR'] as const

describe('config-dir', () => {
  let home: string
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {}

  beforeEach(() => {
    for (const key of ENV_KEYS) savedEnv[key] = process.env[key]
    home = mkdtempSync(join(tmpdir(), 'gitlocal-config-home-'))
    process.env.HOME = home
    delete process.env.XDG_CONFIG_HOME
    delete process.env.GITLOCAL_CONFIG_DIR
    fsMock.renameFails = false
    fsMock.readdirFails = false
  })

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key]
      else process.env[key] = savedEnv[key]
    }
    rmSync(home, { recursive: true, force: true })
  })

  it('defaults to ~/.config/gitlocal', () => {
    expect(configDir()).toBe(join(home, '.config', 'gitlocal'))
    expect(legacyConfigDir()).toBe(join(home, '.gitlocal'))
  })

  it('uses an absolute XDG_CONFIG_HOME and ignores a relative one', () => {
    process.env.XDG_CONFIG_HOME = join(home, 'xdg')
    expect(configDir()).toBe(join(home, 'xdg', 'gitlocal'))
    process.env.XDG_CONFIG_HOME = 'relative/xdg'
    expect(configDir()).toBe(join(home, '.config', 'gitlocal'))
  })

  it('prefers GITLOCAL_CONFIG_DIR over everything else', () => {
    process.env.XDG_CONFIG_HOME = join(home, 'xdg')
    process.env.GITLOCAL_CONFIG_DIR = join(home, 'custom')
    expect(configDir()).toBe(join(home, 'custom'))
  })

  it('returns the new path when no file exists anywhere', () => {
    expect(configFilePath('a.json')).toBe(join(home, '.config', 'gitlocal', 'a.json'))
    expect(existsSync(join(home, '.config', 'gitlocal'))).toBe(false)
  })

  it('keeps an existing file in the new folder and leaves the legacy copy alone', () => {
    mkdirSync(join(home, '.config', 'gitlocal'), { recursive: true })
    mkdirSync(join(home, '.gitlocal'))
    writeFileSync(join(home, '.config', 'gitlocal', 'a.json'), 'new')
    writeFileSync(join(home, '.gitlocal', 'a.json'), 'old')
    expect(configFilePath('a.json')).toBe(join(home, '.config', 'gitlocal', 'a.json'))
    expect(readFileSync(join(home, '.gitlocal', 'a.json'), 'utf-8')).toBe('old')
  })

  it('moves a legacy file and removes the legacy folder once it is empty', () => {
    mkdirSync(join(home, '.gitlocal'))
    writeFileSync(join(home, '.gitlocal', 'a.json'), 'old-a')
    writeFileSync(join(home, '.gitlocal', 'b.json'), 'old-b')

    const a = configFilePath('a.json')
    expect(readFileSync(a, 'utf-8')).toBe('old-a')
    expect(existsSync(join(home, '.gitlocal'))).toBe(true)

    const b = configFilePath('b.json')
    expect(readFileSync(b, 'utf-8')).toBe('old-b')
    expect(existsSync(join(home, '.gitlocal'))).toBe(false)
  })

  it('copies when a rename fails across file systems', () => {
    mkdirSync(join(home, '.gitlocal'))
    writeFileSync(join(home, '.gitlocal', 'a.json'), 'old')
    fsMock.renameFails = true
    const path = configFilePath('a.json')
    expect(path).toBe(join(home, '.config', 'gitlocal', 'a.json'))
    expect(readFileSync(path, 'utf-8')).toBe('old')
    expect(existsSync(join(home, '.gitlocal', 'a.json'))).toBe(false)
  })

  it('falls back to the legacy file when it cannot be moved', () => {
    mkdirSync(join(home, '.gitlocal'))
    writeFileSync(join(home, '.gitlocal', 'a.json'), 'old')
    // A file where the config folder should be makes the move fail on every platform and user.
    writeFileSync(join(home, '.config'), 'not a folder')
    expect(configFilePath('a.json')).toBe(join(home, '.gitlocal', 'a.json'))
  })

  it('does nothing when the config folder is the legacy folder', () => {
    process.env.GITLOCAL_CONFIG_DIR = join(home, '.gitlocal')
    mkdirSync(join(home, '.gitlocal'))
    expect(configFilePath('a.json')).toBe(join(home, '.gitlocal', 'a.json'))
    expect(existsSync(join(home, '.gitlocal'))).toBe(true)
  })

  it('leaves the legacy folder if it cannot be listed', () => {
    mkdirSync(join(home, '.gitlocal'))
    writeFileSync(join(home, '.gitlocal', 'a.json'), 'old')
    fsMock.readdirFails = true
    expect(configFilePath('a.json')).toBe(join(home, '.config', 'gitlocal', 'a.json'))
    expect(existsSync(join(home, '.gitlocal'))).toBe(true)
  })
})
