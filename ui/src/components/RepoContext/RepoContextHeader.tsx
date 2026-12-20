import { useState, type ReactNode } from 'react'
import type { BackgroundChangeNotice, Branch, ChangedFilesResponse, ChangedFileItem, RepoInfo, RepoSummaryResponse, RepoSyncState, ViewerPathType } from '../../types'
import PathBar from './PathBar'
import { describeRepoSyncState } from '../../lib/sync'
import { pluralize } from '../../lib/utils'
import { Button } from '../ui/button'
import { MetaTag } from '../ui/meta-tag'
import SearchTrigger from '../Search/SearchTrigger'

interface Props {
  info?: RepoInfo
  branch: string
  branches?: Branch[]
  selectedPath: string
  selectedPathType: ViewerPathType
  repoSync?: RepoSyncState
  repoSummary?: RepoSummaryResponse
  trackedChangeCount?: number
  untrackedChangeCount?: number
  activePathNotice?: BackgroundChangeNotice
  changedFiles?: ChangedFilesResponse | null
  onBranchChange: (branch: string) => void
  onEditGitIdentity?: () => void
  onOpenSearch?: () => void
  onOpenChangedFiles?: () => void
  onCloseChangedFiles?: () => void
  onOpenChangedFile?: (item: ChangedFileItem) => void
  onOpenLocation: (absolutePath: string) => void
  branchDisabled?: boolean
  branchSwitchDialog?: ReactNode
}

function branchLabel(branch: Branch): string {
  if (branch.displayName) return branch.displayName
  if (branch.scope === 'remote' && branch.remoteName) return `${branch.name} (${branch.remoteName})`
  return branch.name
}

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      className={expanded ? 'rotate-180' : undefined}
    >
      <path
        d="M3.5 6 8 10.5 12.5 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function EditIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M11.8 1.8a1.6 1.6 0 0 1 2.3 2.3l-7.4 7.4-2.9.6.6-2.9 7.4-7.4Zm1.6 1.6a.6.6 0 0 0-.9-.9l-.8.8.9.9.8-.8ZM5 9.7l1.3 1.3 5.6-5.6-1.3-1.3L5 9.7Zm-.4 1 1 .9-1.3.3.3-1.2Z"
        fill="currentColor"
      />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M4 4L12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M12 4L4 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

export default function RepoContextHeader({
  info,
  branch,
  branches,
  selectedPath,
  selectedPathType,
  repoSync,
  repoSummary,
  trackedChangeCount = 0,
  untrackedChangeCount = 0,
  activePathNotice,
  changedFiles,
  onBranchChange,
  onEditGitIdentity,
  onOpenSearch,
  onOpenChangedFiles,
  onCloseChangedFiles,
  onOpenChangedFile,
  onOpenLocation,
  branchDisabled = false,
  branchSwitchDialog,
}: Props) {
  const [detailsExpanded, setDetailsExpanded] = useState(false)
  const gitUser = info?.gitContext?.user
  const remote = info?.gitContext?.remote
  const remoteWebUrl = remote?.webUrl ?? ''
  const remotePath = remote?.webUrl || remote?.fetchUrl || ''
  const repoSyncBadge = describeRepoSyncState(repoSync)
  const summaryLocalChangeCount = repoSummary?.statusSummary.localChangeCount
  const changeSummary = summaryLocalChangeCount ?? (trackedChangeCount + untrackedChangeCount)
  const isStaleUpToDateBadge = repoSync?.mode === 'up-to-date' && changeSummary > 0
  const showSyncBadge = Boolean(repoSyncBadge) && !isStaleUpToDateBadge
  const isGitRepo = Boolean(info?.isGitRepo)
  const branchOptions = branches ?? []
  const changeLabel = pluralize(changeSummary, 'local change', 'local changes')

  // One slim row (path bar, git state, branch, search) instead of a title card: the content
  // below gets the height back, and the details stay one click away.
  return (
    <section className="repo-context-header rounded-md border border-[var(--border)] bg-[var(--card)] shadow-sm" aria-label={isGitRepo ? 'Repository' : 'Folder'}>
      <div className="repo-context-row flex min-h-10 items-center gap-2 px-2 py-1">
        <h1 className="sr-only">{info?.name || (isGitRepo ? 'Repository' : 'Folder')}</h1>
        <PathBar
          rootPath={info?.path ?? ''}
          isGitRepo={isGitRepo}
          selectedPath={selectedPath}
          selectedPathType={selectedPathType}
          onOpenLocation={onOpenLocation}
        />
        <div className="flex shrink-0 items-center gap-1.5">
          {showSyncBadge && repoSyncBadge ? <MetaTag label={repoSyncBadge.label} icon={repoSyncBadge.icon} tone={repoSyncBadge.tone} compact /> : null}
          {changeSummary > 0 ? (
            onOpenChangedFiles ? (
              <button type="button" className="rounded-full" onClick={onOpenChangedFiles} title="Show changed files" aria-label={`Show changed files (${changeLabel})`}>
                <MetaTag label={changeLabel} icon="local-change" tone="info" compact />
              </button>
            ) : (
              <MetaTag label={changeLabel} icon="local-change" tone="info" compact />
            )
          ) : null}
          {isGitRepo ? (
            <select
              className="repo-branch-select h-7 max-w-[180px] rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs text-[var(--foreground)]"
              value={branch}
              onChange={(event) => onBranchChange(event.target.value)}
              aria-label="branch selector"
              title={branchOptions.length === 0 ? 'No branches yet: this repository has no commits' : 'Branch'}
              disabled={branchDisabled || branchOptions.length === 0}
            >
              {branchOptions.length === 0 ? <option value="">No commits yet</option> : null}
              {branchOptions.map((option) => (
                <option
                  key={option.trackingRef ?? `${option.scope ?? 'local'}:${option.name}`}
                  value={(option.scope ?? 'local') === 'remote' ? (option.trackingRef ?? option.name) : option.name}
                >
                  {branchLabel(option)}
                </option>
              ))}
            </select>
          ) : null}
          {onOpenSearch ? <SearchTrigger onOpen={onOpenSearch} /> : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-expanded={detailsExpanded}
            aria-label={detailsExpanded ? `Collapse ${isGitRepo ? 'repository' : 'folder'} details` : `Expand ${isGitRepo ? 'repository' : 'folder'} details`}
            title={detailsExpanded ? 'Hide details' : 'Show details'}
            onClick={() => setDetailsExpanded((value) => !value)}
          >
            <ChevronIcon expanded={detailsExpanded} />
          </Button>
        </div>
      </div>

      {activePathNotice ? (
        <div className="background-change-notice mx-2 mb-2" role="status">
          <p>{activePathNotice.message}</p>
          {onOpenChangedFiles ? (
            <Button type="button" variant="secondary" size="sm" onClick={onOpenChangedFiles}>
              {activePathNotice.actionLabel ?? 'View changed files'}
            </Button>
          ) : null}
        </div>
      ) : null}

      {changedFiles ? (
        <section className="changed-files-panel mx-2 mb-2" aria-label="changed files">
          <div className="changed-files-panel-header">
            <p className="changed-files-title">Changed files</p>
            <div className="changed-files-panel-actions">
              {changedFiles.items.length > 0 ? <span>{pluralize(changedFiles.summary.total, 'path')}</span> : null}
              {onCloseChangedFiles ? (
                <Button type="button" variant="ghost" size="icon" aria-label="Close changed files" onClick={onCloseChangedFiles}>
                  <CloseIcon />
                </Button>
              ) : null}
            </div>
          </div>
          {changedFiles.items.length > 0 ? (
            <ul>
              {changedFiles.items.map((item) => (
                <li key={`${item.changeState}:${item.path}`}>
                  <button type="button" onClick={() => onOpenChangedFile?.(item)}>
                    <span className="changed-file-path">{item.path}</span>
                    <span className="changed-file-meta">
                      {item.changeState}
                      {item.generatedLocalState !== 'tracked' ? ` · ${item.generatedLocalState}` : ''}
                      {!item.canOpen ? ' · unavailable' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No changed files to review.</p>
          )}
        </section>
      ) : null}

      {detailsExpanded ? (
        <div className="grid gap-4 border-t border-[var(--border)] px-4 py-3 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
              {isGitRepo ? 'Local repository' : 'Local folder'}
            </p>
            <p className="break-all text-sm text-[var(--foreground)]">{info?.path || 'Not available'}</p>
          </div>
          {isGitRepo ? (
            <div className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted-foreground)]">Remote repository</p>
              {remotePath ? (
                remoteWebUrl ? (
                  <a
                    className="break-all text-sm text-[var(--primary)] underline-offset-2 hover:underline"
                    href={remoteWebUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {remotePath}
                  </a>
                ) : (
                  <p className="break-all text-sm text-[var(--foreground)]">{remotePath}</p>
                )
              ) : (
                <p className="text-sm text-[var(--foreground)]">No remote configured</p>
              )}
            </div>
          ) : null}
          {isGitRepo ? (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted-foreground)]">Git identity</p>
                {gitUser?.source ? <MetaTag label="local" icon="user" tone="neutral" compact /> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <p className="break-all text-sm text-[var(--foreground)]">
                  {gitUser?.name && gitUser?.email
                    ? `${gitUser.name} <${gitUser.email}>`
                    : 'Git user is not configured'}
                </p>
                {onEditGitIdentity ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    onClick={onEditGitIdentity}
                    aria-label="Edit repository git identity"
                    title="Edit repository git identity"
                  >
                    <EditIcon />
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {branchSwitchDialog}
    </section>
  )
}
