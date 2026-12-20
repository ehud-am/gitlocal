import type {
  GitContext,
  GitIdentityUpdateResponse,
  GitUserIdentity,
  RepoRemoteContext,
} from '../types.js'
import { validateSshPrivateKeyPath } from './identity-settings.js'
import { getCurrentBranch, runGitCapture } from './git-run.js'
import { validateRepo } from './paths.js'

function readGitConfig(repoPath: string, scope: '--local' | '--global', key: string): string {
  const result = runGitCapture(repoPath, 'config', scope, key)
  return result.status === 0 ? result.stdout.trim() : ''
}

function writeGitConfig(repoPath: string, key: string, value: string): void {
  const result = runGitCapture(repoPath, 'config', '--local', key, value)
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `Unable to update ${key}.`)
  }
}

function unsetGitConfig(repoPath: string, key: string): void {
  const result = runGitCapture(repoPath, 'config', '--local', '--unset', key)
  if (result.status !== 0 && result.status !== 5 && !result.stderr.includes('No such section') && !result.stderr.includes('No such key')) {
    /* v8 ignore next -- defensive for unexpected git config failures not reproducible through product flows */
    throw new Error(result.stderr.trim() || `Unable to clear ${key}.`)
  }
}

function getConfiguredRemotes(repoPath: string): string[] {
  const result = runGitCapture(repoPath, 'remote')
  if (result.status !== 0 || !result.stdout) return []
  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function stripGitSuffix(value: string): string {
  return value.replace(/\.git$/i, '').replace(/\/+$/, '')
}

export function convertGitRemoteToWebUrl(fetchUrl: string): string {
  const trimmed = fetchUrl.trim()
  if (!trimmed || trimmed.startsWith('file://') || trimmed.startsWith('/')) return ''

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      parsed.pathname = stripGitSuffix(parsed.pathname)
      parsed.search = ''
      parsed.hash = ''
      return parsed.toString().replace(/\/$/, '')
    } catch {
      return stripGitSuffix(trimmed)
    }
  }

  const sshUrlMatch = trimmed.match(/^ssh:\/\/[^@]+@([^/]+)\/(.+)$/i)
  if (sshUrlMatch) {
    const [, host, path] = sshUrlMatch
    return `https://${host}/${stripGitSuffix(path)}`
  }

  const scpStyleMatch = trimmed.match(/^[^@]+@([^:]+):(.+)$/)
  if (scpStyleMatch) {
    const [, host, path] = scpStyleMatch
    return `https://${host}/${stripGitSuffix(path)}`
  }

  return ''
}

export function getGitUserIdentity(repoPath: string): GitUserIdentity | null {
  const localName = readGitConfig(repoPath, '--local', 'user.name')
  const localEmail = readGitConfig(repoPath, '--local', 'user.email')
  const sshKeyPath = getRepoSshKeyPath(repoPath)

  if (!localName && !localEmail && !sshKeyPath) return null

  return {
    name: localName,
    email: localEmail,
    source: 'local',
    ...(sshKeyPath ? { sshKeyPath } : {}),
  }
}

export function getRepoSshKeyPath(repoPath: string): string {
  const sshCommand = readGitConfig(repoPath, '--local', 'core.sshCommand')
  if (!sshCommand) return ''
  const match = sshCommand.match(/(?:^|\s)-i\s+(?:"([^"]+)"|'([^']+)'|(\S+))/)
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim()
}

function formatSshCommandForKeyPath(sshKeyPath: string): string {
  const escaped = sshKeyPath.replaceAll('"', '\\"')
  return `ssh -i "${escaped}" -o IdentitiesOnly=yes`
}

export function setRepoGitIdentity(repoPath: string, name: string, email: string, sshKeyPath?: string): GitIdentityUpdateResponse {
  const trimmedName = name.trim()
  const trimmedEmail = email.trim()
  const normalizedSshKeyPath = sshKeyPath?.trim()
  const clearingUser = !trimmedName && !trimmedEmail

  if (!clearingUser && (!trimmedName || !trimmedEmail)) {
    throw new Error('Git name and email must both be set or both be cleared.')
  }

  if (!validateRepo(repoPath)) {
    throw new Error('No repository is currently open.')
  }

  if (normalizedSshKeyPath) {
    const validation = validateSshPrivateKeyPath(normalizedSshKeyPath)
    if (!validation.valid) {
      throw new Error(validation.message)
    }
  }

  if (clearingUser) {
    unsetGitConfig(repoPath, 'user.name')
    unsetGitConfig(repoPath, 'user.email')
  } else {
    writeGitConfig(repoPath, 'user.name', trimmedName)
    writeGitConfig(repoPath, 'user.email', trimmedEmail)
  }

  if (normalizedSshKeyPath !== undefined) {
    if (normalizedSshKeyPath) {
      writeGitConfig(repoPath, 'core.sshCommand', formatSshCommandForKeyPath(normalizedSshKeyPath))
    } else {
      unsetGitConfig(repoPath, 'core.sshCommand')
    }
  }

  const user = getGitUserIdentity(repoPath)
  /* v8 ignore next 3 -- if local writes succeed, git must be able to read them back unless clearing */
  if (!user && !clearingUser && normalizedSshKeyPath !== '') {
    throw new Error('GitLocal could not read the updated repository identity.')
  }

  return {
    ok: true,
    message: user ? 'Repository git identity updated.' : 'Repository git identity cleared.',
    user,
  }
}

export function getGitRemoteContext(repoPath: string): RepoRemoteContext | null {
  const remotes = getConfiguredRemotes(repoPath)
  if (remotes.length === 0) return null

  const currentBranch = getCurrentBranch(repoPath)
  const upstreamRemote = currentBranch && currentBranch !== 'HEAD'
    ? readGitConfig(repoPath, '--local', `branch.${currentBranch}.remote`)
    : ''

  const selectedRemote =
    (upstreamRemote && remotes.includes(upstreamRemote) ? upstreamRemote : '')
    || (remotes.includes('origin') ? 'origin' : '')
    || remotes[0]

  if (!selectedRemote) return null

  const selectionReason =
    selectedRemote === upstreamRemote
      ? 'upstream'
      : selectedRemote === 'origin'
        ? 'origin'
        : 'first-configured'

  const fetchUrl = readGitConfig(repoPath, '--local', `remote.${selectedRemote}.url`)
  if (!fetchUrl) return null

  return {
    name: selectedRemote,
    fetchUrl,
    webUrl: convertGitRemoteToWebUrl(fetchUrl),
    selectionReason,
  }
}

export function getGitContext(repoPath: string): GitContext {
  return {
    user: getGitUserIdentity(repoPath),
    remote: getGitRemoteContext(repoPath),
  }
}
