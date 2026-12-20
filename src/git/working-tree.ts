import { spawnSync } from 'node:child_process'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import type {
  FileContentType,
  TreeNode,
} from '../types.js'
import { gitExecutable } from './git-binary.js'
import { detectFileType } from './file-type.js'
import { isWorkingTreeBranch, runGitCapture } from './git-run.js'
import { getPathType, normalizeRepoRelativePath, resolveRepoPath, resolveSafeRepoPath, uniqueNormalizedPaths, validateRepo } from './paths.js'

export function validateRepoChildFolderName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) {
    throw new Error('Folder name is required.')
  }

  const normalized = trimmed.replaceAll('\\', '/')
  const reservedWindowsName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
  if (
    normalized === '.'
    || normalized === '..'
    || normalized.includes('/')
    || normalized.includes('\0')
    || /[<>:"|?*]/.test(normalized)
    || normalized.endsWith('.')
    || reservedWindowsName.test(normalized)
    || isAbsolute(normalized)
  ) {
    throw new Error('Folder name must be one safe direct child name.')
  }

  return normalized
}

export function getRepoParentPath(filePath: string): string {
  const normalized = normalizeRepoRelativePath(filePath)
  if (!normalized || !normalized.includes('/')) return ''
  return normalized.slice(0, normalized.lastIndexOf('/'))
}

export function resolveWorkingTreeFolderParent(repoPath: string, parentPath: string): string {
  const normalizedParent = normalizeRepoRelativePath(parentPath)
  const fullParentPath = normalizedParent ? resolveSafeRepoPath(repoPath, normalizedParent) : repoPath
  if (!fullParentPath) {
    throw new Error('Parent folder must be inside the repository.')
  }

  if (!existsSync(fullParentPath) || !statSync(fullParentPath).isDirectory()) {
    throw new Error('Parent folder is no longer available.')
  }

  return normalizedParent
}

export function resolveWorkingTreeSubfolder(repoPath: string, folderPath: string): string {
  const normalizedPath = normalizeRepoRelativePath(folderPath)
  if (!normalizedPath) {
    throw new Error('Repository root cannot be deleted.')
  }

  const fullPath = resolveSafeRepoPath(repoPath, normalizedPath)
  if (!fullPath) {
    throw new Error('Folder must be inside the repository.')
  }

  if (!existsSync(fullPath) || !statSync(fullPath).isDirectory()) {
    throw new Error('The selected folder is no longer available.')
  }

  return normalizedPath
}

export function createWorkingTreeFolder(repoPath: string, parentPath: string, name: string): string {
  const normalizedParent = resolveWorkingTreeFolderParent(repoPath, parentPath)
  const childName = validateRepoChildFolderName(name)
  const targetPath = normalizedParent ? `${normalizedParent}/${childName}` : childName
  const fullTargetPath = resolveSafeRepoPath(repoPath, targetPath)

  /* v8 ignore next -- resolveWorkingTreeFolderParent already guarantees the target stays inside the root */
  if (!fullTargetPath) {
    throw new Error('Folder must be created inside the opened folder.')
  }

  if (existsSync(fullTargetPath)) {
    throw new Error('That path already exists in the repository.')
  }

  mkdirSync(fullTargetPath)
  return targetPath
}

export interface FolderDeleteImpact {
  path: string
  name: string
  parentPath: string
  fileCount: number
  folderCount: number
  impactToken: string
}

export function countWorkingTreeFolderImpact(repoPath: string, folderPath: string): FolderDeleteImpact {
  const normalizedPath = resolveWorkingTreeSubfolder(repoPath, folderPath)
  const fullPath = resolveSafeRepoPath(repoPath, normalizedPath)
  /* v8 ignore next -- resolveWorkingTreeSubfolder already guarantees the target stays inside the root */
  if (!fullPath) {
    throw new Error('Folder must be inside the opened folder.')
  }

  let fileCount = 0
  let folderCount = 0
  const impactHash = createHash('sha1')
  const visit = (dirPath: string): void => {
    const entries = readdirSync(dirPath, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))

    for (const entry of entries) {
      const childPath = resolve(dirPath, entry.name)
      const childRelativePath = relative(fullPath, childPath).split('\\').join('/')
      if (entry.isDirectory()) {
        folderCount += 1
        impactHash.update(`dir\0${childRelativePath}\0`)
        visit(childPath)
        continue
      }
      fileCount += 1
      const stat = lstatSync(childPath)
      if (stat.isSymbolicLink()) {
        impactHash.update(`symlink\0${childRelativePath}\0${readlinkSync(childPath)}\0`)
        continue
      }
      impactHash.update(`file\0${childRelativePath}\0`)
      if (stat.isFile()) {
        impactHash.update(readFileSync(childPath))
      } else {
        /* v8 ignore next -- filesystems used in tests expose entries here as regular files or symlinks */
        impactHash.update(`${stat.mode}\0${stat.size}\0${stat.mtimeMs}`)
      }
      impactHash.update('\0')
    }
  }

  visit(fullPath)

  return {
    path: normalizedPath,
    name: basename(normalizedPath),
    parentPath: getRepoParentPath(normalizedPath),
    fileCount,
    folderCount,
    impactToken: impactHash.digest('hex'),
  }
}

export function deleteWorkingTreeFolder(repoPath: string, folderPath: string): FolderDeleteImpact {
  const impact = countWorkingTreeFolderImpact(repoPath, folderPath)
  const fullPath = resolveSafeRepoPath(repoPath, impact.path)
  /* v8 ignore next 3 -- countWorkingTreeFolderImpact already validates this path */
  if (!fullPath) {
    throw new Error('Folder must be inside the repository.')
  }

  rmSync(fullPath, { recursive: true, force: false })
  /* v8 ignore next 3 -- rmSync throws before returning if removal fails on supported platforms */
  if (existsSync(fullPath)) {
    throw new Error('GitLocal could not remove the selected folder completely.')
  }

  return impact
}

export function nearestExistingRepoPath(repoPath: string, filePath: string): string {
  if (!filePath) return ''

  let current = resolveRepoPath(repoPath, normalizeRepoRelativePath(filePath))
  while (current.startsWith(resolve(repoPath))) {
    if (existsSync(current)) {
      const rel = relative(repoPath, current)
      return rel === '' ? '' : rel.split('\\').join('/')
    }
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }

  /* v8 ignore next -- loop exits via parent traversal on normal absolute paths */
  return ''
}

export function readWorkingTreeFile(repoPath: string, filePath: string): Buffer | null {
  const fullPath = resolveSafeRepoPath(repoPath, filePath)
  if (!fullPath) return null
  if (!existsSync(fullPath)) return null
  const stats = statSync(fullPath)
  if (stats.isDirectory()) return null
  return readFileSync(fullPath)
}

export function isIgnoredPath(repoPath: string, filePath: string): boolean {
  if (!validateRepo(repoPath)) return false
  const normalized = normalizeRepoRelativePath(filePath)
  if (!normalized) return false
  const result = spawnSync(gitExecutable(), ['check-ignore', '-q', normalized], { cwd: repoPath })
  return result.status === 0
}

export function getIgnoredPathSet(repoPath: string, paths: string[]): Set<string> {
  const normalizedPaths = uniqueNormalizedPaths(paths)
  if (normalizedPaths.length === 0) return new Set()

  // `-z` on both ends: without it git C-quotes output paths with non-ASCII or special characters.
  const result = spawnSync(gitExecutable(), ['check-ignore', '-z', '--stdin'], {
    cwd: repoPath,
    input: normalizedPaths.join('\0'),
    encoding: 'utf-8',
  })

  if (result.status !== 0 || !result.stdout) return new Set()
  return new Set(result.stdout.split('\0').filter(Boolean))
}

export function getEditableState(repoPath: string, filePath: string, branch: string): { editable: boolean; revisionToken: string | null } {
  if (!isWorkingTreeBranch(repoPath, branch)) {
    return { editable: false, revisionToken: null }
  }

  const pathType = getPathType(repoPath, filePath)
  if (pathType !== 'file') {
    return { editable: false, revisionToken: null }
  }

  const { type } = detectFileType(filePath)
  return {
    editable: isInlineEditableType(type),
    revisionToken: getFileRevisionToken(repoPath, filePath),
  }
}

export function isInlineEditableType(type: FileContentType): boolean {
  return type === 'markdown' || type === 'text' || type === 'html'
}

export function getFileRevisionToken(repoPath: string, filePath: string): string | null {
  const rawBytes = readWorkingTreeFile(repoPath, filePath)
  if (!rawBytes) return null
  const hash = createHash('sha1')
  hash.update(normalizeRepoRelativePath(filePath))
  hash.update(rawBytes)
  return hash.digest('hex')
}

export function writeWorkingTreeTextFile(repoPath: string, filePath: string, content: string): void {
  const fullPath = resolveSafeRepoPath(repoPath, filePath)
  if (!fullPath) {
    throw new Error('Path must stay inside the opened repository.')
  }

  mkdirSync(dirname(fullPath), { recursive: true })
  writeFileSync(fullPath, content, 'utf-8')
}

export function deleteWorkingTreeFile(repoPath: string, filePath: string): void {
  const fullPath = resolveSafeRepoPath(repoPath, filePath)
  if (!fullPath) {
    throw new Error('Path must stay inside the opened repository.')
  }

  unlinkSync(fullPath)
}

function validateChildFolderName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) {
    throw new Error('A folder name is required.')
  }

  if (trimmed === '.' || trimmed === '..' || /[\\/]/.test(trimmed)) {
    throw new Error('Folder names cannot contain path separators.')
  }

  return trimmed
}

export function initializeGitRepository(path: string): string {
  if (!existsSync(path) || !statSync(path).isDirectory()) {
    throw new Error('The selected folder is not available.')
  }

  if (validateRepo(path)) {
    throw new Error('This folder is already a git repository.')
  }

  const result = runGitCapture(path, 'init')
  if (result.status !== 0) {
    throw new Error(result.stderr || 'git init failed.')
  }

  return path
}

export function cloneRepositoryInto(parentPath: string, name: string, repositoryUrl: string): string {
  const normalizedName = validateChildFolderName(name)
  const trimmedUrl = repositoryUrl.trim()
  if (!trimmedUrl) {
    throw new Error('A repository URL is required.')
  }

  if (!existsSync(parentPath) || !statSync(parentPath).isDirectory()) {
    throw new Error('The selected parent folder is not available.')
  }

  const targetPath = resolve(parentPath, normalizedName)
  /* v8 ignore next -- validateChildFolderName prevents separators, so this is purely defensive */
  if (dirname(targetPath) !== resolve(parentPath)) {
    throw new Error('The clone target must stay inside the selected parent.')
  }

  if (existsSync(targetPath)) {
    throw new Error('A file or folder with that name already exists.')
  }

  const result = runGitCapture(parentPath, 'clone', trimmedUrl, normalizedName)
  if (result.status !== 0) {
    throw new Error(result.stderr || 'git clone failed.')
  }

  return targetPath
}

// The readdirSync call below is deliberately unguarded — do not wrap it in a try/catch that
// returns [] on failure. This feeds both /api/tree directly and getBrowseableRootEntryCount's
// RepoInfo.rootEntryCount; swallowing a real read failure to an empty array would make it
// indistinguishable from a genuinely empty folder (the exact bug this function must not
// reintroduce). Let it propagate to the global onError handler (src/server.ts) instead.
export function listWorkingTreeDirectoryEntries(repoPath: string, subpath: string = ''): TreeNode[] {
  const normalized = normalizeRepoRelativePath(subpath)
  const dirPath = normalized ? resolveSafeRepoPath(repoPath, normalized) : repoPath
  const isGitRepo = validateRepo(repoPath)

  if (!dirPath || !existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
    return []
  }

  // A repository's .git folder is Git's own data, never a document: hidden everywhere, including
  // inside a repository listed from a plain parent folder.
  const directoryEntries = readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.name !== '.git')

  const ignoredPaths = isGitRepo
    ? getIgnoredPathSet(repoPath, directoryEntries.map((entry) => normalized ? `${normalized}/${entry.name}` : entry.name))
    : new Set<string>()

  return directoryEntries
    .map((entry) => {
      const path = normalized ? `${normalized}/${entry.name}` : entry.name
      return {
        name: entry.name,
        path,
        type: entry.isDirectory() ? 'dir' as const : 'file' as const,
        localOnly: isGitRepo ? ignoredPaths.has(path) : true,
      }
    })
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
}

// Adds size (files only), modification time and whether a folder is a Git repository, for the
// folder view's Finder-style columns. An entry that vanished or can't be read just goes without them.
export function withEntryStats(repoPath: string, nodes: TreeNode[]): TreeNode[] {
  return nodes.map((node) => {
    try {
      const absolutePath = join(repoPath, node.path)
      const stats = statSync(absolutePath)
      const extra = node.type === 'file'
        ? { size: stats.size }
        : existsSync(join(absolutePath, '.git')) ? { gitRepository: true } : {}
      return { ...node, ...extra, modifiedAt: stats.mtime.toISOString() }
    } catch {
      return node
    }
  })
}
