import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

// GitLocal keeps its settings in one folder: $GITLOCAL_CONFIG_DIR, else $XDG_CONFIG_HOME/gitlocal,
// else ~/.config/gitlocal (issue #145). Before 0.20.0 the folder was ~/.gitlocal; a file found
// only there is moved to the new folder the first time it is needed.

export function configDir(): string {
  const override = process.env.GITLOCAL_CONFIG_DIR
  if (override) return override
  const xdg = process.env.XDG_CONFIG_HOME
  if (xdg && isAbsolute(xdg)) return join(xdg, 'gitlocal')
  return join(homedir(), '.config', 'gitlocal')
}

export function legacyConfigDir(): string {
  return join(homedir(), '.gitlocal')
}

function moveFile(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true })
  try {
    renameSync(from, to)
  } catch {
    // A rename across file systems fails (EXDEV); copy, then remove the original.
    copyFileSync(from, to)
    unlinkSync(from)
  }
}

function removeIfEmpty(dir: string): void {
  try {
    if (readdirSync(dir).length === 0) rmdirSync(dir)
  } catch {
    // Leave the folder in place if it can't be read or removed.
  }
}

/**
 * The path of a settings file in the config folder. When the file exists only in the legacy
 * folder it is moved first. If the move fails, the legacy path is returned so the saved
 * setting still applies.
 */
export function configFilePath(name: string): string {
  const target = join(configDir(), name)
  if (existsSync(target)) return target
  const legacyDir = legacyConfigDir()
  const legacy = join(legacyDir, name)
  if (legacy === target || !existsSync(legacy)) return target
  try {
    moveFile(legacy, target)
  } catch {
    return legacy
  }
  removeIfEmpty(legacyDir)
  return target
}
