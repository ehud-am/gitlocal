import { useState, type ComponentProps } from 'react'
import { api } from '../services/api'
import { getErrorMessage } from '../lib/app-helpers'
import type { FolderDeleteDialog } from '../components/AppDialogs'
import type { FolderOperationResult } from '../types'

/** State and actions of the "Delete folder?" dialog, kept out of App. */
export function useFolderDeleteDialog(
  onError: (message: string) => void,
  onDeleted: (deletedPath: string, result: FolderOperationResult) => Promise<void> | void,
): { open: (path: string) => Promise<void>; dialogProps: ComponentProps<typeof FolderDeleteDialog> } {
  const [preview, setPreview] = useState<FolderOperationResult | null>(null)
  const [confirmationName, setConfirmationName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function open(path: string): Promise<void> {
    setPending(true)
    setError('')
    setConfirmationName('')
    try {
      setPreview(await api.getFolderDeletePreview(path))
    } catch (previewError) {
      onError(getErrorMessage(previewError, 'Could not inspect the folder before deletion.'))
    } finally {
      setPending(false)
    }
  }

  function close(): void {
    if (pending) return
    setPreview(null)
    setConfirmationName('')
    setError('')
  }

  async function submit(): Promise<void> {
    if (!preview) return
    setPending(true)
    setError('')
    try {
      const result = await api.deleteFolder({
        path: preview.path,
        confirmationName,
        previewFileCount: preview.fileCount ?? 0,
        previewFolderCount: preview.folderCount ?? 0,
        previewImpactToken: preview.impactToken ?? '',
      })
      setPreview(null)
      setConfirmationName('')
      await onDeleted(preview.path, result)
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Could not delete the folder.'))
    } finally {
      setPending(false)
    }
  }

  return {
    open,
    dialogProps: {
      open: Boolean(preview),
      pending,
      error,
      path: preview?.path ?? '',
      name: preview?.name ?? '',
      fileCount: preview?.fileCount ?? 0,
      folderCount: preview?.folderCount ?? 0,
      message: preview?.message ?? '',
      confirmationName,
      onOpenChange: (next) => {
        if (!next) close()
      },
      onConfirmationNameChange: setConfirmationName,
      onCancel: close,
      onDelete: () => { void submit() },
    },
  }
}
