import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useGitIdentityDialog } from './useGitIdentityDialog'
import type { RepoInfo } from '../types'

vi.mock('../services/api', () => ({
  api: {
    getGitIdentitySshKeys: vi.fn(),
    validateGitIdentitySshKey: vi.fn(),
    updateGitIdentity: vi.fn(),
  },
}))

import { api } from '../services/api'

const info = {
  name: 'repo',
  path: '/repo',
  currentBranch: 'main',
  isGitRepo: true,
  pickerMode: false,
  version: '0.0.0',
  hasCommits: true,
  rootEntryCount: 1,
  gitContext: { user: { name: 'Ann', email: 'ann@example.com', sshKeyPath: '' }, remote: null },
} as unknown as RepoInfo

function setup(currentInfo: RepoInfo | undefined) {
  const queryClient = new QueryClient()
  const onSaved = vi.fn()
  const hook = renderHook(() => useGitIdentityDialog(currentInfo, queryClient, onSaved))
  return { ...hook, queryClient, onSaved }
}

describe('useGitIdentityDialog', () => {
  beforeEach(() => {
    vi.mocked(api.getGitIdentitySshKeys).mockResolvedValue({ keys: [{ name: 'id_ed25519', path: '/k' }], message: 'Found 1 key.' } as never)
    vi.mocked(api.validateGitIdentitySshKey).mockResolvedValue({ ok: true } as never)
    vi.mocked(api.updateGitIdentity).mockResolvedValue({ ok: true, message: 'Saved.', user: { name: 'Bo', email: 'bo@example.com' } } as never)
  })

  it('opens with the current identity, loads keys and saves with an SSH key', async () => {
    const { result, queryClient, onSaved } = setup(info)
    queryClient.setQueryData(['info'], info)
    act(() => result.current.open())
    expect(result.current.dialogProps).toMatchObject({ open: true, name: 'Ann', email: 'ann@example.com' })
    await waitFor(() => expect(result.current.dialogProps.sshKeysMessage).toBe('Found 1 key.'))

    act(() => {
      result.current.dialogProps.onNameChange(' Bo ')
      result.current.dialogProps.onEmailChange('bo@example.com')
      result.current.dialogProps.onSshKeyPathChange('/k')
    })
    act(() => result.current.dialogProps.onSave())
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('Saved.'))
    expect(api.validateGitIdentitySshKey).toHaveBeenCalledWith('/k')
    expect(api.updateGitIdentity).toHaveBeenCalledWith({ name: 'Bo', email: 'bo@example.com', sshKeyPath: '/k' })
    expect(queryClient.getQueryData<RepoInfo>(['info'])?.gitContext?.user).toMatchObject({ name: 'Bo' })
    expect(result.current.dialogProps.open).toBe(false)
  })

  it('rejects a name without an email and reports key and save errors', async () => {
    vi.mocked(api.getGitIdentitySshKeys).mockRejectedValueOnce(new Error('scan failed'))
    vi.mocked(api.updateGitIdentity).mockRejectedValueOnce(new Error('denied'))
    const { result, onSaved } = setup(undefined)
    act(() => result.current.open())
    expect(result.current.dialogProps.name).toBe('')
    await waitFor(() => expect(result.current.dialogProps.sshKeysMessage).toBe('scan failed'))

    act(() => result.current.dialogProps.onNameChange('Bo'))
    act(() => result.current.dialogProps.onSave())
    expect(result.current.dialogProps.error).toMatch(/both be set/i)

    act(() => result.current.dialogProps.onNameChange(''))
    act(() => result.current.dialogProps.onSave())
    await waitFor(() => expect(result.current.dialogProps.error).toBe('denied'))
    expect(api.validateGitIdentitySshKey).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()

    act(() => result.current.dialogProps.onCancel())
    expect(result.current.dialogProps).toMatchObject({ open: false, error: '' })
  })

  it('stays open while saving', async () => {
    let finish: (value: unknown) => void = () => undefined
    vi.mocked(api.updateGitIdentity).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }) as never)
    const { result } = setup(info)
    act(() => result.current.open())
    act(() => result.current.dialogProps.onSave())
    expect(result.current.dialogProps.pending).toBe(true)
    act(() => {
      result.current.dialogProps.onCancel()
      result.current.dialogProps.onOpenChange(false)
    })
    expect(result.current.dialogProps.open).toBe(true)
    await act(async () => { finish({ ok: true, message: 'Saved.', user: null }) })
    expect(result.current.dialogProps.open).toBe(false)
    act(() => result.current.dialogProps.onOpenChange(true))
    expect(result.current.dialogProps.open).toBe(true)
  })
})
