import { resolve } from 'node:path'
import type {
  Branch,
  BranchSwitchRequest,
  BranchSwitchResponse,
} from '../types.js'
import { getCurrentBranch, hasCommits, runGitCapture, spawnGit } from './git-run.js'
import { getBranches } from './info.js'
import { validateRepo } from './paths.js'
import { getWorkingTreeChanges } from './status.js'

interface GitWorktreeEntry {
  path: string
  branchRef: string
}

function resolveBranchSelection(repoPath: string, target: string): {
  localName: string
  checkoutRef: string
  trackingRef?: string
  createTrackingBranch: boolean
} {
  const normalizedTarget = target.trim()
  const match = getBranches(repoPath).find((branch) =>
    branch.name === normalizedTarget
    || branch.trackingRef === normalizedTarget
    || branch.displayName === normalizedTarget,
  )

  if (!match) {
    return {
      localName: normalizedTarget,
      checkoutRef: normalizedTarget,
      createTrackingBranch: false,
    }
  }

  if (match.scope === 'remote' && match.trackingRef) {
    return {
      localName: match.name,
      checkoutRef: match.trackingRef,
      trackingRef: match.trackingRef,
      createTrackingBranch: true,
    }
  }

  return {
    localName: match.name,
    checkoutRef: match.name,
    trackingRef: match.trackingRef,
    createTrackingBranch: false,
  }
}

function getGitWorktreeEntries(repoPath: string): GitWorktreeEntry[] {
  const result = runGitCapture(repoPath, 'worktree', 'list', '--porcelain')
  if (result.status !== 0 || !result.stdout) return []

  const entries: GitWorktreeEntry[] = []
  let currentPath = ''
  let currentBranchRef = ''

  for (const line of result.stdout.split('\n')) {
    if (!line.trim()) {
      if (currentPath) {
        entries.push({
          path: currentPath,
          branchRef: currentBranchRef,
        })
      }
      currentPath = ''
      currentBranchRef = ''
      continue
    }

    if (line.startsWith('worktree ')) {
      currentPath = line.slice('worktree '.length).trim()
      continue
    }

    if (line.startsWith('branch ')) {
      currentBranchRef = line.slice('branch '.length).trim()
    }
  }

  /* v8 ignore next 6 -- git worktree porcelain normally terminates entries with a blank line */
  if (currentPath) {
    entries.push({
      path: currentPath,
      branchRef: currentBranchRef,
    })
  }

  return entries
}

function getOtherWorktreePathForBranch(repoPath: string, branchName: string): string {
  const targetBranchRef = `refs/heads/${branchName}`
  const currentWorktreePath = resolve(repoPath)

  return getGitWorktreeEntries(repoPath)
    .find((entry) => entry.branchRef === targetBranchRef && resolve(entry.path) !== currentWorktreePath)
    ?.path ?? ''
}

function formatBranchInUseByWorktreeMessage(branchName: string, worktreePath: string): string {
  return `Branch ${branchName} is already checked out in another worktree at ${worktreePath}. Switch there or choose a different branch.`
}

function parseWorktreeInUseErrorPath(message: string): string {
  const match = message.match(/already used by worktree at '([^']+)'/)
  return match?.[1]?.trim() ?? ''
}

function discardTrackedChanges(repoPath: string): void {
  if (!hasCommits(repoPath)) return
  spawnGit(repoPath, 'reset', '--hard', 'HEAD')
}

function performBranchCheckout(
  repoPath: string,
  target: ReturnType<typeof resolveBranchSelection>,
): { currentBranch: string; createdTrackingBranch?: string } {
  if (target.createTrackingBranch && target.trackingRef) {
    spawnGit(repoPath, 'checkout', '-b', target.localName, '--track', target.trackingRef)
    return {
      currentBranch: target.localName,
      createdTrackingBranch: target.localName,
    }
  }

  spawnGit(repoPath, 'checkout', target.checkoutRef)
  return {
    currentBranch: getCurrentBranch(repoPath),
  }
}

export function switchBranch(repoPath: string, request: BranchSwitchRequest): BranchSwitchResponse {
  if (!validateRepo(repoPath)) {
    return {
      ok: false,
      status: 'blocked',
      message: 'No git repository is currently open.',
    }
  }

  const targetName = request.target.trim()
  if (!targetName) {
    return {
      ok: false,
      status: 'blocked',
      message: 'Select a branch before switching.',
    }
  }

  if (request.resolution === 'cancel') {
    return {
      ok: false,
      status: 'cancelled',
      message: 'Branch switch canceled.',
      currentBranch: getCurrentBranch(repoPath),
    }
  }

  const target = resolveBranchSelection(repoPath, targetName)
  const currentBranch = getCurrentBranch(repoPath)
  if (!target.createTrackingBranch && target.localName === currentBranch) {
    return {
      ok: true,
      status: 'switched',
      message: `Already on ${currentBranch}.`,
      currentBranch,
    }
  }

  const otherWorktreePath = getOtherWorktreePathForBranch(repoPath, target.localName)
  if (otherWorktreePath) {
    return {
      ok: false,
      status: 'blocked',
      message: formatBranchInUseByWorktreeMessage(target.localName, otherWorktreePath),
      currentBranch,
    }
  }

  const changes = getWorkingTreeChanges(repoPath)
  const summary: Pick<BranchSwitchResponse, 'trackedChangeCount' | 'untrackedChangeCount' | 'blockingPaths' | 'suggestedCommitMessage'> = {
    trackedChangeCount: changes.trackedPaths.length,
    untrackedChangeCount: changes.untrackedPaths.length,
    blockingPaths: changes.trackedPaths,
    suggestedCommitMessage: `WIP before switching to ${target.localName}`,
  }

  if (request.resolution === 'preview' && changes.trackedPaths.length > 0) {
    return {
      ok: false,
      status: 'confirmation-required',
      message: 'This branch switch needs confirmation because your working tree has uncommitted changes.',
      currentBranch,
      ...summary,
    }
  }

  try {
    if (request.resolution === 'commit') {
      const commitMessage = request.commitMessage?.trim()
      if (!commitMessage) {
        return {
          ok: false,
          status: 'blocked',
          message: 'Enter a commit message before switching branches.',
          currentBranch,
          ...summary,
        }
      }

      spawnGit(repoPath, 'add', '-A')
      spawnGit(repoPath, 'commit', '-m', commitMessage)
    }

    if (request.resolution === 'discard') {
      discardTrackedChanges(repoPath)
    }

    const checkout = performBranchCheckout(repoPath, target)
    return {
      ok: true,
      status: 'switched',
      message: `Switched to ${checkout.currentBranch}.`,
      currentBranch: checkout.currentBranch,
      createdTrackingBranch: checkout.createdTrackingBranch,
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Branch switch failed.'
    const worktreeInUsePath = parseWorktreeInUseErrorPath(errorMessage)
    return {
      ok: false,
      status: worktreeInUsePath ? 'blocked' : 'failed',
      message: worktreeInUsePath
        ? formatBranchInUseByWorktreeMessage(target.localName, worktreeInUsePath)
        : errorMessage,
      currentBranch,
      ...summary,
    }
  }
}
