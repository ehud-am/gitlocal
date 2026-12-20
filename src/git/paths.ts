import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { existsSync, realpathSync, statSync } from 'node:fs'
import type {
  LocalPathClassification,
  LocalGitState,
  ViewerPathType,
} from '../types.js'
import { getCurrentBranch, spawnGit } from './git-run.js'

export function uniqueNormalizedPaths(paths: string[]): string[] {
  return [...new Set(paths.map((path) => normalizeRepoRelativePath(path)).filter(Boolean))]
}

function normalizePlatformPath(path: string): string {
  return resolve(path)
}

// Deliberately unguarded: a realpathSync failure here must propagate to the global onError
// handler (src/server.ts) so classifyLocalPath's many callers (getInfo, treeHandler, etc.) see
// a real failure rather than a classification that silently substitutes a fallback path.
// realpathSync.native also returns the on-disk letter case on case-insensitive file systems
// (macOS, Windows). `git rev-parse --show-toplevel` reports that case too, so a typed path in
// another case (~/projects/app for ~/Projects/app) still compares equal to its repository root.
function canonicalizeExistingPath(path: string): string {
  return normalizePlatformPath(realpathSync.native(path))
}

function getContainingGitRoot(existingPath: string, isFile: boolean): string {
  const cwd = isFile ? dirname(existingPath) : existingPath
  try {
    const rootPath = spawnGit(cwd, 'rev-parse', '--show-toplevel')
    return rootPath ? canonicalizeExistingPath(rootPath) : ''
  } catch {
    return ''
  }
}

function isSamePath(left: string, right: string): boolean {
  return normalizePlatformPath(left) === normalizePlatformPath(right)
}

function isPathDescendant(parentPath: string, childPath: string): boolean {
  const rel = relative(parentPath, childPath)
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel)
}

export function classifyLocalPath(inputPath: string): LocalPathClassification {
  const requestedPath = inputPath ? resolve(inputPath) : ''
  if (!requestedPath || !existsSync(requestedPath)) {
    return {
      inputPath,
      canonicalPath: requestedPath,
      exists: false,
      pathType: 'missing',
      gitState: 'outside-repository',
      openMode: 'blocked',
      message: requestedPath ? `Path does not exist: ${requestedPath}` : 'path is required',
    }
  }

  const stats = statSync(requestedPath)
  const pathType: LocalPathClassification['pathType'] =
    stats.isFile() ? 'file' : stats.isDirectory() ? 'directory' : 'unsupported'
  const canonicalPath = canonicalizeExistingPath(requestedPath)

  if (pathType === 'unsupported') {
    return {
      inputPath,
      canonicalPath,
      exists: true,
      pathType,
      gitState: 'outside-repository',
      openMode: 'blocked',
      message: `Not a folder or file: ${inputPath}`,
    }
  }

  const repositoryRootPath = getContainingGitRoot(canonicalPath, pathType === 'file')
  const gitState: LocalPathClassification['gitState'] = repositoryRootPath
    ? isSamePath(repositoryRootPath, canonicalPath)
      ? 'repository-root'
      : isPathDescendant(repositoryRootPath, canonicalPath)
        ? 'inside-repository'
        : 'outside-repository'
    : 'outside-repository'

  const openMode: LocalPathClassification['openMode'] =
    pathType === 'file'
      ? 'file'
      : gitState === 'repository-root'
        ? 'repository'
        : 'folder'

  return {
    inputPath,
    canonicalPath,
    exists: true,
    pathType,
    gitState,
    openMode,
    ...(repositoryRootPath ? { repositoryRootPath } : {}),
  }
}

export interface DirectOpenTarget {
  rootPath: string
  selectedPath: string
  selectedPathType: ViewerPathType
  isGitRepo: boolean
}

// The single rule for turning a directly-opened file's canonical path into a file-tree root
// and a selection relative to that root: a file inside a git repository roots at the
// repository and selects the file's path relative to it; a file outside any repository roots
// at the file's own containing folder and selects just its name. Used by both the native
// "open with" startup path and the runtime "open this file" API, so this determination is
// made in exactly one place instead of two independently-computed copies of the same rule.
export function resolveDirectOpenTarget(canonicalFilePath: string, repositoryRootPath?: string): DirectOpenTarget {
  const rootPath = repositoryRootPath ?? dirname(canonicalFilePath)
  const selectedPath = repositoryRootPath
    ? relative(rootPath, canonicalFilePath).split('\\').join('/')
    : basename(canonicalFilePath)
  return {
    rootPath,
    selectedPath,
    selectedPathType: 'file',
    isGitRepo: Boolean(repositoryRootPath),
  }
}

export interface DirectoryOpenTarget {
  rootPath: string
  selectedPath: string
  selectedPathType: ViewerPathType
}

// The rule for a directly-opened folder: a folder inside a git repository opens the repository
// (so branch, sync and change state apply) with that folder selected; any other folder is its
// own root. Shared by startup, the open API, and the parent-folder walk.
export function resolveDirectoryOpenTarget(canonicalDirPath: string, gitState: LocalGitState, repositoryRootPath?: string): DirectoryOpenTarget {
  if (repositoryRootPath && gitState === 'inside-repository') {
    return {
      rootPath: repositoryRootPath,
      selectedPath: relative(repositoryRootPath, canonicalDirPath).split('\\').join('/'),
      selectedPathType: 'dir',
    }
  }
  return {
    rootPath: gitState === 'repository-root' && repositoryRootPath ? repositoryRootPath : canonicalDirPath,
    selectedPath: '',
    selectedPathType: 'none',
  }
}

export function validateRepo(repoPath: string): boolean {
  return classifyLocalPath(repoPath).gitState === 'repository-root'
}

// Handlers resolve a request branch the same way everywhere: honor an explicit branch for a
// real repo, otherwise fall back to the current branch, and treat non-repos as branch-less.
export function resolveCurrentBranch(repoPath: string, requestedBranch?: string | null): string {
  return validateRepo(repoPath) ? requestedBranch ?? getCurrentBranch(repoPath) : ''
}

export function resolveRepoPath(repoPath: string, filePath: string): string {
  return resolve(repoPath, filePath)
}

export function normalizeRepoRelativePath(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/').trim()
  if (!normalized) return ''
  return normalized.replace(/^\.?\//, '').replace(/\/+/g, '/')
}

export function isPathInsideRepo(repoPath: string, filePath: string): boolean {
  const normalized = normalizeRepoRelativePath(filePath)
  if (!normalized) return false
  const resolvedPath = resolveRepoPath(repoPath, normalized)
  const rel = relative(repoPath, resolvedPath)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

export function resolveSafeRepoPath(repoPath: string, filePath: string): string | null {
  if (!filePath) return repoPath
  if (!isPathInsideRepo(repoPath, filePath)) return null

  const fullPath = resolveRepoPath(repoPath, normalizeRepoRelativePath(filePath))
  let existingAncestor = fullPath
  while (!existsSync(existingAncestor)) {
    const parent = dirname(existingAncestor)
    if (parent === existingAncestor) return null
    existingAncestor = parent
  }

  try {
    const canonicalRepoPath = realpathSync(repoPath)
    const canonicalAncestor = realpathSync(existingAncestor)
    const ancestorRelativePath = relative(canonicalRepoPath, canonicalAncestor)
    if (ancestorRelativePath.startsWith('..') || isAbsolute(ancestorRelativePath)) return null
  } catch {
    return null
  }

  return fullPath
}

// A cheaper resolution for read-only path classification: keeps resolveSafeRepoPath's lexical
// `../`-escape guard (isPathInsideRepo, pure string comparison) but skips its per-segment
// existsSync-walk + realpathSync symlink-escape re-check — the check that actually matters for
// write operations (see writeWorkingTreeTextFile/createWorkingTreeFolder/deleteWorkingTreeFile,
// which each re-resolve via the full resolveSafeRepoPath independently right before mutating
// anything). getPathType is read-only classification only, so a symlinked ancestor at worst
// changes what "type" gets reported for a path GitLocal never writes through this call — it
// does not weaken the write-path containment guarantee, which is re-checked at write time
// regardless of what any earlier getPathType call returned.
function resolveClassificationPath(repoPath: string, filePath: string): string | null {
  if (!filePath) return repoPath
  if (!isPathInsideRepo(repoPath, filePath)) return null
  return resolveRepoPath(repoPath, normalizeRepoRelativePath(filePath))
}

export function getPathType(repoPath: string, filePath: string): 'file' | 'dir' | 'missing' | 'none' {
  if (!filePath) return 'none'
  const fullPath = resolveClassificationPath(repoPath, filePath)
  if (!fullPath) return 'missing'
  if (!existsSync(fullPath)) return 'missing'
  const stats = statSync(fullPath)
  return stats.isDirectory() ? 'dir' : 'file'
}
