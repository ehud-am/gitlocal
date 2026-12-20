import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { delimiter, join } from 'node:path'

// On macOS, /usr/bin/git is a stub that opens the "install the command line developer tools"
// dialog when those tools are missing, even if git is installed elsewhere (Homebrew). The app
// is started by launchd with PATH=/usr/bin:/bin:/usr/sbin:/sbin, so a plain `git` lands on the
// stub. GitLocal therefore picks the git binary itself and only uses the stub when the tools
// behind it are installed.
const APPLE_GIT_STUB = '/usr/bin/git'
const HOMEBREW_GIT = ['/opt/homebrew/bin/git', '/usr/local/bin/git']
/** Used when no usable git exists: exits 1 with no output, so every git call simply fails. */
export const NO_GIT = '/usr/bin/false'

interface GitLookup {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  exists?: (path: string) => boolean
  developerDirectory?: () => string
}

function activeDeveloperDirectory(): string {
  // `xcode-select -p` only prints the selected directory; unlike the git stub it never prompts.
  const result = spawnSync('/usr/bin/xcode-select', ['-p'], { encoding: 'utf-8' })
  return result.status === 0 ? result.stdout.trim() : ''
}

export function resolveGitExecutable({
  platform = process.platform,
  env = process.env,
  exists = existsSync,
  developerDirectory = activeDeveloperDirectory,
}: GitLookup = {}): string {
  if (env.GITLOCAL_GIT && exists(env.GITLOCAL_GIT)) return env.GITLOCAL_GIT
  if (platform !== 'darwin') return 'git'

  const pathCandidates = (env.PATH ?? '').split(delimiter).filter(Boolean).map((dir) => join(dir, 'git'))
  const found = [...pathCandidates, ...HOMEBREW_GIT].find((candidate) => candidate !== APPLE_GIT_STUB && exists(candidate))
  if (found) return found

  const developerDir = developerDirectory()
  if (developerDir && exists(join(developerDir, 'usr', 'bin', 'git'))) return APPLE_GIT_STUB
  return NO_GIT
}

let cachedGitExecutable = ''

/** The git binary every git call uses, resolved once per process. */
export function gitExecutable(): string {
  if (!cachedGitExecutable) cachedGitExecutable = resolveGitExecutable()
  return cachedGitExecutable
}
