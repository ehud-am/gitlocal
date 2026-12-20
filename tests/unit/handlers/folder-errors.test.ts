import { afterAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

function filesystemError(): NodeJS.ErrnoException {
  return Object.assign(new Error('disk is read-only'), { code: 'EROFS' })
}

vi.mock('../../../src/git/working-tree.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/git/working-tree.js')>(),
  createWorkingTreeFolder: vi.fn(() => { throw filesystemError() }),
  initializeGitRepository: vi.fn(() => { throw filesystemError() }),
  cloneRepositoryInto: vi.fn(() => { throw filesystemError() }),
}))

const { createApp } = await import('../../../src/server.js')

describe('folder handlers report filesystem failures as server errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gitlocal-folder-errors-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  async function post(path: string, body: unknown): Promise<Response> {
    return createApp(dir).fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }))
  }

  it('returns 500 with the error for create, init and clone', async () => {
    const created = await post('/api/folder', { parentPath: '', name: 'child' })
    expect(created.status).toBe(500)
    expect(await created.json()).toMatchObject({ ok: false, status: 'failed', message: 'disk is read-only' })

    const initialized = await post('/api/folder/init-repository', { path: dir })
    expect(initialized.status).toBe(500)
    expect(await initialized.json()).toMatchObject({ ok: false, error: 'disk is read-only' })

    const cloned = await post('/api/folder/clone-repository', { parentPath: dir, name: 'x', repositoryUrl: 'https://example.com/r.git' })
    expect(cloned.status).toBe(500)
    expect(await cloned.json()).toMatchObject({ ok: false, error: 'disk is read-only' })
  })
})
