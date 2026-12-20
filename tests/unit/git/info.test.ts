import { afterAll, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { findReadme, getBranches } from '../../../src/git/info.js'
import { getCurrentBranchAsync } from '../../../src/git/git-run.js'

const root = mkdtempSync(join(tmpdir(), 'gitlocal-info-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function git(cwd: string, ...args: string[]): void {
  const result = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf-8' })
  if (result.status !== 0) throw new Error(result.stderr)
}

const origin = join(root, 'origin')
mkdirSync(join(origin, 'docs'), { recursive: true })
git(root, 'init', '-q', '-b', 'main', origin)
writeFileSync(join(origin, 'README.md'), '# hi\n')
writeFileSync(join(origin, 'docs', 'readme.txt'), 'docs\n')
git(origin, 'add', '.')
git(origin, 'commit', '-qm', 'init')
git(origin, 'branch', 'beta')
git(origin, 'branch', 'alpha')
const clone = join(root, 'clone')
git(root, 'clone', '-q', origin, clone)
git(clone, 'branch', 'zeta')
git(clone, 'update-ref', 'refs/remotes/solo', 'HEAD')

describe('getBranches', () => {
  it('lists the current branch first, then local, then remote-only branches, skipping HEAD and bare remote refs', () => {
    expect(getBranches(clone).map((branch) => branch.displayName)).toEqual([
      'main',
      'zeta',
      'alpha (origin)',
      'beta (origin)',
    ])
  })
})

describe('findReadme', () => {
  it('finds a README on another branch from the committed tree, at the root and in a folder', () => {
    expect(findReadme(clone, 'origin/beta')).toBe('README.md')
    expect(findReadme(clone, 'origin/beta', 'docs')).toBe('docs/readme.txt')
  })
})

describe('getCurrentBranchAsync', () => {
  it('returns the branch, or an empty string outside a repository', async () => {
    expect(await getCurrentBranchAsync(clone)).toBe('main')
    expect(await getCurrentBranchAsync(root)).toBe('')
  })
})
