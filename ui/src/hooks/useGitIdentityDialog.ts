import { useState, type ComponentProps } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { api } from '../services/api'
import { getErrorMessage } from '../lib/app-helpers'
import type { GitIdentityDialog } from '../components/AppDialogs'
import type { GitUserIdentity, RepoInfo, SshKeyCandidate } from '../types'

/** State and actions of the "Edit Repository Git Identity" dialog, kept out of App. */
export function useGitIdentityDialog(
  info: RepoInfo | undefined,
  queryClient: QueryClient,
  onSaved: (message: string) => void,
): { open: () => void; dialogProps: ComponentProps<typeof GitIdentityDialog> } {
  const [isOpen, setIsOpen] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [sshKeyPath, setSshKeyPath] = useState('')
  const [sshKeys, setSshKeys] = useState<SshKeyCandidate[]>([])
  const [sshKeysMessage, setSshKeysMessage] = useState('')
  const [sshKeysPending, setSshKeysPending] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function loadSshKeys(): Promise<void> {
    setSshKeysPending(true)
    setSshKeysMessage('')
    try {
      const keys = await api.getGitIdentitySshKeys()
      setSshKeys(keys.keys)
      setSshKeysMessage(keys.message)
    } catch (loadError) {
      setSshKeys([])
      setSshKeysMessage(getErrorMessage(loadError, 'Could not load SSH key options.'))
    } finally {
      setSshKeysPending(false)
    }
  }

  function open(): void {
    const gitUser = info?.gitContext?.user
    setName(gitUser?.name ?? '')
    setEmail(gitUser?.email ?? '')
    setSshKeyPath(gitUser?.sshKeyPath ?? '')
    setError('')
    setIsOpen(true)
    void loadSshKeys()
  }

  function close(): void {
    if (pending) return
    setIsOpen(false)
    setError('')
  }

  async function save(): Promise<void> {
    const trimmedName = name.trim()
    const trimmedEmail = email.trim()
    const trimmedKeyPath = sshKeyPath.trim()

    if (Boolean(trimmedName) !== Boolean(trimmedEmail)) {
      setError('Git name and email must both be set or both be cleared.')
      return
    }

    setPending(true)
    setError('')
    try {
      if (trimmedKeyPath) await api.validateGitIdentitySshKey(trimmedKeyPath)
      const result = await api.updateGitIdentity({ name: trimmedName, email: trimmedEmail, sshKeyPath: trimmedKeyPath })
      const user = result.user as GitUserIdentity | null
      queryClient.setQueryData<RepoInfo>(['info'], (previous) =>
        previous ? { ...previous, gitContext: { user, remote: previous.gitContext?.remote ?? null } } : previous,
      )
      queryClient.setQueryData(['git-context'], { user, remote: info?.gitContext?.remote ?? null })
      setIsOpen(false)
      onSaved(result.message)
    } catch (saveError) {
      setError(getErrorMessage(saveError, 'Could not update the repository-local Git identity.'))
    } finally {
      setPending(false)
    }
  }

  return {
    open,
    dialogProps: {
      open: isOpen,
      pending,
      error,
      name,
      email,
      sshKeyPath,
      sshKeys,
      sshKeysMessage,
      sshKeysPending,
      onOpenChange: (next) => {
        if (!pending) setIsOpen(next)
      },
      onNameChange: setName,
      onEmailChange: setEmail,
      onSshKeyPathChange: setSshKeyPath,
      onCancel: close,
      onSave: () => { void save() },
    },
  }
}
