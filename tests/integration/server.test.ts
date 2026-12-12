import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { chdir } from 'node:process'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { platform } from 'node:os'
import {
  classifyServerError,
  createApp,
  getPickerPath,
  getRepoPath,
  getStartupOpenTarget,
  resolveOpenTarget,
  setRepoPath,
  setStartupOpenTarget,
} from '../../src/server.js'
import { permissionsIgnored } from '../support/permissions.js'

const APP_VERSION = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf-8'),
) as { version: string }

function makeGitRepo(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'gitlocal-int-test-'))
  spawnSync('git', ['init'], { cwd: dir })
  spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: dir })
  spawnSync('git', ['config', 'user.name', 'Test User'], { cwd: dir })
  writeFileSync(join(dir, 'README.md'), '# Integration Test')
  spawnSync('git', ['add', '.'], { cwd: dir })
  spawnSync('git', ['commit', '-m', 'init'], { cwd: dir })
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

function makeMixedPlainParent(): { parentDir: string; repoChild: string; regularChild: string; emptyRepoChild: string; cleanup: () => void } {
  const parentDir = mkdtempSync(join(tmpdir(), 'gitlocal-int-mixed-parent-'))
  const repoChild = join(parentDir, 'app-repo')
  const regularChild = join(parentDir, 'notes')
  const emptyRepoChild = join(parentDir, 'empty-repo')
  mkdirSync(repoChild)
  mkdirSync(regularChild)
  mkdirSync(emptyRepoChild)
  spawnSync('git', ['init'], { cwd: repoChild })
  spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: repoChild })
  spawnSync('git', ['config', 'user.name', 'Test User'], { cwd: repoChild })
  writeFileSync(join(repoChild, 'README.md'), '# Repository child')
  spawnSync('git', ['add', '.'], { cwd: repoChild })
  spawnSync('git', ['commit', '-m', 'init'], { cwd: repoChild })

  spawnSync('git', ['init'], { cwd: emptyRepoChild })
  spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: emptyRepoChild })
  spawnSync('git', ['config', 'user.name', 'Test User'], { cwd: emptyRepoChild })

  return { parentDir, repoChild, regularChild, emptyRepoChild, cleanup: () => rmSync(parentDir, { recursive: true, force: true }) }
}

function makeBareRepo(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'gitlocal-int-remote-'))
  spawnSync('git', ['init', '--bare'], { cwd: dir })
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

describe('Server integration', () => {
  let dir: string
  let repoCleanup: () => void

  beforeAll(() => {
    const repo = makeGitRepo()
    dir = repo.dir
    repoCleanup = repo.cleanup
  })

  afterAll(() => {
    repoCleanup?.()
  })

  it('GET /api/info returns 200 JSON', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/info'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    const body = await res.json() as { isGitRepo: boolean; version: string; hasCommits: boolean; rootEntryCount: number }
    expect(body.isGitRepo).toBe(true)
    expect(body.version).toBe(APP_VERSION.version)
    expect(body.hasCommits).toBe(true)
    expect(body.rootEntryCount).toBeGreaterThan(0)
  })

  it('serves a clear fallback when the built UI entrypoint is unavailable', async () => {
    const indexPath = new URL('../../ui/dist/index.html', import.meta.url)
    const backupPath = new URL(`../../ui/dist/index.html.${process.pid}.bak`, import.meta.url)
    let renamed = false

    if (existsSync(indexPath)) {
      renameSync(indexPath, backupPath)
      renamed = true
    }

    try {
      const app = createApp(dir)
      const res = await app.fetch(new Request('http://localhost/deep/link'))
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('UI not built')
    } finally {
      if (renamed) {
        renameSync(backupPath, indexPath)
      }
    }
  })

  it('opens a repository child directly at startup as a repository', async () => {
    const mixed = makeMixedPlainParent()
    try {
      const app = createApp(mixed.repoChild)
      const res = await app.fetch(new Request('http://localhost/api/info'))
      expect(res.status).toBe(200)
      const body = await res.json() as { isGitRepo: boolean; pickerMode: boolean; path: string }
      expect(body.isGitRepo).toBe(true)
      expect(body.pickerMode).toBe(false)
      expect(realpathSync(body.path)).toBe(realpathSync(mixed.repoChild))
    } finally {
      mixed.cleanup()
    }
  })

  it('opens a Markdown file at startup with selected-file target metadata', async () => {
    const repo = makeGitRepo()
    const docs = join(repo.dir, 'docs')
    mkdirSync(docs)
    const filePath = join(docs, 'guide.md')
    writeFileSync(filePath, '# Guide')

    try {
      const app = createApp(filePath, { initialOpenSource: 'explicit-launch' })
      const infoRes = await app.fetch(new Request('http://localhost/api/info'))
      const info = await infoRes.json() as { path: string; isGitRepo: boolean; pickerMode: boolean }
      expect(info.isGitRepo).toBe(true)
      expect(info.pickerMode).toBe(false)
      expect(realpathSync(info.path)).toBe(realpathSync(repo.dir))

      const targetRes = await app.fetch(new Request('http://localhost/api/startup-open-target'))
      const targetBody = await targetRes.json() as { target: { status: string; rootPath: string; selectedPath: string; selectedPathType: string } }
      expect(targetBody.target).toMatchObject({
        status: 'accepted',
        selectedPath: 'docs/guide.md',
        selectedPathType: 'file',
      })
      expect(realpathSync(targetBody.target.rootPath)).toBe(realpathSync(repo.dir))
    } finally {
      repo.cleanup()
    }
  })

  it('opens a Markdown file launched directly without an explicit native source', async () => {
    const repo = makeGitRepo()
    const filePath = join(repo.dir, 'README.md')

    try {
      const app = createApp(filePath)
      const infoRes = await app.fetch(new Request('http://localhost/api/info'))
      const info = await infoRes.json() as { path: string; isGitRepo: boolean }
      expect(info.isGitRepo).toBe(true)
      expect(realpathSync(info.path)).toBe(realpathSync(repo.dir))
      expect(getStartupOpenTarget()).toMatchObject({
        status: 'accepted',
        source: 'explicit-launch',
        selectedPath: 'README.md',
      })
    } finally {
      repo.cleanup()
    }
  })

  it('exposes explicit startup-open setter state and blocks blank or folder direct targets', () => {
    setStartupOpenTarget(null)
    expect(getStartupOpenTarget()).toBeNull()

    const blocked = resolveOpenTarget('', 'native-file-open')
    expect(blocked).toMatchObject({
      status: 'blocked',
      inputPath: '',
      selectedPathType: 'none',
      message: 'path is required',
    })

    const folder = resolveOpenTarget(dir, 'native-file-open')
    expect(folder).toMatchObject({
      status: 'blocked',
      selectedPathType: 'none',
    })
    expect(folder.message).toMatch(/only markdown files/i)

    const missingPath = join(tmpdir(), `gitlocal-missing-${process.pid}.md`)
    const missing = resolveOpenTarget(missingPath, 'native-file-open')
    expect(missing).toMatchObject({
      status: 'failed',
      selectedPathType: 'none',
    })
    expect(missing.message).toMatch(/does not exist/i)

    const unsupportedDir = mkdtempSync(join(tmpdir(), 'gitlocal-unsupported-path-'))
    const fifoPath = join(unsupportedDir, 'notes.md')
    try {
      const fifo = spawnSync('mkfifo', [fifoPath])
      expect(fifo.status).toBe(0)
      const unsupported = resolveOpenTarget(fifoPath, 'native-file-open')
      expect(unsupported).toMatchObject({
        status: 'blocked',
        selectedPathType: 'none',
      })
      expect(unsupported.message).toMatch(/not a folder or file/i)
    } finally {
      rmSync(unsupportedDir, { recursive: true, force: true })
    }

    setStartupOpenTarget(blocked)
    expect(getStartupOpenTarget()).toBe(blocked)
    setStartupOpenTarget(null)
  })

  it('falls back to picker mode for blocked native file-open folder requests', () => {
    createApp(dir, { initialOpenSource: 'native-file-open' })

    expect(getRepoPath()).toBe('')
    // Converges on the single OS-default location (the home directory, or its own guaranteed
    // fallback) rather than a cwd-specific fallback — the same location every other startup
    // failure lands on.
    expect(getPickerPath()).not.toBe('')
    expect(existsSync(getPickerPath())).toBe(true)
    expect(getStartupOpenTarget()).toMatchObject({
      status: 'blocked',
      selectedPathType: 'none',
    })
  })

  it('falls back to the picker with a safe folder instead of opening a nonexistent workspace path', async () => {
    const missingPath = join(tmpdir(), `gitlocal-missing-workspace-${process.pid}`)

    const app = createApp(missingPath)

    expect(getRepoPath()).toBe('')
    expect(getPickerPath()).not.toBe('')
    expect(existsSync(getPickerPath())).toBe(true)
    expect(getStartupOpenTarget()).toBeNull()

    const res = await app.fetch(new Request('http://localhost/api/info'))
    const body = await res.json() as { pickerMode: boolean }
    expect(body.pickerMode).toBe(true)

    const startupRes = await app.fetch(new Request('http://localhost/api/startup-folder'))
    const startupBody = await startupRes.json() as { source: string; fallbackReason: string }
    expect(startupBody.source).toBe('os-default')
    expect(startupBody.fallbackReason).toMatch(/no longer exists/i)
  })

  it('keeps repository child classification consistent between parent browse and open', async () => {
    const mixed = makeMixedPlainParent()
    try {
      const app = createApp(mixed.parentDir)
      const browseRes = await app.fetch(new Request(`http://localhost/api/folder/browse?path=${encodeURIComponent(mixed.parentDir)}`))
      expect(browseRes.status).toBe(200)
      const browseBody = await browseRes.json() as {
        entries: Array<{ name: string; isGitRepo: boolean; gitState: string; openMode: string; path: string }>
      }
      const repoEntry = browseBody.entries.find((entry) => entry.name === 'app-repo')

      expect(repoEntry).toMatchObject({
        path: mixed.repoChild,
        isGitRepo: true,
        gitState: 'repository-root',
        openMode: 'repository',
      })

      const openRes = await app.fetch(new Request('http://localhost/api/repo/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: mixed.repoChild }),
      }))
      expect(openRes.status).toBe(200)
      const openBody = await openRes.json() as { ok: boolean; gitState: string; openMode: string; rootPath: string }

      expect(openBody.ok).toBe(true)
      expect(openBody.gitState).toBe(repoEntry?.gitState)
      expect(openBody.openMode).toBe(repoEntry?.openMode)
      expect(realpathSync(openBody.rootPath)).toBe(realpathSync(mixed.repoChild))
    } finally {
      mixed.cleanup()
    }
  })

  it('opens an empty repository child from a plain parent with repository empty-state metadata', async () => {
    const mixed = makeMixedPlainParent()
    try {
      const app = createApp(mixed.parentDir)
      const browseRes = await app.fetch(new Request(`http://localhost/api/folder/browse?path=${encodeURIComponent(mixed.parentDir)}`))
      const browseBody = await browseRes.json() as {
        entries: Array<{ name: string; isGitRepo: boolean; gitState: string; openMode: string; path: string }>
      }
      expect(browseBody.entries).toContainEqual(expect.objectContaining({
        name: 'empty-repo',
        path: mixed.emptyRepoChild,
        isGitRepo: true,
        gitState: 'repository-root',
        openMode: 'repository',
      }))

      const openRes = await app.fetch(new Request('http://localhost/api/repo/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: mixed.emptyRepoChild }),
      }))
      expect(openRes.status).toBe(200)
      const infoRes = await app.fetch(new Request('http://localhost/api/info'))
      const info = await infoRes.json() as { isGitRepo: boolean; hasCommits: boolean; currentBranch: string; rootEntryCount: number; path: string }
      expect(info.isGitRepo).toBe(true)
      expect(info.hasCommits).toBe(false)
      expect(info.currentBranch).toBe('')
      expect(info.rootEntryCount).toBe(0)
      expect(realpathSync(info.path)).toBe(realpathSync(mixed.emptyRepoChild))
    } finally {
      mixed.cleanup()
    }
  })

  it('GET /api/info reports newly initialized repositories as empty landing states', async () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'gitlocal-empty-int-'))
    spawnSync('git', ['init'], { cwd: emptyDir })
    spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: emptyDir })
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: emptyDir })

    try {
      const app = createApp(emptyDir)
      const res = await app.fetch(new Request('http://localhost/api/info'))
      expect(res.status).toBe(200)
      const body = await res.json() as { isGitRepo: boolean; currentBranch: string; hasCommits: boolean; rootEntryCount: number }
      expect(body.isGitRepo).toBe(true)
      expect(body.currentBranch).toBe('')
      expect(body.hasCommits).toBe(false)
      expect(body.rootEntryCount).toBe(0)
    } finally {
      rmSync(emptyDir, { recursive: true, force: true })
    }
  })

  it('GET / returns 200 HTML (SPA index)', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/'))
    expect(res.status).toBe(200)
  })

  it('keeps npm no-argument launch behavior pointed at the current repository', async () => {
    const repo = makeGitRepo()
    const previousCwd = process.cwd()
    try {
      chdir(repo.dir)
      const app = createApp('', { detectCurrentRepoOnEmptyPath: true })
      const res = await app.fetch(new Request('http://localhost/api/info'))
      expect(res.status).toBe(200)
      const body = await res.json() as { isGitRepo: boolean; pickerMode: boolean; path: string }
      expect(body.isGitRepo).toBe(true)
      expect(body.pickerMode).toBe(false)
      expect(realpathSync(body.path)).toBe(realpathSync(repo.dir))
    } finally {
      chdir(previousCwd)
      repo.cleanup()
    }
  })

  it('GET /api/branches returns array', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/branches'))
    expect(res.status).toBe(200)
    const body = await res.json() as unknown[]
    expect(Array.isArray(body)).toBe(true)
  })

  it('GET repo usability API surfaces return summary, changes, and navigation hints', async () => {
    const repo = makeGitRepo()
    try {
      writeFileSync(join(repo.dir, 'README.md'), '# Changed integration test')
      writeFileSync(join(repo.dir, 'new-note.md'), 'new local note')
      const app = createApp(repo.dir)

      const summaryRes = await app.fetch(new Request('http://localhost/api/repo/summary'))
      const changesRes = await app.fetch(new Request('http://localhost/api/repo/changes?includeGeneratedLocal=true'))
      const hintsRes = await app.fetch(new Request('http://localhost/api/repo/navigation-hints'))

      expect(summaryRes.status).toBe(200)
      expect(changesRes.status).toBe(200)
      expect(hintsRes.status).toBe(200)

      const summary = await summaryRes.json() as { statusSummary: { text: string; localChangeCount: number } }
      const changes = await changesRes.json() as { summary: { total: number }; items: Array<{ path: string }> }
      const hints = await hintsRes.json() as { keyDocuments: Array<{ path: string }>; changedItems: Array<{ path: string }> }

      expect(summary.statusSummary.text).toContain('local changes')
      expect(summary.statusSummary.localChangeCount).toBe(2)
      expect(changes.summary.total).toBe(2)
      expect(changes.items).toContainEqual(expect.objectContaining({ path: 'new-note.md' }))
      expect(hints.keyDocuments).toContainEqual(expect.objectContaining({ path: 'README.md' }))
      expect(hints.changedItems).toContainEqual(expect.objectContaining({ path: 'README.md' }))
    } finally {
      repo.cleanup()
    }
  })

  it('GET /api/git/context includes git context for the repo header', async () => {
    const repo = makeGitRepo()
    const remoteDir = mkdtempSync(join(tmpdir(), 'gitlocal-remote-context-'))
    spawnSync('git', ['init', '--bare'], { cwd: remoteDir })
    spawnSync('git', ['remote', 'add', 'origin', remoteDir], { cwd: repo.dir })

    try {
      const app = createApp(repo.dir)
      const res = await app.fetch(new Request('http://localhost/api/git/context'))
      const body = await res.json() as {
        user?: { name: string; email: string }
        remote?: { name: string }
      }

      expect(body.user?.name).toBe('Test User')
      expect(body.remote?.name).toBe('origin')
    } finally {
      repo.cleanup()
      rmSync(remoteDir, { recursive: true, force: true })
    }
  })

  it('GET /api/tree returns immediate child entries for content-panel folder browsing', async () => {
    mkdirSync(join(dir, 'docs'), { recursive: true })
    writeFileSync(join(dir, 'docs', 'guide.md'), '# Guide')
    writeFileSync(join(dir, 'docs', 'tree-view.md'), '# Notes')
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/tree?path=docs'))
    expect(res.status).toBe(200)
    const body = await res.json() as Array<{ name: string; path: string; type: 'file' | 'dir' }>
    expect(body).toEqual([
      { name: 'guide.md', path: 'docs/guide.md', type: 'file', localOnly: false, syncState: 'local-uncommitted' },
      { name: 'tree-view.md', path: 'docs/tree-view.md', type: 'file', localOnly: false, syncState: 'local-uncommitted' },
    ])
  })

  it('GET /api/tree includes ignored local entries with localOnly metadata', async () => {
    writeFileSync(join(dir, '.gitignore'), 'ignored.txt\n')
    writeFileSync(join(dir, 'ignored.txt'), 'local only')
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/tree'))
    expect(res.status).toBe(200)
    const body = await res.json() as Array<{ path: string; localOnly?: boolean }>
    expect(body).toContainEqual(expect.objectContaining({ path: 'ignored.txt', localOnly: true }))
  })

  it('POST /api/folder creates a folder visible through GET /api/tree', async () => {
    const repo = makeGitRepo()
    try {
      const app = createApp(repo.dir)
      const createRes = await app.fetch(new Request('http://localhost/api/folder', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ parentPath: '', name: 'notes' }),
      }))
      expect(createRes.status).toBe(201)

      const treeRes = await app.fetch(new Request('http://localhost/api/tree'))
      expect(treeRes.status).toBe(200)
      const tree = await treeRes.json() as Array<{ path: string; type: string }>
      expect(tree).toContainEqual(expect.objectContaining({ path: 'notes', type: 'dir' }))
    } finally {
      repo.cleanup()
    }
  })

  it('previews and deletes folders through the public folder endpoints', async () => {
    const repo = makeGitRepo()
    try {
      mkdirSync(join(repo.dir, 'docs'))
      writeFileSync(join(repo.dir, 'docs', 'guide.md'), '# Guide')
      mkdirSync(join(repo.dir, 'docs', 'nested'))
      writeFileSync(join(repo.dir, 'docs', 'nested', 'deep.md'), '# Deep')

      const app = createApp(repo.dir)
      const previewRes = await app.fetch(new Request(`http://localhost/api/folder/delete-preview?path=${encodeURIComponent('docs')}`))
      expect(previewRes.status).toBe(200)
      const preview = await previewRes.json() as { fileCount: number; folderCount: number; impactToken: string; name: string }
      expect(preview.fileCount).toBe(2)
      expect(preview.name).toBe('docs')
      expect(preview.impactToken).toEqual(expect.any(String))

      const deleteRes = await app.fetch(new Request('http://localhost/api/folder', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          path: 'docs',
          confirmationName: 'docs',
          previewFileCount: preview.fileCount,
          previewFolderCount: preview.folderCount,
          previewImpactToken: preview.impactToken,
        }),
      }))
      expect(deleteRes.status).toBe(200)

      const treeRes = await app.fetch(new Request('http://localhost/api/tree'))
      const tree = await treeRes.json() as Array<{ path: string }>
      expect(tree.some((entry) => entry.path === 'docs')).toBe(false)
    } finally {
      repo.cleanup()
    }
  })

  it('GET /api/search includes ignored local matches with localOnly metadata', async () => {
    writeFileSync(join(dir, '.gitignore'), 'ignored.txt\n')
    writeFileSync(join(dir, 'ignored.txt'), 'search me locally')
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/search?query=ignored&mode=name'))
    expect(res.status).toBe(200)
    const body = await res.json() as { results: Array<{ path: string; localOnly?: boolean }> }
    expect(body.results).toContainEqual(expect.objectContaining({ path: 'ignored.txt', localOnly: true }))
  })

  it('GET /unknown-path returns index.html SPA fallback', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/some/spa/route'))
    expect(res.status).toBe(200)
  })

  it('GET /api/folder/browse returns folder metadata for picker mode', async () => {
    const app = createApp('')
    const res = await app.fetch(new Request('http://localhost/api/folder/browse'))
    expect(res.status).toBe(200)
    const body = await res.json() as { currentPath: string; entries: unknown[] }
    expect(body.currentPath).toBe(process.cwd())
    expect(Array.isArray(body.entries)).toBe(true)
  })

  it('GET /api/info opens a non-git startup folder as an active folder root', async () => {
    const nonGitDir = mkdtempSync(join(tmpdir(), 'gitlocal-non-git-'))
    try {
      const app = createApp(nonGitDir)
      const res = await app.fetch(new Request('http://localhost/api/info'))
      expect(res.status).toBe(200)
      const body = await res.json() as { pickerMode: boolean; path: string; isGitRepo: boolean; version: string; rootEntryCount: number }
      expect(body.pickerMode).toBe(false)
      expect(body.isGitRepo).toBe(false)
      expect(body.path).toBe(realpathSync(nonGitDir))
      expect(body.rootEntryCount).toBe(0)
      expect(body.version).toBe(APP_VERSION.version)
    } finally {
      rmSync(nonGitDir, { recursive: true, force: true })
    }
  })

  it('GET /api/tree and /api/file browse a non-git folder root', async () => {
    const nonGitDir = mkdtempSync(join(tmpdir(), 'gitlocal-folder-root-'))
    try {
      mkdirSync(join(nonGitDir, 'docs'))
      writeFileSync(join(nonGitDir, 'README.md'), '# Plain Folder')
      writeFileSync(join(nonGitDir, 'docs', 'guide.md'), '# Guide')

      const app = createApp(nonGitDir)
      const treeRes = await app.fetch(new Request('http://localhost/api/tree'))
      expect(treeRes.status).toBe(200)
      const tree = await treeRes.json() as Array<{ name: string; path: string; type: 'file' | 'dir'; localOnly?: boolean }>
      expect(tree).toEqual([
        { name: 'docs', path: 'docs', type: 'dir', localOnly: true },
        { name: 'README.md', path: 'README.md', type: 'file', localOnly: true },
      ])

      const fileRes = await app.fetch(new Request('http://localhost/api/file?path=README.md'))
      expect(fileRes.status).toBe(200)
      const file = await fileRes.json() as { content: string; editable: boolean; revisionToken: string }
      expect(file.content).toBe('# Plain Folder')
      expect(file.editable).toBe(true)
      expect(file.revisionToken).toEqual(expect.any(String))
    } finally {
      rmSync(nonGitDir, { recursive: true, force: true })
    }
  })

  it('POST /api/repo/parent-folder opens the parent of a repository in the folder view', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/repo/parent-folder', {
      method: 'POST',
    }))
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; rootPath: string; openMode: string }
    expect(body.ok).toBe(true)
    expect(body.rootPath).toBe(realpathSync(dirname(dir)))
    expect(body.openMode).toBe('folder')

    const infoRes = await app.fetch(new Request('http://localhost/api/info'))
    const infoBody = await infoRes.json() as { pickerMode: boolean; isGitRepo: boolean; path: string }
    expect(infoBody.pickerMode).toBe(false)
    expect(infoBody.isGitRepo).toBe(false)
    expect(infoBody.path).toBe(realpathSync(dirname(dir)))
  })

  it('POST /api/repo/parent-folder refuses to navigate above the true filesystem root', async () => {
    const app = createApp('/')
    const res = await app.fetch(new Request('http://localhost/api/repo/parent-folder', {
      method: 'POST',
    }))
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; error: string }
    expect(body.ok).toBe(false)
    expect(body.error).toBe('GitLocal is already at the root of the file system.')
  })

  it('GET /api/repo/location returns the zero-value shape when no repository is open', async () => {
    const app = createApp('')
    const res = await app.fetch(new Request('http://localhost/api/repo/location'))
    expect(res.status).toBe(200)
    const body = await res.json() as { repositoryRootPath: string; isRepositoryRoot: boolean; homeReadmePath: string; atFilesystemRoot: boolean }
    expect(body).toEqual({ repositoryRootPath: '', isRepositoryRoot: false, homeReadmePath: '', atFilesystemRoot: false })
  })

  it('GET /api/repo/location resolves the opened repository root and its home README', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/repo/location'))
    expect(res.status).toBe(200)
    const body = await res.json() as { repositoryRootPath: string; isRepositoryRoot: boolean; homeReadmePath: string; atFilesystemRoot: boolean }
    expect(realpathSync(body.repositoryRootPath)).toBe(realpathSync(dir))
    expect(body.isRepositoryRoot).toBe(true)
    expect(body.homeReadmePath).toMatch(/readme/i)
    expect(body.atFilesystemRoot).toBe(false)
  })

  it('GET /api/repo/location resolves a nested sub-repository root, not the outer opened repository', async () => {
    const outer = makeGitRepo()
    const innerDir = join(outer.dir, 'vendor', 'inner-repo')

    try {
      mkdirSync(innerDir, { recursive: true })
      spawnSync('git', ['init'], { cwd: innerDir })
      spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: innerDir })
      spawnSync('git', ['config', 'user.name', 'Test User'], { cwd: innerDir })
      writeFileSync(join(innerDir, 'README.md'), '# Inner Repo')
      mkdirSync(join(innerDir, 'src'))
      writeFileSync(join(innerDir, 'src', 'file.txt'), 'b')
      spawnSync('git', ['add', '.'], { cwd: innerDir })
      spawnSync('git', ['commit', '-m', 'init'], { cwd: innerDir })

      const app = createApp(outer.dir)
      const res = await app.fetch(new Request('http://localhost/api/repo/location?path=vendor/inner-repo/src'))
      expect(res.status).toBe(200)
      const body = await res.json() as { repositoryRootPath: string; isRepositoryRoot: boolean; homeReadmePath: string }
      expect(realpathSync(body.repositoryRootPath)).toBe(realpathSync(innerDir))
      expect(body.isRepositoryRoot).toBe(false)
      expect(body.homeReadmePath).toBe('README.md')

      const vendorRes = await app.fetch(new Request('http://localhost/api/repo/location?path=vendor'))
      const vendorBody = await vendorRes.json() as { repositoryRootPath: string; isRepositoryRoot: boolean; homeReadmePath: string }
      expect(realpathSync(vendorBody.repositoryRootPath)).toBe(realpathSync(outer.dir))
      expect(vendorBody.isRepositoryRoot).toBe(false)
    } finally {
      outer.cleanup()
    }
  })

  it('GET /api/repo/location reports no home README when the repository root has none', async () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'gitlocal-location-no-readme-'))
    spawnSync('git', ['init'], { cwd: emptyDir })
    spawnSync('git', ['config', 'user.email', 'test@test.com'], { cwd: emptyDir })
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: emptyDir })
    writeFileSync(join(emptyDir, 'main.ts'), '')
    spawnSync('git', ['add', '.'], { cwd: emptyDir })
    spawnSync('git', ['commit', '-m', 'init'], { cwd: emptyDir })

    try {
      const app = createApp(emptyDir)
      const res = await app.fetch(new Request('http://localhost/api/repo/location'))
      const body = await res.json() as { repositoryRootPath: string; homeReadmePath: string }
      expect(body.homeReadmePath).toBe('')
    } finally {
      rmSync(emptyDir, { recursive: true, force: true })
    }
  })

  it('POST /api/repo/open updates repo path', async () => {
    const app = createApp('')
    const res = await app.fetch(new Request('http://localhost/api/repo/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: dir }),
    }))
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(true)
  })

  it('POST /api/branches/switch returns confirmation details for dirty working trees', async () => {
    const repo = makeGitRepo()

    try {
      const currentBranch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: repo.dir,
        encoding: 'utf-8',
      }).stdout.trim()
      spawnSync('git', ['checkout', '-b', 'feature-switch'], { cwd: repo.dir })
      writeFileSync(join(repo.dir, 'feature-switch.txt'), 'feature')
      spawnSync('git', ['add', '.'], { cwd: repo.dir })
      spawnSync('git', ['commit', '-m', 'feature switch'], { cwd: repo.dir })
      spawnSync('git', ['checkout', currentBranch], { cwd: repo.dir })
      writeFileSync(join(repo.dir, 'README.md'), '# Dirty')

      const app = createApp(repo.dir)
      const res = await app.fetch(new Request('http://localhost/api/branches/switch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: 'feature-switch', resolution: 'preview' }),
      }))
      expect(res.status).toBe(409)
      const body = await res.json() as { status: string; trackedChangeCount: number }
      expect(body.status).toBe('confirmation-required')
      expect(body.trackedChangeCount).toBeGreaterThan(0)
    } finally {
      repo.cleanup()
    }
  })

  it('POST /api/branches/switch creates a local tracking branch from a remote-only branch', async () => {
    const repo = makeGitRepo()
    const remote = makeBareRepo()

    try {
      const currentBranch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: repo.dir,
        encoding: 'utf-8',
      }).stdout.trim()
      spawnSync('git', ['remote', 'add', 'origin', remote.dir], { cwd: repo.dir })
      spawnSync('git', ['push', '-u', 'origin', currentBranch], { cwd: repo.dir })
      spawnSync('git', ['checkout', '-b', 'release'], { cwd: repo.dir })
      writeFileSync(join(repo.dir, 'release.txt'), 'release')
      spawnSync('git', ['add', '.'], { cwd: repo.dir })
      spawnSync('git', ['commit', '-m', 'release'], { cwd: repo.dir })
      spawnSync('git', ['push', '-u', 'origin', 'release'], { cwd: repo.dir })
      spawnSync('git', ['checkout', currentBranch], { cwd: repo.dir })
      spawnSync('git', ['branch', '-D', 'release'], { cwd: repo.dir })
      spawnSync('git', ['fetch', 'origin'], { cwd: repo.dir })

      const app = createApp(repo.dir)
      const res = await app.fetch(new Request('http://localhost/api/branches/switch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: 'origin/release', resolution: 'preview' }),
      }))

      expect(res.status).toBe(200)
      const body = await res.json() as { status: string; currentBranch: string; createdTrackingBranch?: string }
      expect(body.status).toBe('switched')
      expect(body.currentBranch).toBe('release')
      expect(body.createdTrackingBranch).toBe('release')
    } finally {
      repo.cleanup()
      remote.cleanup()
    }
  })

  it('supports setup bootstrap routes for create-folder, init, and clone', async () => {
    const parentDir = mkdtempSync(join(tmpdir(), 'gitlocal-bootstrap-'))

    try {
      const app = createApp('')

      const createRes = await app.fetch(new Request('http://localhost/api/folder/create-child', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ parentPath: parentDir, name: 'child' }),
      }))
      expect(createRes.status).toBe(200)
      const createBody = await createRes.json() as { ok: boolean; path: string }
      expect(createBody.ok).toBe(true)
      expect(existsSync(createBody.path)).toBe(true)

      const initRes = await app.fetch(new Request('http://localhost/api/folder/init-repository', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: createBody.path }),
      }))
      expect(initRes.status).toBe(200)
      const initBody = await initRes.json() as { ok: boolean }
      expect(initBody.ok).toBe(true)

      const cloneRes = await app.fetch(new Request('http://localhost/api/folder/clone-repository', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ parentPath: parentDir, name: 'clone-target', repositoryUrl: dir }),
      }))
      expect(cloneRes.status).toBe(200)
      const cloneBody = await cloneRes.json() as { ok: boolean; path: string }
      expect(cloneBody.ok).toBe(true)
      expect(existsSync(join(cloneBody.path, '.git'))).toBe(true)
    } finally {
      rmSync(parentDir, { recursive: true, force: true })
    }
  })

  it('supports updating the repository-local git identity', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/git/identity', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Integration User',
        email: 'integration@example.com',
      }),
    }))

    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; user: { name: string; email: string; source: string } }
    expect(body.ok).toBe(true)
    expect(body.user).toEqual({
      name: 'Integration User',
      email: 'integration@example.com',
      source: 'local',
    })
    expect(spawnSync('git', ['config', '--local', 'user.email'], { cwd: dir, encoding: 'utf-8' }).stdout.trim()).toBe('integration@example.com')
    expect(existsSync(join(dir, '.env'))).toBe(false)
  })

  it('GET /api/sync returns sync metadata for the current file path', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/sync?path=README.md'))
    expect(res.status).toBe(200)
    const body = await res.json() as { currentPath: string; workingTreeRevision: string; pathSyncState: string; repoSync: { mode: string } }
    expect(body.currentPath).toBe('README.md')
    expect(body.workingTreeRevision).toBeTruthy()
    expect(body.pathSyncState).toBe('clean')
    expect(body.repoSync.mode).toBeTruthy()
  })

  it('GET /api/sync respects an explicitly requested branch', async () => {
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/sync?branch=main'))
    expect(res.status).toBe(200)
    const body = await res.json() as { branch: string }
    expect(body.branch).toBe('main')
  })

  it('GET /api/sync handles missing repositories safely', async () => {
    const app = createApp('')
    const res = await app.fetch(new Request('http://localhost/api/sync'))
    expect(res.status).toBe(200)
    const body = await res.json() as { repoPath: string; fileStatus: string; repoSync: { mode: string } }
    expect(body.repoPath).toBe('')
    expect(body.fileStatus).toBe('unavailable')
    expect(body.repoSync.mode).toBe('unavailable')
  })

  it('POST /api/git/commit creates a local commit', async () => {
    writeFileSync(join(dir, 'README.md'), '# Integration commit')
    const app = createApp(dir)
    const res = await app.fetch(new Request('http://localhost/api/git/commit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'integration commit' }),
    }))

    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; status: string; shortHash?: string }
    expect(body.ok).toBe(true)
    expect(body.status).toBe('committed')
    expect(body.shortHash).toBeTruthy()
    expect(spawnSync('git', ['log', '-1', '--pretty=%s'], { cwd: dir, encoding: 'utf-8' }).stdout.trim()).toBe('integration commit')
  })

  it('supports create, update, and delete through /api/file mutation routes', async () => {
    const app = createApp(dir)

    const createRes = await app.fetch(new Request('http://localhost/api/file', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'docs/notes.md', content: '# Draft' }),
    }))
    expect(createRes.status).toBe(201)

    const readCreated = await app.fetch(new Request('http://localhost/api/file?path=docs%2Fnotes.md'))
    const createdBody = await readCreated.json() as { content: string; revisionToken: string }
    expect(createdBody.content).toContain('# Draft')
    expect(createdBody.revisionToken).toBeTruthy()

    const updateRes = await app.fetch(new Request('http://localhost/api/file', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: 'docs/notes.md',
        content: '# Updated Draft',
        revisionToken: createdBody.revisionToken,
      }),
    }))
    expect(updateRes.status).toBe(200)

    const reread = await app.fetch(new Request('http://localhost/api/file?path=docs%2Fnotes.md'))
    const rereadBody = await reread.json() as { revisionToken: string }

    const deleteRes = await app.fetch(new Request('http://localhost/api/file', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: 'docs/notes.md',
        revisionToken: rereadBody.revisionToken,
      }),
    }))
    expect(deleteRes.status).toBe(200)

    const missingRes = await app.fetch(new Request('http://localhost/api/file?path=docs%2Fnotes.md'))
    expect(missingRes.status).toBe(404)
  })

  it('classifies unhandled filesystem errors into a structured envelope (NOT_FOUND, PERMISSION_DENIED, UNAVAILABLE, UNKNOWN)', () => {
    const enoent = Object.assign(new Error('boom'), { code: 'ENOENT' })
    expect(classifyServerError(enoent)).toEqual({
      error: 'The requested path could not be found.',
      code: 'NOT_FOUND',
    })

    const eacces = Object.assign(new Error('boom'), { code: 'EACCES' })
    expect(classifyServerError(eacces)).toEqual({
      error: 'Permission was denied while accessing this path.',
      code: 'PERMISSION_DENIED',
    })

    const eperm = Object.assign(new Error('boom'), { code: 'EPERM' })
    expect(classifyServerError(eperm)).toEqual({
      error: 'Permission was denied while accessing this path.',
      code: 'PERMISSION_DENIED',
    })

    const ebusy = Object.assign(new Error('boom'), { code: 'EBUSY' })
    expect(classifyServerError(ebusy)).toEqual({
      error: 'This path is currently unavailable.',
      code: 'UNAVAILABLE',
    })

    expect(classifyServerError(new Error('no code here'))).toEqual({
      error: 'An unexpected error occurred.',
      code: 'UNKNOWN',
    })
  })

  it.skipIf(permissionsIgnored)('createApp falls back to the picker instead of opening a folder that is unreadable from the start', () => {
    if (platform() === 'win32') return // chmod-based permission denial is not meaningful on Windows

    const unreadableDir = mkdtempSync(join(tmpdir(), 'gitlocal-unreadable-'))
    chmodSync(unreadableDir, 0o000)
    try {
      createApp(unreadableDir)
      expect(getRepoPath()).toBe('')
      expect(getPickerPath()).not.toBe(unreadableDir)
    } finally {
      chmodSync(unreadableDir, 0o755)
      rmSync(unreadableDir, { recursive: true, force: true })
    }
  })

  it.skipIf(permissionsIgnored)('GET /api/tree returns the structured PERMISSION_DENIED envelope when the open folder becomes unreadable mid-session', async () => {
    if (platform() === 'win32') return // chmod-based permission denial is not meaningful on Windows

    const unreadableDir = mkdtempSync(join(tmpdir(), 'gitlocal-unreadable-'))
    try {
      // Becomes unreadable only *after* createApp already committed to it — simulating a
      // permission change or drive disconnect during a long-running session, which the
      // startup-time os-default fallback check (see the test above) cannot catch in advance.
      const app = createApp(unreadableDir)
      chmodSync(unreadableDir, 0o000)
      const res = await app.fetch(new Request('http://localhost/api/tree'))
      expect(res.status).toBe(500)
      const body = await res.json() as { error: string; code: string }
      expect(body.code).toBe('PERMISSION_DENIED')
      expect(body.error).toBe('Permission was denied while accessing this path.')
    } finally {
      chmodSync(unreadableDir, 0o755)
      rmSync(unreadableDir, { recursive: true, force: true })
    }
  })
})

describe('Server startup path detection', () => {
  let originalCwd: string
  let dir: string
  let repoCleanup: () => void

  beforeAll(() => {
    originalCwd = process.cwd()
    const repo = makeGitRepo()
    dir = repo.dir
    repoCleanup = repo.cleanup
  })

  afterAll(() => {
    chdir(originalCwd)
    repoCleanup?.()
  })

  it('opens the current working directory as a repo when launched without an explicit path', async () => {
    chdir(dir)
    const app = createApp('', { detectCurrentRepoOnEmptyPath: true })
    const res = await app.fetch(new Request('http://localhost/api/info'))
    expect(res.status).toBe(200)
    const body = await res.json() as { pickerMode: boolean; isGitRepo: boolean; path: string }
    expect(body.pickerMode).toBe(false)
    expect(body.isGitRepo).toBe(true)
    expect(realpathSync(body.path)).toBe(realpathSync(dir))
  })
})

describe('getRepoPath / setRepoPath', () => {
  it('setRepoPath updates the value returned by getRepoPath', () => {
    setRepoPath('/tmp/test-repo')
    expect(getRepoPath()).toBe('/tmp/test-repo')
    setRepoPath('')
  })
})
