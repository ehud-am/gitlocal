import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { gitExecutable } from './git-binary.js'

interface GitRunResult {
  status: number
  stdout: string
  stderr: string
  error?: Error
}

// Git output shared by every read inside one withGitOutputCache() call. The helpers in this module
// are synchronous and freely re-run the same read-only command (a single sync-status check used to
// run `git status` four times); the cache makes each distinct command run once per call.
let activeGitOutputCache: Map<string, GitRunResult> | null = null

function gitCacheKey(repoPath: string, args: string[]): string {
  return `${repoPath}\0${args.join('\0')}`
}

function runGit(repoPath: string, args: string[]): GitRunResult {
  const key = gitCacheKey(repoPath, args)
  const cached = activeGitOutputCache?.get(key)
  if (cached) return cached
  const result = spawnSync(gitExecutable(), args, { cwd: repoPath, encoding: 'utf-8' })
  const captured: GitRunResult = {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error,
  }
  activeGitOutputCache?.set(key, captured)
  return captured
}

function runGitAsync(repoPath: string, args: string[]): Promise<GitRunResult> {
  return new Promise((resolvePromise) => {
    // GIT_OPTIONAL_LOCKS=0: a background `git status` must not take index.lock and make a git
    // command the user runs in the terminal at the same moment fail (VS Code does the same).
    const child = spawn(gitExecutable(), args, { cwd: repoPath, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
    child.on('error', (error) => resolvePromise({ status: 1, stdout: '', stderr: '', error }))
    child.on('close', (code) => {
      resolvePromise({
        status: code ?? 1,
        stdout: Buffer.concat(stdout).toString('utf-8'),
        stderr: Buffer.concat(stderr).toString('utf-8'),
      })
    })
  })
}

export async function getCurrentBranchAsync(repoPath: string): Promise<string> {
  const result = await runGitAsync(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'])
  return result.status === 0 ? result.stdout.trim() : ''
}

/**
 * Runs `compute` with every read-only git command it issues memoized, after first running the
 * `prefetch` commands asynchronously. The server's event loop also carries terminal I/O, so the
 * expensive commands of a frequently-polled request (git status, ls-files) must not run through
 * spawnSync, which would freeze every open terminal for the command's full duration. `compute`
 * must be synchronous and must not modify the repository: the cache is only valid while nothing
 * else can run, and a write would make cached output stale.
 */
export async function withGitOutputCache<T>(repoPath: string, prefetch: string[][], compute: () => T): Promise<T> {
  const cache = new Map<string, GitRunResult>()
  const results = await Promise.all(prefetch.map((args) => runGitAsync(repoPath, args)))
  prefetch.forEach((args, index) => cache.set(gitCacheKey(repoPath, args), results[index]))
  const previous = activeGitOutputCache
  activeGitOutputCache = cache
  try {
    return compute()
  } finally {
    activeGitOutputCache = previous
  }
}

export function spawnGit(repoPath: string, ...args: string[]): string {
  const result = runGit(repoPath, args)
  /* v8 ignore next */
  if (result.error) throw result.error
  /* v8 ignore next */
  if (result.status !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`)
  return result.stdout.trim()
}

export function runGitCapture(repoPath: string, ...args: string[]): { status: number; stdout: string; stderr: string } {
  const { status, stdout, stderr } = runGit(repoPath, args)
  return { status, stdout, stderr }
}

export function getCurrentBranch(repoPath: string): string {
  try {
    return spawnGit(repoPath, 'rev-parse', '--abbrev-ref', 'HEAD')
  } catch {
    return ''
  }
}

export function hasCommits(repoPath: string): boolean {
  const result = spawnSync(gitExecutable(), ['rev-parse', '--verify', 'HEAD'], {
    cwd: repoPath,
    stdio: 'ignore',
  })
  return result.status === 0
}

export function isWorkingTreeBranch(repoPath: string, branch: string): boolean {
  if (!branch || branch === 'HEAD') return true
  return branch === getCurrentBranch(repoPath)
}
