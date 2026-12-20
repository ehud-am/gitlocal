import type { Context } from 'hono'
import { isAbsolute } from 'node:path'
import { isWorkingTreeBranch } from '../git/git-run.js'
import { normalizeRepoRelativePath, resolveCurrentBranch } from '../git/paths.js'
import { cloneRepositoryInto, countWorkingTreeFolderImpact, createWorkingTreeFolder, deleteWorkingTreeFolder, getRepoParentPath, initializeGitRepository, listWorkingTreeDirectoryEntries, withEntryStats } from '../git/working-tree.js'
import { rememberStartupFolder } from '../services/startup-preferences.js'
import { blockedMutationResponse } from './mutation-response.js'
import type {
  FolderCloneRepositoryRequest,
  FolderCreateRequest,
  FolderDeleteRequest,
  FolderInitRepositoryRequest,
  FolderOperation,
  FolderOperationResult,
  FolderOperationStatus,
} from '../types.js'

type Variables = { repoPath: string; pickerPath: string }

function getActionError(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message
  /* v8 ignore next -- helpers always throw Error instances, this is defensive */
  return fallback
}

function folderMutationBlocked(
  operation: FolderOperation,
  path: string,
  message: string,
  status: number,
  parentPath = '',
  resultStatus: FolderOperationStatus = 'blocked',
): Response {
  return blockedMutationResponse(
    {
      ok: false,
      operation,
      path,
      status: resultStatus,
      message,
      parentPath,
    },
    status,
  )
}

function isFilesystemError(error: unknown): boolean {
  return error instanceof Error && typeof (error as NodeJS.ErrnoException).code === 'string'
}

function hasDeletePreviewImpact(payload: FolderDeleteRequest): boolean {
  return Number.isInteger(payload.previewFileCount)
    && payload.previewFileCount >= 0
    && Number.isInteger(payload.previewFolderCount)
    && payload.previewFolderCount >= 0
    && typeof payload.previewImpactToken === 'string'
    && payload.previewImpactToken.length > 0
}

function buildDeleteWarning(name: string, fileCount: number, folderCount: number): string {
  const fileText = fileCount === 1 ? '1 file' : `${fileCount} files`
  const folderText = folderCount === 1 ? '1 nested folder' : `${folderCount} nested folders`
  return `This will permanently delete ${name} and all of its contents, including ${fileText} and ${folderText}.`
}

export async function createFolderHandler(c: Context<{ Variables: Variables }>): Promise<Response> {
  const repoPath = c.get('repoPath')
  if (!repoPath) return c.json({ error: 'No folder loaded' }, 400)

  const branch = resolveCurrentBranch(repoPath)
  /* v8 ignore next 3 -- folder creation always targets the current working tree */
  if (!isWorkingTreeBranch(repoPath, branch)) {
    return folderMutationBlocked('create-folder', '', 'Folder creation is only available on the current working tree.', 409)
  }

  const payload = (await c.req.json().catch(() => ({}))) as FolderCreateRequest
  const parentPath = normalizeRepoRelativePath(payload.parentPath ?? '')

  try {
    const path = createWorkingTreeFolder(repoPath, parentPath, payload.name ?? '')
    const result: FolderOperationResult = {
      ok: true,
      operation: 'create-folder',
      path,
      parentPath,
      status: 'created',
      message: 'Folder created successfully.',
      name: path.split('/').at(-1) ?? path,
    }
    return c.json(result, 201)
  } catch (error) {
    const failed = isFilesystemError(error)
    return folderMutationBlocked(
      'create-folder',
      parentPath,
      /* v8 ignore next -- filesystem helpers throw Error instances */
      error instanceof Error ? error.message : 'Failed to create the folder.',
      failed ? 500 : 400,
      parentPath,
      failed ? 'failed' : 'blocked',
    )
  }
}

export async function folderDeletePreviewHandler(c: Context<{ Variables: Variables }>): Promise<Response> {
  const repoPath = c.get('repoPath')
  if (!repoPath) return c.json({ error: 'No folder loaded' }, 400)

  const branch = resolveCurrentBranch(repoPath, c.req.query('branch'))
  if (!isWorkingTreeBranch(repoPath, branch)) {
    return folderMutationBlocked('preview-delete-folder', '', 'Folder deletion is only available on the current working tree.', 409)
  }

  const path = normalizeRepoRelativePath(c.req.query('path') ?? '')
  try {
    const impact = countWorkingTreeFolderImpact(repoPath, path)
    const result: FolderOperationResult = {
      ok: true,
      operation: 'preview-delete-folder',
      status: 'previewed',
      message: buildDeleteWarning(impact.name, impact.fileCount, impact.folderCount),
      ...impact,
    }
    return c.json(result)
  } catch (error) {
    return folderMutationBlocked(
      'preview-delete-folder',
      path,
      /* v8 ignore next -- filesystem helpers throw Error instances */
      error instanceof Error ? error.message : 'Failed to inspect the folder.',
      400,
      getRepoParentPath(path),
    )
  }
}

export async function folderInitRepositoryHandler(c: Context<{ Variables: Variables }>): Promise<Response> {
  let payload: FolderInitRepositoryRequest
  try {
    payload = await c.req.json<FolderInitRepositoryRequest>()
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON body.' }, 400)
  }

  try {
    const path = initializeGitRepository(payload.path ?? '')
    rememberStartupFolder(path, 'picker-open')
    return c.json({
      ok: true,
      error: '',
      path,
      message: 'Git repository initialized successfully.',
    })
  } catch (error) {
    return c.json(
      {
        ok: false,
        error: getActionError(error, 'Failed to initialize the repository.'),
      },
      isFilesystemError(error) ? 500 : 400,
    )
  }
}

export async function folderCloneRepositoryHandler(c: Context<{ Variables: Variables }>): Promise<Response> {
  let payload: FolderCloneRepositoryRequest
  try {
    payload = await c.req.json<FolderCloneRepositoryRequest>()
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON body.' }, 400)
  }

  try {
    const path = cloneRepositoryInto(
      payload.parentPath ?? '',
      /* v8 ignore next -- request validation tests pass an object even when fields are missing */
      payload.name ?? '',
      /* v8 ignore next -- request validation tests pass an object even when fields are missing */
      payload.repositoryUrl ?? '',
    )
    rememberStartupFolder(path, 'picker-open')
    return c.json({
      ok: true,
      error: '',
      path,
      message: 'Repository cloned successfully.',
    })
  } catch (error) {
    return c.json(
      {
        ok: false,
        error: getActionError(error, 'Failed to clone the repository.'),
      },
      isFilesystemError(error) ? 500 : 400,
    )
  }
}

export async function deleteFolderHandler(c: Context<{ Variables: Variables }>): Promise<Response> {
  const repoPath = c.get('repoPath')
  if (!repoPath) return c.json({ error: 'No folder loaded' }, 400)

  const branch = resolveCurrentBranch(repoPath, c.req.query('branch'))
  if (!isWorkingTreeBranch(repoPath, branch)) {
    return folderMutationBlocked('delete-folder', '', 'Folder deletion is only available on the current working tree.', 409)
  }

  const payload = (await c.req.json().catch(() => ({}))) as FolderDeleteRequest
  const path = normalizeRepoRelativePath(payload.path ?? '')
  /* v8 ignore next -- split().at(-1) always returns a string for normalized paths */
  const expectedName = path.split('/').at(-1) ?? ''
  if (!expectedName || payload.confirmationName !== expectedName) {
    return folderMutationBlocked(
      'delete-folder',
      path,
      'Type the exact folder name to confirm deletion.',
      409,
      getRepoParentPath(path),
    )
  }

  try {
    const previewImpact = countWorkingTreeFolderImpact(repoPath, path)
    if (
      !hasDeletePreviewImpact(payload)
      || payload.previewFileCount !== previewImpact.fileCount
      || payload.previewFolderCount !== previewImpact.folderCount
      || payload.previewImpactToken !== previewImpact.impactToken
    ) {
      return folderMutationBlocked(
        'delete-folder',
        path,
        'The folder contents changed after the preview. Refresh the delete confirmation before deleting.',
        409,
        previewImpact.parentPath,
      )
    }

    const impact = deleteWorkingTreeFolder(repoPath, path)
    const result: FolderOperationResult = {
      ok: true,
      operation: 'delete-folder',
      status: 'deleted',
      message: 'Folder deleted successfully.',
      ...impact,
    }
    return c.json(result)
  } catch (error) {
    const failed = isFilesystemError(error)
    return folderMutationBlocked(
      'delete-folder',
      path,
      /* v8 ignore next -- filesystem helpers throw Error instances */
      error instanceof Error ? error.message : 'Failed to delete the folder.',
      failed ? 500 : 400,
      getRepoParentPath(path),
      failed ? 'failed' : 'blocked',
    )
  }
}

// Lists any folder by absolute path, without git state: the sidebar uses it for the folders
// around the open folder (the place you opened GitLocal at, when you have since walked into a
// repository inside it). Entry paths are the entry names.
export async function folderListHandler(c: Context<{ Variables: Variables }>): Promise<Response> {
  const path = c.req.query('path') ?? ''
  if (!isAbsolute(path)) return c.json({ error: 'An absolute folder path is required.' }, 400)
  return c.json(withEntryStats(path, listWorkingTreeDirectoryEntries(path)).map((node) => ({ ...node, localOnly: false })))
}
