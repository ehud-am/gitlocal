import { basename } from 'node:path'
import { readdirSync } from 'node:fs'
import type {
  Branch,
  RepoInfo,
} from '../types.js'
import { getCurrentBranch, hasCommits, isWorkingTreeBranch, runGitCapture } from './git-run.js'
import { classifyLocalPath, normalizeRepoRelativePath } from './paths.js'
import { getAppVersion } from './version.js'
import { listWorkingTreeDirectoryEntries } from './working-tree.js'

// Deliberately does not catch readdirSync failures here (see listWorkingTreeDirectoryEntries):
// this feeds RepoInfo.rootEntryCount for the non-git path, and swallowing a real read failure
// to an empty/zero result would make it indistinguishable from a genuinely empty folder — the
// exact "empty content on startup" bug. Let it propagate to the global onError handler instead.
export function getBrowseableRootEntryCount(repoPath: string): number {
  return listWorkingTreeDirectoryEntries(repoPath)
    .filter((entry) => !entry.name.startsWith('.'))
    .length
}

// Unlike getBrowseableRootEntryCount above, returning 0 on failure here is intentionally safe:
// this is only reached after other git operations (spawnGit, hasCommits) already implicitly
// proved the path is accessible, making a readdirSync failure here a genuinely rare, near-
// untestable edge case — not a template to copy for the non-git/general path.
function getFastBrowseableRootEntryCount(repoPath: string): number {
  try {
    return readdirSync(repoPath, { withFileTypes: true })
      .filter((entry) => entry.name !== '.git' && !entry.name.startsWith('.'))
      .length
  } catch {
    /* v8 ignore next -- directory readability can change between classification and counting */
    return 0
  }
}

export function getInfo(repoPath: string): RepoInfo {
  const version = getAppVersion()
  if (!repoPath) {
    return {
      name: '',
      path: '',
      currentBranch: '',
      isGitRepo: false,
      pickerMode: true,
      version,
      hasCommits: false,
      rootEntryCount: 0,
      gitContext: null,
    }
  }
  const classification = classifyLocalPath(repoPath)
  const isGitRepo = classification.gitState === 'repository-root'
  if (!isGitRepo) {
    return {
      name: basename(classification.canonicalPath),
      path: classification.canonicalPath,
      currentBranch: '',
      isGitRepo: false,
      pickerMode: false,
      version,
      hasCommits: false,
      rootEntryCount: getBrowseableRootEntryCount(classification.canonicalPath),
      gitContext: null,
    }
  }
  return {
    name: basename(classification.canonicalPath),
    path: classification.canonicalPath,
    currentBranch: getCurrentBranch(classification.canonicalPath),
    isGitRepo: true,
    pickerMode: false,
    version,
    hasCommits: hasCommits(classification.canonicalPath),
    rootEntryCount: getFastBrowseableRootEntryCount(classification.canonicalPath),
    gitContext: null,
  }
}

export function getBranches(repoPath: string): Branch[] {
  const currentBranch = getCurrentBranch(repoPath)
  const localResult = runGitCapture(repoPath, 'for-each-ref', '--format=%(refname:short)%00%(upstream:short)', 'refs/heads')
  const remoteResult = runGitCapture(repoPath, 'for-each-ref', '--format=%(refname:short)', 'refs/remotes')
  if (localResult.status !== 0 && remoteResult.status !== 0) return []

  const branches: Array<Branch & Required<Pick<Branch, 'displayName' | 'scope'>>> = []
  const localNames = new Set<string>()

  for (const raw of localResult.stdout.split('\n').filter(Boolean)) {
    const [name, trackingRef = ''] = raw.split('\0')
    const remoteName = trackingRef.includes('/') ? trackingRef.split('/')[0] : undefined
    localNames.add(name)
    branches.push({
      name,
      displayName: name,
      scope: 'local',
      remoteName,
      trackingRef: trackingRef || undefined,
      hasLocalCheckout: true,
      isCurrent: name === currentBranch,
    })
  }

  for (const raw of remoteResult.stdout.split('\n').filter(Boolean)) {
    const ref = raw.trim()
    if (!ref || ref.endsWith('/HEAD')) continue

    const boundary = ref.indexOf('/')
    if (boundary < 0) continue

    const remoteName = ref.slice(0, boundary)
    const shortName = ref.slice(boundary + 1)
    if (!shortName || localNames.has(shortName)) continue

    branches.push({
      name: shortName,
      displayName: `${shortName} (${remoteName})`,
      scope: 'remote',
      remoteName,
      trackingRef: ref,
      hasLocalCheckout: false,
      isCurrent: false,
    })
  }

  return branches.sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
    if (a.scope !== b.scope) return a.scope === 'local' ? -1 : 1
    return a.displayName.localeCompare(b.displayName)
  })
}

export function findReadme(repoPath: string, branch: string = 'HEAD', folderPath: string = ''): string {
  const normalizedFolder = normalizeRepoRelativePath(folderPath)

  if (isWorkingTreeBranch(repoPath, branch)) {
    const workingTreeReadme = listWorkingTreeDirectoryEntries(repoPath, normalizedFolder)
      .find((entry) => entry.type === 'file' && /^readme(\.\w+)?$/i.test(entry.name))
    if (workingTreeReadme) {
      return workingTreeReadme.path
    }
  }

  const treeish = normalizedFolder ? `${branch}:${normalizedFolder}` : branch
  const result = runGitCapture(repoPath, 'ls-tree', '--name-only', treeish)
  if (result.status !== 0 || !result.stdout) {
    return ''
  }
  const readme = result.stdout
    .split('\n')
    .map((line) => line.trim())
    .find((fileName) => /^readme(\.\w+)?$/i.test(fileName))

  if (!readme) return ''
  return normalizedFolder ? `${normalizedFolder}/${readme}` : readme
}
