import { getCurrentBranchAsync, isWorkingTreeBranch, withGitOutputCache } from '../git/git-run.js'
import { getPathType } from '../git/paths.js'
import { getPathSyncState, buildChangedFileItems, getWorkingTreeSyncSummary, getWorkingTreeRevision, summarizeChangedFiles } from '../git/status.js'
import { nearestExistingRepoPath } from '../git/working-tree.js'
import type { BackgroundChangeNotice, ChangedFilesSummary, SyncStatus } from '../types.js'

export function emptyChangedFilesSummary(): ChangedFilesSummary {
  return {
    total: 0,
    modified: 0,
    added: 0,
    deleted: 0,
    renamed: 0,
    untracked: 0,
    remoteRelevant: 0,
    tracked: 0,
  }
}

function buildActivePathNotice(
  currentPath: string,
  fileStatus: SyncStatus['fileStatus'],
  pathSyncState: SyncStatus['pathSyncState'],
  checkedAt: string,
): BackgroundChangeNotice | undefined {
  if (!currentPath) return undefined
  if (fileStatus === 'deleted') {
    return {
      path: currentPath,
      changeKind: 'deleted',
      detectedAt: checkedAt,
      lastRefreshedAt: checkedAt,
      message: `${currentPath} was deleted outside GitLocal. GitLocal moved to the nearest available folder.`,
      actionLabel: 'View changed files',
    }
  }

  if (fileStatus === 'changed' || pathSyncState === 'local-uncommitted') {
    return {
      path: currentPath,
      changeKind: 'refreshed',
      detectedAt: checkedAt,
      lastRefreshedAt: checkedAt,
      message: `${currentPath} changed outside GitLocal and was refreshed.`,
      actionLabel: 'View changed files',
    }
  }

  return undefined
}

export function getSyncStatus(repoPath: string, branch: string, currentPath: string): SyncStatus {
  const checkedAt = new Date().toISOString()
  if (!repoPath || !isWorkingTreeBranch(repoPath, branch)) {
    const earlyReturnPathType = repoPath ? getPathType(repoPath, currentPath) : currentPath ? 'file' : 'none'
    return {
      branch,
      repoPath,
      workingTreeRevision: branch || 'HEAD',
      treeStatus: 'unchanged',
      fileStatus: 'unchanged',
      currentPath,
      resolvedPath: currentPath,
      currentPathType: earlyReturnPathType,
      resolvedPathType: earlyReturnPathType,
      pathSyncState: 'none',
      trackedChangeCount: 0,
      untrackedChangeCount: 0,
      repoSync: {
        mode: 'unavailable',
        aheadCount: 0,
        behindCount: 0,
        hasUpstream: false,
        upstreamRef: '',
        remoteName: '',
      },
      statusMessage: '',
      checkedAt,
      changedFilesSummary: emptyChangedFilesSummary(),
    }
  }

  const currentPathType = getPathType(repoPath, currentPath)
  const resolvedPath = currentPathType === 'missing'
    ? nearestExistingRepoPath(repoPath, currentPath)
    : currentPath
  const resolvedPathType = getPathType(repoPath, resolvedPath)

  const treeStatus = currentPathType === 'missing' ? 'invalid' : 'unchanged'
  const pathSyncState = currentPathType === 'file' ? getPathSyncState(repoPath, currentPath) : 'none'
  const fileStatus =
    currentPathType === 'missing'
      ? 'deleted'
      : pathSyncState === 'local-uncommitted'
        ? 'changed'
        : 'unchanged'
  const syncSummary = getWorkingTreeSyncSummary(repoPath)
  const changedFilesSummary = summarizeChangedFiles(buildChangedFileItems(repoPath, true))
  const activePathNotice = buildActivePathNotice(currentPath, fileStatus, pathSyncState, checkedAt)
  const statusMessage = activePathNotice?.message ?? ''

  return {
    branch,
    repoPath,
    workingTreeRevision: getWorkingTreeRevision(repoPath),
    treeStatus,
    fileStatus,
    currentPath,
    resolvedPath,
    currentPathType,
    resolvedPathType,
    pathSyncState,
    trackedChangeCount: syncSummary.trackedChangeCount,
    untrackedChangeCount: syncSummary.untrackedChangeCount,
    repoSync: syncSummary.repoSync,
    statusMessage,
    checkedAt,
    activePathNotice,
    changedFilesSummary,
  }
}

// The commands getSyncStatus spends nearly all of its time in. The UI polls sync status every few
// seconds, so these run off the event loop (which also carries terminal I/O); the few cheap
// commands left run synchronously once each.
const SYNC_STATUS_PREFETCH = [
  ['status', '--porcelain=v1', '-z', '-uall'],
  ['ls-files', '-z'],
  ['rev-parse', '--abbrev-ref', 'HEAD'],
  ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'],
]

export async function getSyncStatusAsync(repoPath: string, branch: string | undefined, currentPath: string): Promise<SyncStatus> {
  const currentBranch = await getCurrentBranchAsync(repoPath)
  // Viewing another branch skips the working-tree checks (getSyncStatus returns early), so don't
  // pay for a full `git status` of the working tree on every poll in that case.
  const viewsWorkingTree = !branch || branch === 'HEAD' || branch === currentBranch
  return withGitOutputCache(repoPath, viewsWorkingTree ? SYNC_STATUS_PREFETCH : [], () =>
    getSyncStatus(repoPath, branch ?? currentBranch, currentPath),
  )
}
