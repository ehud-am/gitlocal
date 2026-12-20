import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { testClient } from 'hono/testing'
import { createApp, getPickerPath, getRepoPath } from '../../../src/server.js'

function makeGitRepo(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'gitlocal-folder-test-'))
  spawnSync('git', ['init'], { cwd: dir })
  spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: dir })
  spawnSync('git', ['config', 'user.name', 'Test'], { cwd: dir })
  writeFileSync(join(dir, 'README.md'), '# folder test')
  mkdirSync(join(dir, 'docs'))
  writeFileSync(join(dir, 'docs', 'guide.md'), 'guide')
  spawnSync('git', ['add', '.'], { cwd: dir })
  spawnSync('git', ['commit', '-m', 'init'], { cwd: dir })
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

function makeMixedPlainParent(): {
  parentDir: string
  repoChild: string
  regularChild: string
  emptyRepoChild: string
  linkedRepoChild: string
  linkedRegularChild: string
  worktreeChild: string
  brokenLink: string
  cleanup: () => void
} {
  const parentDir = mkdtempSync(join(tmpdir(), 'gitlocal-mixed-parent-'))
  const repoChild = join(parentDir, 'app-repo')
  const regularChild = join(parentDir, 'notes')
  const emptyRepoChild = join(parentDir, 'empty-repo')
  mkdirSync(repoChild)
  mkdirSync(regularChild)
  mkdirSync(emptyRepoChild)
  spawnSync('git', ['init'], { cwd: repoChild })
  spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: repoChild })
  spawnSync('git', ['config', 'user.name', 'Test'], { cwd: repoChild })
  writeFileSync(join(repoChild, 'README.md'), '# repo child')
  spawnSync('git', ['add', '.'], { cwd: repoChild })
  spawnSync('git', ['commit', '-m', 'init'], { cwd: repoChild })

  const linkedRepoTarget = mkdtempSync(join(tmpdir(), 'gitlocal-linked-repo-target-'))
  spawnSync('git', ['init'], { cwd: linkedRepoTarget })
  spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: linkedRepoTarget })
  spawnSync('git', ['config', 'user.name', 'Test'], { cwd: linkedRepoTarget })
  writeFileSync(join(linkedRepoTarget, 'README.md'), '# linked repo child')
  spawnSync('git', ['add', '.'], { cwd: linkedRepoTarget })
  spawnSync('git', ['commit', '-m', 'init'], { cwd: linkedRepoTarget })

  const linkedRepoChild = join(parentDir, 'linked-repo')
  symlinkSync(linkedRepoTarget, linkedRepoChild)

  spawnSync('git', ['init'], { cwd: emptyRepoChild })
  spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: emptyRepoChild })
  spawnSync('git', ['config', 'user.name', 'Test'], { cwd: emptyRepoChild })

  const linkedRegularTarget = mkdtempSync(join(tmpdir(), 'gitlocal-linked-folder-target-'))
  writeFileSync(join(linkedRegularTarget, 'notes.txt'), 'plain linked folder')
  const linkedRegularChild = join(parentDir, 'linked-notes')
  symlinkSync(linkedRegularTarget, linkedRegularChild)

  const worktreeBase = mkdtempSync(join(tmpdir(), 'gitlocal-worktree-base-'))
  spawnSync('git', ['init'], { cwd: worktreeBase })
  spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: worktreeBase })
  spawnSync('git', ['config', 'user.name', 'Test'], { cwd: worktreeBase })
  writeFileSync(join(worktreeBase, 'README.md'), '# worktree base')
  spawnSync('git', ['add', '.'], { cwd: worktreeBase })
  spawnSync('git', ['commit', '-m', 'init'], { cwd: worktreeBase })
  const worktreeChild = join(parentDir, 'worktree-repo')
  spawnSync('git', ['worktree', 'add', '-b', 'worktree-child', worktreeChild], { cwd: worktreeBase })

  const brokenLink = join(parentDir, 'broken-link')
  symlinkSync(join(parentDir, 'missing-target'), brokenLink)

  return {
    parentDir,
    repoChild,
    regularChild,
    emptyRepoChild,
    linkedRepoChild,
    linkedRegularChild,
    worktreeChild,
    brokenLink,
    cleanup: () => {
      spawnSync('git', ['worktree', 'remove', '--force', worktreeChild], { cwd: worktreeBase })
      rmSync(parentDir, { recursive: true, force: true })
      rmSync(linkedRepoTarget, { recursive: true, force: true })
      rmSync(linkedRegularTarget, { recursive: true, force: true })
      rmSync(worktreeBase, { recursive: true, force: true })
    },
  }
}

describe('folder and repository open handlers', () => {
  let validDir: string
  let cleanup: () => void

  beforeAll(() => {
    const repo = makeGitRepo()
    validDir = repo.dir
    cleanup = repo.cleanup
  })

  afterAll(() => cleanup())

  it('returns ok:true for a valid git repo path', async () => {
    const app = createApp('')
    const client = testClient(app)
    const res = await client.api.repo.open.$post({ json: { path: validDir } })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.error).toBe('')
    expect(body.gitState).toBe('repository-root')
    expect(body.openMode).toBe('repository')
  })

  it('returns ok:false for a non-existent path', async () => {
    const app = createApp('')
    const client = testClient(app)
    const res = await client.api.repo.open.$post({ json: { path: '/nonexistent/path/xyz' } })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toBeTruthy()
  })

  it('rejects invalid repository open JSON', async () => {
    const app = createApp('')
    const res = await app.fetch(new Request('http://localhost/api/repo/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad-json',
    }))
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
    expect(body.error).toBe('Invalid JSON body')
  })

  it('opens a selected file by using its parent folder as the active root', async () => {
    const app = createApp('')
    const client = testClient(app)
    const filePath = join(validDir, 'README.md')
    const res = await client.api.repo.open.$post({ json: { path: filePath } })
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.error).toBe('')
    expect(body.rootPath).toBe(realpathSync(validDir))
    expect(body.selectedPath).toBe('README.md')
    expect(body.selectedPathType).toBe('file')
    expect(body.gitState).toBe('inside-repository')
    expect(body.openMode).toBe('file')
    expect(body.repositoryRootPath).toBe(realpathSync(validDir))
    expect(getRepoPath()).toBe(realpathSync(validDir))
  })

  it('opens a selected file outside git by using its parent folder as the active root', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'plain-file-open-'))
    try {
      const filePath = join(folder, 'notes.txt')
      writeFileSync(filePath, 'notes')
      const app = createApp('')
      const client = testClient(app)
      const res = await client.api.repo.open.$post({ json: { path: filePath } })
      const body = await res.json()

      expect(body.ok).toBe(true)
      expect(body.rootPath).toBe(realpathSync(folder))
      expect(body.selectedPath).toBe('notes.txt')
      expect(body.selectedPathType).toBe('file')
      expect(body.gitState).toBe('outside-repository')
      expect(body.openMode).toBe('file')
      expect(body.repositoryRootPath).toBeUndefined()
      expect(getRepoPath()).toBe(realpathSync(folder))
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('updates server repoPath on success', async () => {
    const prefPath = join(validDir, 'startup-preference.json')
    process.env.GITLOCAL_STARTUP_PREFERENCE_PATH = prefPath
    const app = createApp('')
    const client = testClient(app)
    try {
      await client.api.repo.open.$post({ json: { path: validDir } })
      expect(getRepoPath()).toBe(realpathSync(validDir))
      expect(existsSync(prefPath)).toBe(true)
    } finally {
      delete process.env.GITLOCAL_STARTUP_PREFERENCE_PATH
      rmSync(prefPath, { force: true })
    }
  })

  it('opens a symlinked git repository as the canonical repository root', async () => {
    const linkPath = `${validDir}-link`
    try {
      symlinkSync(validDir, linkPath)
      const app = createApp('')
      const client = testClient(app)
      const res = await client.api.repo.open.$post({ json: { path: linkPath } })
      const body = await res.json()

      expect(body.ok).toBe(true)
      expect(body.rootPath).toBe(realpathSync(validDir))
      expect(body.path).toBe(realpathSync(validDir))
      expect(body.gitState).toBe('repository-root')
      expect(body.openMode).toBe('repository')
      expect(body.repositoryRootPath).toBe(realpathSync(validDir))
      expect(getRepoPath()).toBe(realpathSync(validDir))
    } finally {
      rmSync(linkPath, { recursive: true, force: true })
    }
  })

  it('returns ok:false when path field is missing', async () => {
    const app = createApp('')
    const client = testClient(app)
    const res = await client.api.repo.open.$post({ json: { path: '' } })
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toBeTruthy()
  })

  it('returns ok:false for invalid JSON body', async () => {
    const app = createApp('')
    const res = await app.fetch(
      new Request('http://localhost/api/repo/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'not-valid-json{{',
      }),
    )
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
    expect(body.error).toContain('Invalid JSON')
  })

  it('opens a non-git directory as a folder root', async () => {
    const nonGitDir = mkdtempSync(join(tmpdir(), 'not-git-'))
    try {
      const app = createApp('')
      const client = testClient(app)
      const res = await client.api.repo.open.$post({ json: { path: nonGitDir } })
      const body = await res.json()
      expect(body.ok).toBe(true)
      expect(body.error).toBe('')
      expect(body.gitState).toBe('outside-repository')
      expect(body.openMode).toBe('folder')
      expect(getRepoPath()).toBe(realpathSync(nonGitDir))
    } finally {
      rmSync(nonGitDir, { recursive: true, force: true })
    }
  })

  it('opens a nested folder inside a repository at the repository root with the folder selected', async () => {
    const nestedDir = join(validDir, 'docs')
    const app = createApp('')
    const client = testClient(app)
    const res = await client.api.repo.open.$post({ json: { path: nestedDir } })
    const body = await res.json()

    expect(body.ok).toBe(true)
    expect(body.error).toBe('')
    expect(body.rootPath).toBe(realpathSync(validDir))
    expect(body.selectedPath).toBe('docs')
    expect(body.selectedPathType).toBe('dir')
    expect(body.gitState).toBe('inside-repository')
    expect(body.openMode).toBe('repository')
    expect(body.repositoryRootPath).toBe(realpathSync(validDir))
    expect(getRepoPath()).toBe(realpathSync(validDir))
  })

  it('uses a non-git startup folder as the active folder root', async () => {
    const nonGitDir = mkdtempSync(join(tmpdir(), 'picker-start-'))
    try {
      const app = createApp(nonGitDir)
      const client = testClient(app)
      const res = await client.api.info.$get()
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.path).toBe(realpathSync(nonGitDir))
      expect(body.pickerMode).toBe(false)
      expect(body.isGitRepo).toBe(false)
    } finally {
      rmSync(nonGitDir, { recursive: true, force: true })
    }
  })

  it('opens repository children from a plain parent as repository roots', async () => {
    const mixed = makeMixedPlainParent()
    try {
      const app = createApp('')
      const client = testClient(app)

      for (const repositoryPath of [mixed.linkedRepoChild, mixed.worktreeChild, mixed.emptyRepoChild]) {
        const res = await client.api.repo.open.$post({ json: { path: repositoryPath } })
        const body = await res.json()

        expect(body.ok).toBe(true)
        expect(body.rootPath).toBe(realpathSync(repositoryPath))
        expect(body.gitState).toBe('repository-root')
        expect(body.openMode).toBe('repository')
        expect(body.repositoryRootPath).toBe(realpathSync(repositoryPath))
        expect(getRepoPath()).toBe(realpathSync(repositoryPath))
      }
    } finally {
      mixed.cleanup()
    }
  })

  it('opens a regular sibling of repository children as a folder', async () => {
    const mixed = makeMixedPlainParent()
    try {
      const app = createApp('')
      const client = testClient(app)
      const openRes = await client.api.repo.open.$post({ json: { path: mixed.regularChild } })
      const openBody = await openRes.json()

      expect(openBody.ok).toBe(true)
      expect(openBody.rootPath).toBe(realpathSync(mixed.regularChild))
      expect(openBody.gitState).toBe('outside-repository')
      expect(openBody.openMode).toBe('folder')
      expect(openBody.repositoryRootPath).toBeUndefined()
    } finally {
      mixed.cleanup()
    }
  })

  it('switches from a repo view to the folder view of the parent folder', async () => {
    const app = createApp(validDir)
    const client = testClient(app)
    const res = await client.api.repo['parent-folder'].$post()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(getRepoPath()).toBe(realpathSync(dirname(validDir)))
    expect(getPickerPath()).toBe('')
  })

  it('returns an error when asking for a parent folder without an open repository', async () => {
    const app = createApp('')
    const client = testClient(app)
    const res = await client.api.repo['parent-folder'].$post()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toContain('No repository is currently open')
  })

  it('initializes git repositories from the setup routes', async () => {
    const parentDir = mkdtempSync(join(tmpdir(), 'folder-init-repo-'))
    try {
      const app = createApp('')
      const client = testClient(app)
      const res = await client.api.folder['init-repository'].$post({
        json: { path: parentDir },
      })
      expect((await res.json()).ok).toBe(true)

      const duplicate = await client.api.folder['init-repository'].$post({
        json: { path: parentDir },
      })
      expect((await duplicate.json()).error).toContain('already a git repository')

      const missingPath = await client.api.folder['init-repository'].$post({
        json: {} as { path?: string },
      })
      expect((await missingPath.json()).error).toContain('not available')
    } finally {
      rmSync(parentDir, { recursive: true, force: true })
    }
  })

  it('clones repositories from the setup routes and validates bad requests', async () => {
    const parentDir = mkdtempSync(join(tmpdir(), 'folder-clone-repo-'))
    try {
      const app = createApp('')
      const client = testClient(app)
      const cloned = await client.api.folder['clone-repository'].$post({
        json: { parentPath: parentDir, name: 'clone-target', repositoryUrl: validDir },
      })
      const clonedBody = await cloned.json()
      expect(clonedBody.ok).toBe(true)
      expect(clonedBody.path).toBe(join(parentDir, 'clone-target'))

      const invalid = await client.api.folder['clone-repository'].$post({
        json: { parentPath: parentDir, name: 'another', repositoryUrl: '' },
      })
      expect((await invalid.json()).error).toContain('repository URL is required')

      const missingParent = await client.api.folder['clone-repository'].$post({
        json: { name: 'broken', repositoryUrl: validDir } as { parentPath?: string; name: string; repositoryUrl: string },
      })
      expect((await missingParent.json()).error).toContain('parent folder is not available')
    } finally {
      rmSync(parentDir, { recursive: true, force: true })
    }
  })

  it('lists any folder by absolute path for the sidebar, marking repositories', async () => {
    const mixed = makeMixedPlainParent()
    try {
      const app = createApp(mixed.repoChild)
      const res = await app.fetch(new Request(`http://localhost/api/folder/list?path=${encodeURIComponent(mixed.parentDir)}`))
      expect(res.status).toBe(200)
      const body = await res.json() as Array<{ name: string; path: string; type: string; gitRepository?: boolean; localOnly: boolean }>
      expect(body).toContainEqual(expect.objectContaining({ name: 'app-repo', path: 'app-repo', type: 'dir', gitRepository: true, localOnly: false }))
      expect(body).toContainEqual(expect.objectContaining({ name: 'notes', path: 'notes', type: 'dir' }))

      const inside = await (await app.fetch(new Request(`http://localhost/api/folder/list?path=${encodeURIComponent(mixed.repoChild)}`))).json() as Array<{ name: string }>
      expect(inside.map((node) => node.name)).toEqual(['README.md'])

      const relative = await app.fetch(new Request('http://localhost/api/folder/list?path=notes'))
      expect(relative.status).toBe(400)
    } finally {
      mixed.cleanup()
    }
  })

  it('returns invalid JSON errors for setup mutation routes', async () => {
    const app = createApp('')
    const initRes = await app.fetch(new Request('http://localhost/api/folder/init-repository', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad',
    }))
    expect((await initRes.json()).error).toContain('Invalid JSON')

    const cloneRes = await app.fetch(new Request('http://localhost/api/folder/clone-repository', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad',
    }))
    expect((await cloneRes.json()).error).toContain('Invalid JSON')
  })
})
