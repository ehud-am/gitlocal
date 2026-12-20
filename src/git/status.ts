import { basename, join } from 'node:path'
import { createHash } from 'node:crypto'
import { type Stats, statSync } from 'node:fs'
import type {
  ChangedFileItem,
  ChangedFileState,
  FileSyncState,
  GeneratedLocalState,
  RepoSyncState,
  RepositoryStatusSummary,
  RepositoryStatusTone,
  TreeNode,
} from '../types.js'
import { getCurrentBranch, hasCommits, runGitCapture } from './git-run.js'
import { getPathType, normalizeRepoRelativePath, resolveRepoPath, uniqueNormalizedPaths, validateRepo } from './paths.js'
import { getIgnoredPathSet, isIgnoredPath } from './working-tree.js'

interface WorkingTreeChangeSummary {
  trackedPaths: string[]
  untrackedPaths: string[]
}

interface FileSyncAnalysis {
  changes: WorkingTreeChangeSummary
  repoSync: RepoSyncState
  localCommittedPaths: Set<string>
  remoteCommittedPaths: Set<string>
}

// Every path in the index, verbatim. `-z` matters: without it git C-quotes any path with non-ASCII
// or special characters ("caf\303\251.md"), which then never matches the raw paths `git status -z`
// reports.
function listIndexedPaths(repoPath: string): string[] {
  const result = runGitCapture(repoPath, 'ls-files', '-z')
  if (result.status !== 0) return []
  return result.stdout.split('\0').filter(Boolean)
}

function statTrackedFile(repoPath: string, filePath: string): Stats | null {
  try {
    const stats = statSync(resolveRepoPath(repoPath, filePath))
    return stats.isDirectory() ? null : stats
  } catch {
    return null
  }
}

export function getTrackedWorkingTreeFiles(repoPath: string): string[] {
  return listIndexedPaths(repoPath)
    .filter((filePath) => statTrackedFile(repoPath, filePath) !== null)
    .sort()
}

export function getTrackedPathType(repoPath: string, filePath: string, trackedFiles?: string[]): 'file' | 'dir' | 'missing' | 'none' {
  if (!filePath) return 'none'

  const files = trackedFiles ?? getTrackedWorkingTreeFiles(repoPath)
  if (files.includes(filePath)) return 'file'
  return files.some((candidate) => candidate.startsWith(`${filePath}/`)) ? 'dir' : 'missing'
}

export function getWorkingTreeRevision(repoPath: string): string {
  const hash = createHash('sha1')
  hash.update(getCurrentBranch(repoPath))

  // One stat per tracked file: this runs on every sync-status poll, on the event loop that also
  // carries terminal I/O.
  for (const relPath of listIndexedPaths(repoPath).sort()) {
    const stats = statTrackedFile(repoPath, relPath)
    if (!stats) continue
    hash.update(relPath)
    hash.update(String(stats.size))
    hash.update(String(stats.mtimeMs))
  }

  const changes = getWorkingTreeChanges(repoPath)
  hash.update(changes.trackedPaths.join('\0'))
  hash.update(changes.untrackedPaths.join('\0'))

  return hash.digest('hex')
}

export function getWorkingTreeChanges(repoPath: string): WorkingTreeChangeSummary {
  // Shares getWorkingTreeChangeDetails's NUL-delimited (`-z`) git status parsing rather than
  // its own newline/`' -> '`-splitting logic — the latter mis-parses a renamed, non-ASCII, or
  // quote-containing filename the same way getWorkingTreeChangeDetails used to before that was
  // fixed, silently corrupting this function's contribution to getWorkingTreeRevision's cache
  // key for any such filename.
  const trackedPaths: string[] = []
  const untrackedPaths: string[] = []

  for (const change of getWorkingTreeChangeDetails(repoPath)) {
    if (change.changeState === 'untracked') {
      untrackedPaths.push(change.path)
    } else {
      trackedPaths.push(change.path)
    }
  }

  return {
    trackedPaths: uniqueNormalizedPaths(trackedPaths),
    untrackedPaths: uniqueNormalizedPaths(untrackedPaths),
  }
}

function getCurrentUpstreamRef(repoPath: string): string {
  const result = runGitCapture(repoPath, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}')
  return result.status === 0 ? result.stdout.trim() : ''
}

export function getRepoSyncState(repoPath: string): RepoSyncState {
  if (!validateRepo(repoPath)) {
    return {
      mode: 'unavailable',
      aheadCount: 0,
      behindCount: 0,
      hasUpstream: false,
      upstreamRef: '',
      remoteName: '',
    }
  }

  const upstreamRef = getCurrentUpstreamRef(repoPath)
  if (!upstreamRef) {
    return {
      mode: 'local-only',
      aheadCount: 0,
      behindCount: 0,
      hasUpstream: false,
      upstreamRef: '',
      remoteName: '',
    }
  }

  const remoteName = upstreamRef.includes('/') ? upstreamRef.split('/')[0] : ''
  const counts = runGitCapture(repoPath, 'rev-list', '--left-right', '--count', `HEAD...${upstreamRef}`)
  if (counts.status !== 0) {
    return {
      mode: 'unavailable',
      aheadCount: 0,
      behindCount: 0,
      hasUpstream: true,
      upstreamRef,
      remoteName,
    }
  }

  const [aheadRaw = '0', behindRaw = '0'] = counts.stdout.trim().split(/\s+/)
  const aheadCount = Number.parseInt(aheadRaw, 10) || 0
  const behindCount = Number.parseInt(behindRaw, 10) || 0
  const mode: RepoSyncState['mode'] =
    aheadCount > 0 && behindCount > 0
      ? 'diverged'
      : aheadCount > 0
        ? 'ahead'
        : behindCount > 0
          ? 'behind'
          : 'up-to-date'

  return {
    mode,
    aheadCount,
    behindCount,
    hasUpstream: true,
    upstreamRef,
    remoteName,
  }
}

function listChangedPathsBetween(repoPath: string, fromRef: string, toRef: string): string[] {
  const result = runGitCapture(repoPath, 'log', '--format=', '--name-only', `${fromRef}..${toRef}`)
  if (result.status !== 0 || !result.stdout) return []
  return uniqueNormalizedPaths(result.stdout.split('\n'))
}

function buildFileSyncAnalysis(repoPath: string): FileSyncAnalysis {
  const changes = getWorkingTreeChanges(repoPath)
  const repoSync = getRepoSyncState(repoPath)
  const localCommittedPaths = repoSync.hasUpstream
    ? new Set(listChangedPathsBetween(repoPath, repoSync.upstreamRef, 'HEAD'))
    : new Set<string>()
  const remoteCommittedPaths = repoSync.hasUpstream
    ? new Set(listChangedPathsBetween(repoPath, 'HEAD', repoSync.upstreamRef))
    : new Set<string>()

  return {
    changes,
    repoSync,
    localCommittedPaths,
    remoteCommittedPaths,
  }
}

function classifyFileSyncState(path: string, analysis: FileSyncAnalysis): FileSyncState {
  const normalizedPath = normalizeRepoRelativePath(path)
  if (
    analysis.changes.trackedPaths.includes(normalizedPath)
    || analysis.changes.untrackedPaths.includes(normalizedPath)
  ) {
    return 'local-uncommitted'
  }

  const localCommitted = analysis.localCommittedPaths.has(normalizedPath)
  const remoteCommitted = analysis.remoteCommittedPaths.has(normalizedPath)

  if (localCommitted && remoteCommitted) return 'diverged'
  if (localCommitted) return 'local-committed'
  if (remoteCommitted) return 'remote-committed'
  return 'clean'
}

export function applyFileSyncStates(repoPath: string, nodes: TreeNode[]): TreeNode[] {
  const analysis = buildFileSyncAnalysis(repoPath)
  return nodes.map((node) =>
    node.type === 'file'
      ? {
          ...node,
          syncState: classifyFileSyncState(node.path, analysis),
        }
      : node,
  )
}

export function getPathSyncState(repoPath: string, path: string): FileSyncState | 'none' {
  const normalizedPath = normalizeRepoRelativePath(path)
  if (!normalizedPath || getPathType(repoPath, normalizedPath) !== 'file') return 'none'
  return classifyFileSyncState(normalizedPath, buildFileSyncAnalysis(repoPath))
}

export function getWorkingTreeSyncSummary(repoPath: string): {
  trackedChangeCount: number
  untrackedChangeCount: number
  repoSync: RepoSyncState
} {
  const analysis = buildFileSyncAnalysis(repoPath)
  return {
    trackedChangeCount: analysis.changes.trackedPaths.length,
    untrackedChangeCount: analysis.changes.untrackedPaths.length,
    repoSync: analysis.repoSync,
  }
}

function isLikelyGeneratedPath(path: string): boolean {
  const normalized = normalizeRepoRelativePath(path)
  return /(^|\/)(node_modules|dist|build|coverage|\.vite|\.next|\.turbo|target|DerivedData)(\/|$)/.test(normalized)
}

function isTrackedRepoPath(repoPath: string, filePath: string, trackedFiles?: string[]): boolean {
  const normalized = normalizeRepoRelativePath(filePath)
  if (!normalized) return false
  if (trackedFiles) return trackedFiles.includes(normalized)
  const result = runGitCapture(repoPath, 'ls-files', '--error-unmatch', normalized)
  return result.status === 0
}

export function classifyGeneratedLocalState(repoPath: string, filePath: string, trackedFiles?: string[]): GeneratedLocalState {
  const normalized = normalizeRepoRelativePath(filePath)
  if (!normalized || !validateRepo(repoPath)) return 'unknown'
  if (isTrackedRepoPath(repoPath, normalized, trackedFiles)) return 'tracked'
  const trackedType = getTrackedPathType(repoPath, normalized, trackedFiles)
  if (trackedType !== 'missing') return 'tracked'
  if (isIgnoredPath(repoPath, normalized)) return isLikelyGeneratedPath(normalized) ? 'generated' : 'ignored'
  return getPathType(repoPath, normalized) === 'missing' ? 'unknown' : 'local-only'
}

function parsePorcelainChangeState(
  record: string,
  sourcePath = '',
): { path: string; sourcePath: string; changeState: ChangedFileState } {
  const [indexStatus, worktreeStatus] = record
  const path = normalizeRepoRelativePath(record.slice(3))

  if (record.startsWith('?? ')) {
    return { path, sourcePath: '', changeState: 'untracked' }
  }

  if (indexStatus === 'R' || worktreeStatus === 'R') {
    return {
      path,
      sourcePath: normalizeRepoRelativePath(sourcePath),
      changeState: 'renamed',
    }
  }

  if (indexStatus === 'D' || worktreeStatus === 'D') {
    return { path, sourcePath: '', changeState: 'deleted' }
  }

  if (indexStatus === 'A' || worktreeStatus === 'A') {
    return { path, sourcePath: '', changeState: 'added' }
  }

  return { path, sourcePath: '', changeState: 'modified' }
}

function getWorkingTreeChangeDetails(repoPath: string): Array<{
  path: string
  sourcePath: string
  changeState: ChangedFileState
}> {
  const result = runGitCapture(repoPath, 'status', '--porcelain=v1', '-z', '-uall')
  if (result.status !== 0 || !result.stdout) return []
  const records = result.stdout.split('\0')
  const changes: Array<{ path: string; sourcePath: string; changeState: ChangedFileState }> = []

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    if (!record) continue
    const renamedOrCopied = record[0] === 'R' || record[1] === 'R' || record[0] === 'C' || record[1] === 'C'
    const sourcePath = renamedOrCopied ? records[++index] ?? '' : ''
    const entry = parsePorcelainChangeState(record, sourcePath)
    if (entry.path) changes.push(entry)
  }

  return changes
}

function mapPathTypeForReview(pathType: ReturnType<typeof getPathType>): ChangedFileItem['type'] {
  if (pathType === 'file') return 'file'
  if (pathType === 'dir') return 'folder'
  if (pathType === 'missing') return 'missing'
  /* v8 ignore next -- changed-file items are always concrete paths from git status */
  return 'unknown'
}

function describeChangedFile(changeState: ChangedFileState, generatedLocalState: GeneratedLocalState): string {
  if (changeState === 'deleted') return 'Deleted locally'
  if (changeState === 'added') return 'Added locally'
  if (changeState === 'renamed') return 'Renamed locally'
  if (changeState === 'untracked') return generatedLocalState === 'generated' ? 'Generated local file' : 'Local-only file'
  return 'Modified locally'
}

// Same result as classifyGeneratedLocalState for every entry of a `git status` listing, with one
// `git ls-files` and one batched `git check-ignore` for the whole listing. Calling
// classifyGeneratedLocalState per entry spawned `ls-files` twice and stat'ed every tracked file for
// each changed path, which took seconds on an ordinary repository with a few dozen local changes.
function classifyChangedEntries(
  repoPath: string,
  entries: Array<{ path: string; changeState: ChangedFileState }>,
): Map<string, GeneratedLocalState> {
  const paths = entries.map((entry) => entry.path)
  const states = new Map<string, GeneratedLocalState>()
  if (!validateRepo(repoPath)) {
    for (const path of paths) states.set(path, 'unknown')
    return states
  }

  // `ls-files --error-unmatch <path>` (what classifyGeneratedLocalState asks) matches an indexed
  // file or any directory holding one, so both the entries and their ancestors count as tracked.
  const indexed = new Set<string>()
  for (const line of listIndexedPaths(repoPath)) {
    const entry = normalizeRepoRelativePath(line)
    for (let boundary = entry.length; boundary > 0; boundary = entry.lastIndexOf('/', boundary - 1)) {
      const prefix = entry.slice(0, boundary)
      if (indexed.has(prefix)) break
      indexed.add(prefix)
    }
  }

  // git status never lists ignored untracked files, so only paths it reports for another reason
  // (a staged deletion of a file that is still on disk, say) can be ignored; for everything else
  // the check-ignore spawn would be wasted.
  const ignoreCandidates = entries
    .filter((entry) => entry.changeState !== 'untracked' && !indexed.has(normalizeRepoRelativePath(entry.path)))
    .map((entry) => entry.path)
  const ignored = getIgnoredPathSet(repoPath, ignoreCandidates)
  for (const path of paths) {
    const normalized = normalizeRepoRelativePath(path)
    if (!normalized) states.set(path, 'unknown')
    else if (indexed.has(normalized)) states.set(path, 'tracked')
    else if (ignored.has(normalized)) states.set(path, isLikelyGeneratedPath(normalized) ? 'generated' : 'ignored')
    else states.set(path, getPathType(repoPath, normalized) === 'missing' ? 'unknown' : 'local-only')
  }
  return states
}

export function buildChangedFileItems(repoPath: string, includeGeneratedLocal = false): ChangedFileItem[] {
  const changes = getWorkingTreeChangeDetails(repoPath)
  const generatedLocalStates = classifyChangedEntries(repoPath, changes)
  return changes
    .map((entry) => {
      const generatedLocalState = generatedLocalStates.get(entry.path) ?? 'unknown'
      const pathType = getPathType(repoPath, entry.path)
      const canOpen = pathType === 'file' || pathType === 'dir'
      return {
        path: entry.path,
        name: basename(entry.path),
        type: mapPathTypeForReview(pathType),
        changeState: entry.changeState,
        generatedLocalState,
        sourcePath: entry.sourcePath,
        canOpen,
        reviewHint: canOpen
          ? describeChangedFile(entry.changeState, generatedLocalState)
          : 'This path no longer exists. Open its parent folder to review context.',
      } satisfies ChangedFileItem
    })
    .filter((item) => includeGeneratedLocal || item.generatedLocalState === 'tracked' || item.changeState === 'untracked')
    .sort((left, right) => left.path.localeCompare(right.path))
}

export function summarizeChangedFiles(items: ChangedFileItem[]): {
  total: number
  modified: number
  added: number
  deleted: number
  renamed: number
  untracked: number
  remoteRelevant: number
  tracked: number
} {
  const count = (state: ChangedFileState): number => items.filter((item) => item.changeState === state).length
  return {
    total: items.length,
    modified: count('modified'),
    added: count('added'),
    deleted: count('deleted'),
    renamed: count('renamed'),
    untracked: count('untracked'),
    remoteRelevant: items.filter((item) => item.changeState === 'local-committed' || item.changeState === 'remote-committed' || item.changeState === 'diverged').length,
    tracked: items.filter((item) => item.generatedLocalState === 'tracked').length,
  }
}

function toneForRepoSync(repoSync: RepoSyncState, localChangeCount: number): RepositoryStatusTone {
  if (repoSync.mode === 'diverged' || repoSync.mode === 'unavailable') return 'warning'
  if (repoSync.mode === 'behind') return 'warning'
  if (repoSync.mode === 'ahead' || localChangeCount > 0) return 'info'
  return 'neutral'
}

function describeRemoteSync(repoSync: RepoSyncState, branchLabel: string): string {
  if (repoSync.mode === 'local-only') return `${branchLabel} has no upstream remote configured.`
  if (repoSync.mode === 'unavailable') return `${branchLabel} remote status is unavailable locally.`
  if (repoSync.mode === 'ahead') return `${branchLabel} is ${repoSync.aheadCount} commit${repoSync.aheadCount === 1 ? '' : 's'} ahead of ${repoSync.upstreamRef}.`
  if (repoSync.mode === 'behind') return `${branchLabel} is ${repoSync.behindCount} commit${repoSync.behindCount === 1 ? '' : 's'} behind ${repoSync.upstreamRef}.`
  if (repoSync.mode === 'diverged') return `${branchLabel} and ${repoSync.upstreamRef} both have commits to review.`
  return `${branchLabel} is up to date with ${repoSync.upstreamRef || repoSync.remoteName || 'its remote'}.`
}

export function buildRepositoryStatusSummary(repoPath: string, branch = ''): RepositoryStatusSummary {
  const repoName = basename(repoPath) || 'Repository'
  const branchLabel = branch || getCurrentBranch(repoPath) || 'current branch'
  const syncSummary = getWorkingTreeSyncSummary(repoPath)
  const localChangeCount = syncSummary.trackedChangeCount + syncSummary.untrackedChangeCount
  const hasHistory = hasCommits(repoPath)
  const remoteDescription = describeRemoteSync(syncSummary.repoSync, branchLabel)
  const localDescription = !hasHistory
    ? ' It has no commits yet.'
    : localChangeCount > 0
    ? ` It has ${localChangeCount} local ${localChangeCount === 1 ? 'change' : 'changes'} to review.`
    : ' It has no local changes.'

  return {
    repoName,
    branchLabel,
    remoteLabel: syncSummary.repoSync.remoteName || (syncSummary.repoSync.hasUpstream ? syncSummary.repoSync.upstreamRef : 'Local only'),
    syncState: syncSummary.repoSync.mode,
    syncDescription: `${remoteDescription}${localDescription}`,
    localChangeCount,
    untrackedChangeCount: syncSummary.untrackedChangeCount,
    statusTone: toneForRepoSync(syncSummary.repoSync, localChangeCount),
    detailBadges: [
      { label: syncSummary.repoSync.mode, tone: toneForRepoSync(syncSummary.repoSync, localChangeCount) },
      ...(localChangeCount > 0 ? [{ label: `${localChangeCount} local changes`, tone: 'info' as const }] : []),
    ],
  }
}
