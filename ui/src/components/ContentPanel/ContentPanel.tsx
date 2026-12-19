import { Suspense, lazy, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../services/api'
import type {
  GeneratedLocalVisibility,
  NavigationHintsResponse,
  RecentItem,
  RepoSummaryResponse,
  FileSyncState,
  FolderOperationResult,
  ManualFileOperationResult,
  TreeNode,
  ViewerPathType,
} from '../../types'
import DeleteFileDialog from './DeleteFileDialog'
import InlineFileEditor from './InlineFileEditor'
import NewFileDraft from './NewFileDraft'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Button } from '../ui/button'
import { MetaTag } from '../ui/meta-tag'
import { FolderPlusIcon, SpeakerIcon } from '../ui/icons'
import { describeFileSyncState } from '../../lib/sync'
import { describeKind, formatModified, formatSize } from '../../lib/file-kind'
import { FileIcon, FolderIcon } from '../FileTree/FileTreeNode'
import { basenameOf, parentPathOf } from '../../lib/utils'
import { isSelectAllShortcut, selectContentPanelScope } from './content-panel-selection'
import CopyButton from './CopyButton'
import { parseJsonTree } from './json-tree'
import { previewRegistry } from './preview-registry'
import type { ReadAloudBarHandle } from '../ReadAloud/ReadAloudBar'
import { unlockAudio } from '../ReadAloud/engines'
import { ReadAloudRenderAllContext } from '../ReadAloud/render-context'
import { captureSelection, selectionScope, type CapturedSelection } from '../ReadAloud/selection'
import { READ_ALOUD_SHORTCUT_LABEL } from '../ReadAloud/voice-options'
import type { NativeAppCommandEvent } from '../../types'

const MarkdownRenderer = lazy(() => import('./MarkdownRenderer'))
const CodeViewer = lazy(() => import('./CodeViewer'))
const MarkdownShareActions = lazy(() => import('./MarkdownShareActions'))
const ReadAloudBar = lazy(() => import('../ReadAloud/ReadAloudBar'))
type PanelMode = 'view' | 'edit' | 'create' | 'create-folder' | 'confirm-delete'
type EmptyStateAction = 'create-file'

function FindIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <circle cx="7" cy="7" r="4" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 10l3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

interface FileMutationEvent {
  result: ManualFileOperationResult
  nextPath: string
  nextPathType: ViewerPathType
}

interface FolderMutationEvent {
  result: FolderOperationResult
  nextPath: string
  nextPathType: ViewerPathType
}

interface Props {
  canMutateFiles: boolean
  refreshToken: number
  selectedPath: string
  selectedPathType: ViewerPathType
  selectedPathLocalOnly?: boolean
  selectedPathSyncState?: FileSyncState | 'none'
  nativeFindToken?: number
  nativeSelectAllToken?: number
  branch: string
  isGitRepo?: boolean
  repoSummary?: RepoSummaryResponse
  navigationHints?: NavigationHintsResponse
  recentItems?: RecentItem[]
  generatedLocalVisibility?: GeneratedLocalVisibility
  hideDotfiles?: boolean
  onNavigate: (path: string) => void
  onOpenPath: (path: string, type: 'file' | 'dir', localOnly: boolean) => void
  onDirtyChange?: (value: boolean) => void
  onMutationComplete?: (event: FileMutationEvent) => void
  onCreateFolderComplete?: (event: FolderMutationEvent) => void
  onDeleteFolder?: (path: string) => void
  // Folder actions the folder picker also offers, so both pages can do the same things.
  onInitGit?: (path: string) => void
  onCloneInto?: (path: string) => void
  // The folder list's ".." row. Same action as the toolbar's Parent Folder button; left out when
  // there is no parent (filesystem root).
  onOpenParent?: () => void
  placeholder?: string
  emptyStateTitle?: string
  emptyStateDetail?: string
  emptyStateActions?: Array<{ label: string; action: EmptyStateAction }>
  raw?: boolean
  onRawChange?: (value: boolean) => void
  onStatusMessage?: (message: string) => void
}


interface InFileMatch {
  id: string
  line: number
  column: number
  before: string
  match: string
  after: string
}

function KebabIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <circle cx="8" cy="3.5" r="1.25" fill="currentColor" />
      <circle cx="8" cy="8" r="1.25" fill="currentColor" />
      <circle cx="8" cy="12.5" r="1.25" fill="currentColor" />
    </svg>
  )
}

function buildSuggestedFilename(entries: TreeNode[]): string {
  const fileNames = new Set(
    entries
      .filter((entry) => entry.type === 'file')
      .map((entry) => entry.name.toLowerCase()),
  )

  if (!fileNames.has('readme.md')) return 'README.md'
  if (!fileNames.has('myfile.md')) return 'myfile.md'

  let index = 1
  while (fileNames.has(`myfile ${index}.md`)) {
    index += 1
  }

  return `myfile ${index}.md`
}

function buildSuggestedDraftPath(folderPath: string, entries: TreeNode[]): string {
  const filename = buildSuggestedFilename(entries)
  return folderPath ? `${folderPath}/${filename}` : filename
}

function findReadmePathFromEntries(entries?: TreeNode[]): string {
  const readme = entries?.find((entry) => entry.type === 'file' && entry.name.toLowerCase() === 'readme.md')
  return readme?.path ?? ''
}

function getMutationErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message
  if (error && typeof error === 'object') {
    const maybePayload = error as { error?: string; message?: string }
    return maybePayload.error ?? maybePayload.message ?? fallback
  }
  return fallback
}

function formatActivePathLabel(path: string, localOnly: boolean, isGitRepo: boolean): string {
  if (!path) return 'root'
  return isGitRepo && localOnly ? `root/${path}` : path
}

function findInFileMatches(content: string, query: string, caseSensitive: boolean): InFileMatch[] {
  const trimmedQuery = query.trim()
  if (!trimmedQuery) return []

  const normalizedNeedle = caseSensitive ? trimmedQuery : trimmedQuery.toLowerCase()

  return content.split('\n').flatMap((lineText, index) => {
    const haystack = caseSensitive ? lineText : lineText.toLowerCase()
    const matches: InFileMatch[] = []
    let searchFrom = 0

    while (searchFrom <= haystack.length - normalizedNeedle.length) {
      const foundAt = haystack.indexOf(normalizedNeedle, searchFrom)
      if (foundAt < 0) break

      const matchEnd = foundAt + trimmedQuery.length
      const snippetStart = Math.max(0, foundAt - 28)
      const snippetEnd = Math.min(lineText.length, matchEnd + 36)

      matches.push({
        id: `${index + 1}:${foundAt}`,
        line: index + 1,
        column: foundAt + 1,
        before: `${snippetStart > 0 ? '…' : ''}${lineText.slice(snippetStart, foundAt)}`,
        match: lineText.slice(foundAt, matchEnd),
        after: `${lineText.slice(matchEnd, snippetEnd)}${snippetEnd < lineText.length ? '…' : ''}`,
      })

      searchFrom = foundAt + Math.max(trimmedQuery.length, 1)
    }

    return matches
  })
}

export default function ContentPanel({
  canMutateFiles,
  refreshToken,
  selectedPath,
  selectedPathType,
  selectedPathLocalOnly = false,
  selectedPathSyncState = 'none',
  nativeFindToken = 0,
  nativeSelectAllToken = 0,
  branch,
  isGitRepo = false,
  repoSummary,
  navigationHints,
  recentItems = [],
  generatedLocalVisibility = 'hide',
  hideDotfiles = false,
  onNavigate,
  onOpenPath,
  onDirtyChange,
  onMutationComplete,
  onCreateFolderComplete,
  onDeleteFolder,
  onInitGit,
  onCloneInto,
  onOpenParent,
  placeholder,
  emptyStateTitle,
  emptyStateDetail,
  emptyStateActions,
  raw = false,
  onRawChange,
  onStatusMessage,
}: Props) {
  const queryClient = useQueryClient()
  const [showRaw, setShowRaw] = useState(raw)
  const [mode, setMode] = useState<PanelMode>('view')
  const [draftPath, setDraftPath] = useState('')
  const [draftContent, setDraftContent] = useState('')
  const [draftFolderName, setDraftFolderName] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [fileDeleteConfirmationName, setFileDeleteConfirmationName] = useState('')
  const [fileFindOpen, setFileFindOpen] = useState(false)
  const [fileFindQuery, setFileFindQuery] = useState('')
  const [fileFindCaseSensitive, setFileFindCaseSensitive] = useState(false)
  const [activeFileFindIndex, setActiveFileFindIndex] = useState(0)
  // Folder view selection, as in Finder: one click selects a row, a double click or Enter opens it.
  const [activeRowPath, setActiveRowPath] = useState('')
  const rowElements = useRef(new Map<string, HTMLTableRowElement>())
  // Going up a level selects the folder you came from, as Finder does.
  const previousFolderPathRef = useRef(selectedPath)
  useEffect(() => {
    const previous = previousFolderPathRef.current
    previousFolderPathRef.current = selectedPath
    if (selectedPathType === 'file') return
    const prefix = selectedPath ? `${selectedPath}/` : ''
    setActiveRowPath(previous && previous !== selectedPath && previous.startsWith(prefix)
      ? `${prefix}${previous.slice(prefix.length).split('/')[0]}`
      : '')
  }, [selectedPath, selectedPathType])
  const fileFindInputRef = useRef<HTMLInputElement | null>(null)
  const panelRootRef = useRef<HTMLDivElement | null>(null)
  const selectionRootRef = useRef<HTMLElement | null>(null)
  const previousNativeFindTokenRef = useRef(nativeFindToken)
  const previousNativeSelectAllTokenRef = useRef(nativeSelectAllToken)

  const { data, isLoading, isError } = useQuery({
    queryKey: ['file', selectedPath, branch, showRaw, refreshToken],
    queryFn: () => api.getFile(selectedPath, branch, showRaw),
    enabled: !!selectedPath && selectedPathType === 'file',
  })
  const directoryPath = selectedPathType === 'dir' ? selectedPath : ''
  const showingDirectoryView = selectedPathType === 'dir' || selectedPathType === 'none'
  const {
    data: directoryEntries,
    isLoading: isDirectoryLoading,
    isFetching: isDirectoryFetching,
    isError: isDirectoryError,
  } = useQuery({
    queryKey: ['tree', directoryPath, branch, refreshToken],
    queryFn: () => api.getTree(directoryPath, branch),
    enabled: showingDirectoryView,
    staleTime: 0,
  })
  const { data: readmeLookup } = useQuery({
    queryKey: ['readme', directoryPath, branch, refreshToken],
    queryFn: () => api.getReadme(directoryPath, branch),
    enabled: showingDirectoryView && isGitRepo,
    staleTime: 0,
  })
  const directoryReadmePath = isGitRepo ? (readmeLookup?.path ?? '') : findReadmePathFromEntries(directoryEntries)
  const { data: directoryReadme, isLoading: isDirectoryReadmeLoading } = useQuery({
    queryKey: ['directory-readme', directoryReadmePath, branch, refreshToken],
    queryFn: () => api.getFile(directoryReadmePath, branch, false),
    enabled: showingDirectoryView && Boolean(directoryReadmePath),
    staleTime: 0,
  })

  useEffect(() => {
    setShowRaw(raw)
  }, [selectedPath, raw])

  useEffect(() => {
    setMode('view')
    setFormError('')
    setBusy(false)
    setFileDeleteConfirmationName('')
    setFileFindOpen(false)
    setFileFindQuery('')
    setFileFindCaseSensitive(false)
    setActiveFileFindIndex(0)
  }, [branch, selectedPath, selectedPathType])

  useEffect(() => {
    if (mode !== 'edit') return
    setDraftContent(data?.content ?? '')
  }, [data?.content, mode])

  const dirty = useMemo(() => {
    if (mode === 'edit') return draftContent !== (data?.content ?? '')
    if (mode === 'create') return draftPath.trim().length > 0 || draftContent.length > 0
    if (mode === 'create-folder') return draftFolderName.trim().length > 0
    return false
  }, [data?.content, draftContent, draftFolderName, draftPath, mode])

  const jsonParseResult = useMemo(
    () => (data?.type === 'json' ? parseJsonTree(data.content) : null),
    [data?.type, data?.content],
  )
  const jsonIsValid = jsonParseResult?.ok ?? false
  const effectiveShowRaw = data?.type === 'json' && !jsonIsValid ? true : showRaw

  const canSearchCurrentFile = Boolean(data && data.type !== 'binary' && data.type !== 'image' && data.type !== 'pdf')
  const canDeleteCurrentFolder = canMutateFiles && selectedPathType === 'dir' && Boolean(selectedPath)
  const trimmedFileFindQuery = fileFindQuery.trim()
  const fileFindMatches = useMemo(
    () => (canSearchCurrentFile ? findInFileMatches(data?.content ?? '', trimmedFileFindQuery, fileFindCaseSensitive) : []),
    [canSearchCurrentFile, data?.content, fileFindCaseSensitive, trimmedFileFindQuery],
  )
  const activeFileFindMatch = fileFindMatches[activeFileFindIndex] ?? null
  const visibleFileFindMatches = useMemo(() => fileFindMatches.slice(0, 12), [fileFindMatches])

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    setActiveFileFindIndex(0)
  }, [fileFindCaseSensitive, trimmedFileFindQuery])

  useEffect(() => {
    if (activeFileFindIndex < fileFindMatches.length) return
    setActiveFileFindIndex(0)
  }, [activeFileFindIndex, fileFindMatches.length])

  useEffect(() => {
    if (nativeFindToken === previousNativeFindTokenRef.current) return
    previousNativeFindTokenRef.current = nativeFindToken
    if (!canSearchCurrentFile || mode !== 'view') return

    setFileFindOpen(true)
    window.setTimeout(() => {
      fileFindInputRef.current?.focus()
    }, 0)
  }, [canSearchCurrentFile, mode, nativeFindToken])

  useEffect(() => {
    if (nativeSelectAllToken === previousNativeSelectAllTokenRef.current) return
    previousNativeSelectAllTokenRef.current = nativeSelectAllToken
    selectCurrentPanelContents()
  }, [nativeSelectAllToken])

  const canReadAloud = Boolean(data && mode === 'view' && data.type !== 'binary' && data.type !== 'image')
  const [readAloud, setReadAloud] = useState<{ key: number; selection: CapturedSelection | null } | null>(null)
  const readAloudBarRef = useRef<ReadAloudBarHandle | null>(null)
  const readAloudActive = readAloud !== null && canReadAloud

  // Reading stops when the file, its content, the view mode or raw/rendered view changes.
  useEffect(() => {
    setReadAloud(null)
  }, [selectedPath, data?.content, mode, effectiveShowRaw])

  function currentReadAloudSelection(): CapturedSelection | null {
    const scope = selectionScope(selectionRootRef.current, data?.type ?? '')
    return captureSelection(scope, scope?.ownerDocument.getSelection())
  }

  function startReadAloud(selection = currentReadAloudSelection()): void {
    unlockAudio()
    setReadAloud({ key: Date.now(), selection })
  }

  // Ctrl+Alt+S: start, or pause and resume while reading.
  const readAloudPauseRef = useRef<() => void>(() => undefined)
  readAloudPauseRef.current = () => {
    if (!canReadAloud) return
    if (readAloudActive) readAloudBarRef.current?.togglePause()
    else startReadAloud()
  }
  // Option+Esc (Alt+Esc), as macOS "speak selection": start, read a new selection, or stop.
  const readAloudToggleRef = useRef<() => void>(() => undefined)
  readAloudToggleRef.current = () => {
    if (!canReadAloud) return
    const selection = currentReadAloudSelection()
    if (readAloudActive && !selection) setReadAloud(null)
    else startReadAloud(selection)
  }

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.ctrlKey && event.altKey && !event.metaKey && event.code === 'KeyS') {
        event.preventDefault()
        readAloudPauseRef.current()
        return
      }
      if (event.key === 'Escape' && event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        readAloudToggleRef.current()
        return
      }
      if (event.key === 'Escape' && readAloudActive) {
        const target = event.target instanceof Element ? event.target : null
        if (target?.closest('input, textarea, select, [role="dialog"], [role="menu"], [role="listbox"]')) return
        setReadAloud(null)
      }
    }
    const handleNativeCommand = (event: Event) => {
      const command = (event as NativeAppCommandEvent).detail?.command
      if (command === 'read-aloud') readAloudToggleRef.current()
      if (command === 'read-aloud-pause') readAloudPauseRef.current()
      if (command === 'read-aloud-stop') setReadAloud(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('gitlocal:native-command', handleNativeCommand)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('gitlocal:native-command', handleNativeCommand)
    }
  }, [readAloudActive])

  function selectCurrentPanelContents(): boolean {
    return selectContentPanelScope(panelRootRef.current, selectionRootRef.current) !== 'unavailable'
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (!isSelectAllShortcut(event.nativeEvent)) return
    if (!selectCurrentPanelContents()) return
    event.preventDefault()
  }

  function setSelectionRoot(element: HTMLElement | null): void {
    selectionRootRef.current = element
  }

  function panelProps(className = 'content-panel') {
    return {
      ref: panelRootRef,
      className,
      tabIndex: -1,
      onKeyDown: handlePanelKeyDown,
    }
  }

  function confirmDiscardIfNeeded(): boolean {
    if (!dirty) return true
    return window.confirm('Discard your unsaved file changes?')
  }

  function cycleFileFindMatch(direction: 1 | -1): void {
    if (fileFindMatches.length === 0) return
    setActiveFileFindIndex((currentIndex) => (currentIndex + direction + fileFindMatches.length) % fileFindMatches.length)
  }

  async function refreshFileQueries(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: ['file'] })
    await queryClient.invalidateQueries({ queryKey: ['sync'] })
  }

  async function handleSaveEdit(): Promise<void> {
    if (!data?.revisionToken) return
    if (data.type === 'json') {
      try {
        JSON.parse(draftContent)
      } catch {
        if (!window.confirm('This content is not valid JSON. Save anyway?')) return
      }
    }
    setBusy(true)
    setFormError('')
    try {
      const result = await api.updateFile({
        path: selectedPath,
        content: draftContent,
        revisionToken: data.revisionToken,
      })
      await refreshFileQueries()
      setMode('view')
      onStatusMessage?.(result.message)
      onMutationComplete?.({ result, nextPath: selectedPath, nextPathType: 'file' })
    } catch (error) {
      const message = getMutationErrorMessage(error, 'Failed to update the file.')
      setFormError(message)
      onStatusMessage?.(message)
    } finally {
      setBusy(false)
    }
  }

  async function reloadFileFromDisk(): Promise<void> {
    setBusy(true)
    setFormError('')
    setDraftContent(data?.content ?? '')
    setMode('view')
    try {
      await refreshFileQueries()
      onStatusMessage?.('Reloaded the file from disk.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateFile(): Promise<void> {
    setBusy(true)
    setFormError('')
    try {
      const result = await api.createFile({
        path: draftPath.trim(),
        content: draftContent,
      })
      await refreshFileQueries()
      setMode('view')
      setDraftContent('')
      setDraftPath('')
      onStatusMessage?.(result.message)
      onMutationComplete?.({ result, nextPath: result.path, nextPathType: 'file' })
    } catch (error) {
      const message = getMutationErrorMessage(error, 'Failed to create the file.')
      setFormError(message)
      onStatusMessage?.(message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateFolder(): Promise<void> {
    setBusy(true)
    setFormError('')
    try {
      const parentPath = selectedPathType === 'dir' ? selectedPath : ''
      const result = await api.createFolder({
        parentPath,
        name: draftFolderName.trim(),
      })
      await queryClient.invalidateQueries({ queryKey: ['tree'] })
      await queryClient.invalidateQueries({ queryKey: ['sync'] })
      setMode('view')
      setDraftFolderName('')
      onStatusMessage?.(result.message)
      onCreateFolderComplete?.({ result, nextPath: result.path, nextPathType: 'dir' })
    } catch (error) {
      const message = getMutationErrorMessage(error, 'Failed to create the folder.')
      setFormError(message)
      onStatusMessage?.(message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteFile(): Promise<void> {
    if (!data?.revisionToken) return
    setBusy(true)
    setFormError('')
    try {
      const result = await api.deleteFile({
        path: selectedPath,
        revisionToken: data.revisionToken,
      })
      await refreshFileQueries()
      const nextPath = parentPathOf(selectedPath)
      setMode('view')
      setFileDeleteConfirmationName('')
      onStatusMessage?.(result.message)
      onMutationComplete?.({ result, nextPath, nextPathType: nextPath ? 'dir' : 'none' })
    } catch (error) {
      const message = getMutationErrorMessage(error, 'Failed to delete the file.')
      setFormError(message)
      onStatusMessage?.(message)
    } finally {
      setBusy(false)
    }
  }

  function beginCreateMode(): void {
    if (!confirmDiscardIfNeeded()) return
    const folderPath = selectedPathType === 'dir' ? selectedPath : ''
    const entries = visibleDirectoryEntries

    setDraftPath(buildSuggestedDraftPath(folderPath, entries).replace(/^\/+/, ''))
    setDraftContent('')
    setFormError('')
    setMode('create')
  }

  function beginCreateFolderMode(): void {
    if (!confirmDiscardIfNeeded()) return
    setDraftFolderName('')
    setFormError('')
    setMode('create-folder')
  }

  function beginDeleteFileMode(): void {
    if (!confirmDiscardIfNeeded()) return
    setFormError('')
    setFileDeleteConfirmationName('')
    setMode('confirm-delete')
  }

  const canToggleRaw = Boolean(
    data
    && previewRegistry[data.type].supportsRawToggle
    && (data.type !== 'json' || jsonIsValid),
  )
  // The edit affordance requires both: the registry saying this file *type* is ever editable,
  // and the server's own per-file editable flag (working-tree branch, path-type, revision state).
  const canEditFile = Boolean(data && previewRegistry[data.type].editable && data.editable)
  const loadingFallback = <div className="content-skeleton" aria-label="loading content" />
  const visibleDirectoryEntries = directoryEntries ?? []
  const showDirectorySkeleton = isDirectoryLoading || (isDirectoryFetching && visibleDirectoryEntries.length === 0)
  const selectedFileName = selectedPathType === 'file' ? basenameOf(selectedPath) : ''
  const selectedFileLocation = selectedPathType === 'file' ? parentPathOf(selectedPath) : ''
  const hasFileActions = canToggleRaw || canMutateFiles
  const showSelectedLocalOnly = isGitRepo && selectedPathLocalOnly

  function isTrackedEntry(entry: TreeNode): boolean {
    return (entry.generatedLocalState ?? (entry.localOnly ? 'local-only' : 'tracked')) === 'tracked'
  }

  function filterVisibleEntries(entries: TreeNode[]): TreeNode[] {
    // Tracked-vs-generated/local visibility is a git-tracking concept — outside a repository
    // nothing is ever git-tracked, so applying it there would hide every entry regardless of
    // the folder's actual content. A plain OS folder should just show its files and folders
    // like an ordinary folder browser, not be filtered through repo-review semantics.
    const generatedFilteredEntries = !isGitRepo || generatedLocalVisibility === 'show'
      ? entries
      : entries.filter((entry) => {
      const activeException = Boolean(selectedPath && (entry.path === selectedPath || selectedPath.startsWith(`${entry.path}/`) || entry.path.startsWith(`${selectedPath}/`)))
      const tracked = isTrackedEntry(entry)
      if (generatedLocalVisibility === 'only') return !tracked || activeException
      return tracked || activeException
    })

    if (!hideDotfiles) return generatedFilteredEntries
    return generatedFilteredEntries.filter((entry) => {
      const activeException = Boolean(selectedPath && (entry.path === selectedPath || selectedPath.startsWith(`${entry.path}/`)))
      return !entry.name.startsWith('.') || activeException
    })
  }

  function renderShortcutButton(item: { path: string; label: string; type?: 'file' | 'folder'; available?: boolean; reason?: string }, fallbackType: 'file' | 'dir'): JSX.Element {
    const itemType = item.type === 'folder' || fallbackType === 'dir' ? 'dir' : 'file'
    return (
      <button
        key={`${item.path}:${item.label}`}
        type="button"
        className="dashboard-shortcut"
        disabled={item.available === false}
        onClick={() => onOpenPath(item.path, itemType, false)}
      >
        <span className="dashboard-shortcut-label">{item.label}</span>
        <span className="dashboard-shortcut-path">{item.reason ?? item.path}</span>
      </button>
    )
  }

  function renderRootDashboard(entries: TreeNode[]): JSX.Element | null {
    // The dashboard summarizes a repository (status, key documents, changes); a plain folder has
    // none of that, and its contents are already listed in the table above.
    if (selectedPathType !== 'none' || !isGitRepo) return null
    const keyDocuments = navigationHints?.keyDocuments ?? repoSummary?.keyDocuments ?? []
    const changedItems = navigationHints?.changedItems ?? []
    const recent = recentItems.length > 0 ? recentItems : navigationHints?.recentItems ?? repoSummary?.recentItems ?? []

    return (
      <section className="root-dashboard" aria-label="repository dashboard">
        <div className="root-dashboard-header">
          <div>
            <p className="content-directory-kicker">Repository dashboard</p>
            <h2 className="content-directory-heading">{repoSummary?.repoName ?? 'Repository'}</h2>
          </div>
          {repoSummary?.statusSummary ? (
            <p className={`repo-dashboard-status repo-dashboard-status-${repoSummary.statusSummary.tone}`}>
              {repoSummary.statusSummary.text}
            </p>
          ) : null}
        </div>
        {keyDocuments.length > 0 ? (
          <section className="dashboard-section" aria-label="key documents">
            <h3>Key documents</h3>
            <div className="dashboard-shortcut-grid">
              {keyDocuments.slice(0, 6).map((item) => renderShortcutButton({
                path: item.path,
                label: item.label,
                available: item.available,
                reason: item.reason,
              }, item.category === 'docs' || item.category === 'specs' || item.category === 'folder' ? 'dir' : 'file'))}
            </div>
          </section>
        ) : null}
        {recent.length > 0 ? (
          <section className="dashboard-section" aria-label="recent files">
            <h3>Recent files</h3>
            <div className="dashboard-shortcut-grid">
              {recent.slice(0, 6).map((item) => renderShortcutButton({
                path: item.path,
                label: item.label,
                type: item.type,
                available: item.available,
                reason: item.lastChangedAt ? 'Changed recently' : 'Viewed recently',
              }, item.type === 'folder' ? 'dir' : 'file'))}
            </div>
          </section>
        ) : null}
        {changedItems.length > 0 ? (
          <section className="dashboard-section" aria-label="recently changed files">
            <h3>Recently changed</h3>
            <div className="dashboard-shortcut-grid">
              {changedItems.slice(0, 6).map((item) => renderShortcutButton({
                path: item.path,
                label: item.name,
                type: item.type === 'folder' ? 'folder' : 'file',
                available: item.canOpen,
                reason: item.reviewHint,
              }, item.type === 'folder' ? 'dir' : 'file'))}
            </div>
          </section>
        ) : null}
        <section className="dashboard-section" aria-label="raw directory browsing">
          <h3>Browse repository files</h3>
          <p>{entries.length} visible {entries.length === 1 ? 'item' : 'items'} in the repository root.</p>
        </section>
      </section>
    )
  }

  function renderDirectoryList(path: string, entries: TreeNode[]): JSX.Element {
    const hasIntro = Boolean(emptyStateTitle || emptyStateDetail)
    const isRootView = selectedPathType === 'none'
    const emptyMessage = isRootView
      ? (emptyStateDetail ?? placeholder ?? `This ${isGitRepo ? 'repository' : 'folder'} does not have any visible files yet.`)
      : `This folder does not have any visible files or folders yet.`
    const visibleEntries = filterVisibleEntries(entries)
    const hiddenDotfileCount = hideDotfiles
      ? entries.filter((entry) => entry.name.startsWith('.') && !visibleEntries.some((visibleEntry) => visibleEntry.path === entry.path)).length
      : 0
    const rows = visibleEntries
    const parentRowKey = '..'
    const rowKeys = [...(onOpenParent ? [parentRowKey] : []), ...rows.map((entry) => entry.path)]
    const focusedRowKey = rowKeys.includes(activeRowPath) ? activeRowPath : rowKeys[0]

    function openRow(key: string): void {
      if (key === parentRowKey) {
        onOpenParent?.()
        return
      }
      const entry = rows.find((candidate) => candidate.path === key)
      if (entry) onOpenPath(entry.path, entry.type, Boolean(entry.localOnly))
    }

    function selectRow(key: string): void {
      setActiveRowPath(key)
      rowElements.current.get(key)?.focus()
    }

    function handleRowKeyDown(event: KeyboardEvent<HTMLTableRowElement>, key: string): void {
      const index = rowKeys.indexOf(key)
      if (event.key === 'ArrowDown' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault()
        if (index < rowKeys.length - 1) selectRow(rowKeys[index + 1])
      } else if (event.key === 'ArrowUp' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault()
        if (index > 0) selectRow(rowKeys[index - 1])
      } else if (event.key === 'Enter' || (event.key === 'ArrowDown' && (event.metaKey || event.ctrlKey))) {
        event.preventDefault()
        openRow(key)
      }
    }

    function rowProps(key: string) {
      return {
        ref: (element: HTMLTableRowElement | null) => {
          if (element) rowElements.current.set(key, element)
          else rowElements.current.delete(key)
        },
        tabIndex: key === focusedRowKey ? 0 : -1,
        'aria-selected': key === activeRowPath,
        onClick: () => setActiveRowPath(key),
        onFocus: () => setActiveRowPath(key),
        onDoubleClick: () => openRow(key),
        onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => handleRowKeyDown(event, key),
      }
    }

    return (
      <div {...panelProps()}>
        {hasIntro ? (
          <div className="content-directory-intro">
            {emptyStateTitle ? <h2 className="content-directory-title">{emptyStateTitle}</h2> : null}
            {emptyStateDetail ? <p className="content-directory-detail">{emptyStateDetail}</p> : null}
            {emptyStateActions && emptyStateActions.length > 0 ? (
              <div className="content-empty-actions">
                {emptyStateActions.map(({ label }) => (
                  <button key={label} type="button" className="btn-raw btn-primary" onClick={() => { void beginCreateMode() }}>
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div ref={setSelectionRoot} className="content-panel-selection-root">
          <section
            className="content-directory-panel"
            aria-label={path ? `Contents of ${path}` : 'Current folder contents'}
          >
            <div className="content-directory-header content-directory-toolbar">
              <div className="content-active-heading-row">
                <span className="content-directory-count">{rows.length === 1 ? '1 item' : `${rows.length} items`}</span>
                {showSelectedLocalOnly && path ? <MetaTag label="local" icon="local-only" tone="neutral" compact /> : null}
              </div>
              <div className="content-directory-controls">
                {hiddenDotfileCount > 0 ? (
                  <span className="dotfile-toggle-count">{hiddenDotfileCount} hidden</span>
                ) : null}
                {canMutateFiles ? (
                  <Button type="button" variant="ghost" size="sm" onClick={beginCreateFolderMode} title="Create a folder here">
                    <FolderPlusIcon />
                    New folder
                  </Button>
                ) : null}
                {canMutateFiles ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="panel-icon-button content-actions-trigger"
                        aria-label={`Folder actions for ${formatActivePathLabel(path, selectedPathLocalOnly, isGitRepo)}`}
                      >
                        <KebabIcon />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => { void beginCreateMode() }}>
                        {path ? 'New file here' : 'New file'}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => { void beginCreateFolderMode() }}>
                        {path ? 'New folder here' : 'New folder'}
                      </DropdownMenuItem>
                      {onInitGit && !isGitRepo ? (
                        <DropdownMenuItem onSelect={() => onInitGit(path)}>
                          Run git init
                        </DropdownMenuItem>
                      ) : null}
                      {onCloneInto ? (
                        <DropdownMenuItem onSelect={() => onCloneInto(path)}>
                          Clone into subfolder
                        </DropdownMenuItem>
                      ) : null}
                      {canDeleteCurrentFolder ? (
                        <DropdownMenuItem
                          className="dropdown-danger"
                          onSelect={() => onDeleteFolder?.(path)}
                        >
                          Delete folder
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            </div>

            {showDirectorySkeleton ? (
              <div className="content-skeleton" aria-label="loading content" />
            ) : (
              <>
                {rows.length > 0 || onOpenParent ? (
                  <div className="content-directory-table-wrap">
                  <table className="content-directory-table" aria-label={path ? `Contents of ${path}` : 'Current folder contents'}>
                    <thead>
                      <tr>
                        <th scope="col">Name</th>
                        <th scope="col" className="content-directory-col-date">Date Modified</th>
                        <th scope="col" className="content-directory-col-size">Size</th>
                        <th scope="col" className="content-directory-col-kind">Kind</th>
                      </tr>
                    </thead>
                    <tbody>
                      {onOpenParent ? (
                        <tr
                          className="content-directory-row content-directory-row-parent"
                          title="Enclosing folder (double-click or Enter)"
                          aria-label="Open parent folder"
                          {...rowProps(parentRowKey)}
                        >
                          <td className="content-directory-cell content-directory-cell-name">
                            <div className="content-directory-entry">
                              <span className="content-directory-icon content-directory-icon-dir"><FolderIcon open={false} /></span>
                              <span className="content-directory-name">..</span>
                            </div>
                          </td>
                          <td className="content-directory-cell content-directory-col-date" />
                          <td className="content-directory-cell content-directory-col-size" />
                          <td className="content-directory-cell content-directory-col-kind">Enclosing folder</td>
                        </tr>
                      ) : null}
                      {rows.map((entry) => {
                        const syncBadge = describeFileSyncState(entry.syncState)
                        return (
                          <tr
                            key={entry.path}
                            className="content-directory-row"
                            aria-label={`Open ${entry.type === 'dir' ? 'folder' : 'file'} ${entry.name}`}
                            {...rowProps(entry.path)}
                          >
                            <td className="content-directory-cell content-directory-cell-name">
                              <div className="content-directory-entry">
                                <span className={`content-directory-icon content-directory-icon-${entry.type}`}>
                                  {entry.type === 'dir' ? <FolderIcon open={false} /> : <FileIcon />}
                                </span>
                                <span className="content-directory-name" title={entry.name}>{entry.name}</span>
                                {entry.gitRepository ? <MetaTag label="Git" icon="git" tone="neutral" compact /> : null}
                                {isGitRepo && entry.localOnly ? <MetaTag label="local" icon="local-only" tone="neutral" compact /> : null}
                                {syncBadge ? <MetaTag label={syncBadge.label} icon={syncBadge.icon} tone={syncBadge.tone} compact /> : null}
                              </div>
                            </td>
                            <td className="content-directory-cell content-directory-col-date">{formatModified(entry.modifiedAt)}</td>
                            <td className="content-directory-cell content-directory-col-size">{entry.type === 'dir' ? '--' : formatSize(entry.size)}</td>
                            <td className="content-directory-cell content-directory-col-kind">{describeKind(entry.name, entry.type, entry.gitRepository)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  </div>
                ) : null}
                {visibleEntries.length === 0 ? (
                  <div className="content-directory-empty">
                    <p>{emptyMessage}</p>
                  </div>
                ) : null}
              </>
            )}
          </section>
          {!directoryReadmePath ? renderRootDashboard(visibleEntries) : null}
          {directoryReadmePath ? (
            <section
              id="folder-readme"
              className="content-readme-panel"
              aria-label="folder readme"
            >
              <div className="content-directory-header">
                <div>
                  <p className="content-directory-kicker">README</p>
                  <h2 className="content-directory-heading">{directoryReadmePath}</h2>
                </div>
              </div>
              {isDirectoryReadmeLoading ? (
                <div className="content-skeleton" aria-label="loading content" />
              ) : directoryReadme?.type === 'markdown' ? (
                <Suspense fallback={loadingFallback}>
                  <MarkdownRenderer content={directoryReadme.content} currentPath={directoryReadmePath} branch={branch} onNavigate={onNavigate} />
                </Suspense>
              ) : directoryReadme?.type === 'text' ? (
                <Suspense fallback={loadingFallback}>
                  <CodeViewer content={directoryReadme.content} language={directoryReadme.language} />
                </Suspense>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    )
  }

  if (mode === 'create') {
    return (
      <div {...panelProps()}>
        <div className="content-toolbar">
          <button type="button" className="btn-raw" onClick={() => {
            if (!confirmDiscardIfNeeded()) return
            setMode('view')
            setDraftContent('')
            setDraftPath('')
          }}>
            Back to viewer
          </button>
        </div>
        <div ref={setSelectionRoot} className="content-panel-selection-root">
          <NewFileDraft
            path={draftPath}
            content={draftContent}
            busy={busy}
            error={formError}
            onPathChange={setDraftPath}
            onContentChange={setDraftContent}
            onSave={() => { void handleCreateFile() }}
            onCancel={() => {
              if (!confirmDiscardIfNeeded()) return
              setMode('view')
              setDraftContent('')
              setDraftPath('')
            }}
          />
        </div>
      </div>
    )
  }

  if (mode === 'create-folder') {
    const parentPath = selectedPathType === 'dir' ? selectedPath : ''
    return (
      <div {...panelProps()}>
        <div className="content-toolbar">
          <button type="button" className="btn-raw" onClick={() => {
            if (!confirmDiscardIfNeeded()) return
            setMode('view')
            setDraftFolderName('')
            setFormError('')
          }}>
            Back to viewer
          </button>
        </div>
        <section ref={setSelectionRoot} className="content-directory-panel" aria-label="create folder">
          <div className="content-directory-header">
            <div>
              <p className="content-directory-kicker">New folder</p>
              <h2 className="content-directory-heading">{parentPath || (isGitRepo ? 'repository root' : 'top folder')}</h2>
            </div>
          </div>
          <div className="grid max-w-lg gap-4 p-4">
            <label className="grid gap-1.5">
              <span className="text-sm font-medium text-[var(--foreground)]">Folder name</span>
              <input
                className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                value={draftFolderName}
                onChange={(event) => setDraftFolderName(event.target.value)}
                aria-label="Folder name"
                disabled={busy}
                autoFocus
              />
            </label>
            {formError ? <p role="alert" className="text-sm text-[var(--danger)]">{formError}</p> : null}
            <div className="flex gap-2">
              <button type="button" className="btn-raw btn-primary" disabled={busy} onClick={() => { void handleCreateFolder() }}>
                {busy ? 'Creating folder...' : 'Create folder'}
              </button>
              <button type="button" className="btn-raw" disabled={busy} onClick={() => {
                setMode('view')
                setDraftFolderName('')
                setFormError('')
              }}>
                Cancel
              </button>
            </div>
          </div>
        </section>
      </div>
    )
  }

  if (!selectedPath) {
    if (showDirectorySkeleton) {
      return (
        <div {...panelProps()}>
          <div ref={setSelectionRoot} className="content-skeleton" aria-label="loading content" />
        </div>
      )
    }

    if (isDirectoryError) {
      return (
        <div {...panelProps()}>
          <p ref={setSelectionRoot} style={{ color: '#cf222e' }}>Failed to load this folder&apos;s contents.</p>
        </div>
      )
    }

    return renderDirectoryList('', visibleDirectoryEntries)
  }

  if (selectedPathType === 'dir') {
    if (isDirectoryError && showSelectedLocalOnly) {
      return (
        <div {...panelProps()}>
          <p ref={setSelectionRoot} style={{ color: '#cf222e' }}>This local-only folder is no longer available.</p>
        </div>
      )
    }
    if (isDirectoryError) {
      return (
        <div {...panelProps()}>
          <p ref={setSelectionRoot} style={{ color: '#cf222e' }}>Failed to load this folder&apos;s contents.</p>
        </div>
      )
    }
    return renderDirectoryList(selectedPath, visibleDirectoryEntries)
  }

  if (isLoading) {
    return (
      <div {...panelProps()}>
        <div ref={setSelectionRoot} className="content-skeleton" aria-label="loading content" />
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div {...panelProps()}>
        <p ref={setSelectionRoot} style={{ color: '#cf222e' }}>
          {showSelectedLocalOnly ? 'This local-only file is no longer available.' : 'Failed to load file.'}
        </p>
      </div>
    )
  }

  const selectedPathSyncBadge =
    selectedPathSyncState !== 'none'
      ? describeFileSyncState(selectedPathSyncState)
      : null
  const fileFindSummary =
    trimmedFileFindQuery.length === 0
      ? 'Enter text to search within this file.'
      : fileFindMatches.length === 0
        ? `No matches for "${trimmedFileFindQuery}" in this file.`
        : `${fileFindMatches.length} ${fileFindMatches.length === 1 ? 'match' : 'matches'} in this file.`
  const showMarkdownShareActions = mode === 'view' && data.type === 'markdown' && !showRaw
  const showSourceCopyAction = mode === 'view' && canSearchCurrentFile && !showMarkdownShareActions
  const activeContentPanelClass = [
    'content-panel',
    'content-panel-file',
    mode === 'edit' ? 'content-panel-editing' : '',
  ].filter(Boolean).join(' ')

  return (
    <div {...panelProps(activeContentPanelClass)}>
      <div className="content-active-context content-file-toolbar">
        <div className="min-w-0">
          <div className="content-active-heading-row">
            <h2 className="content-directory-heading content-file-heading">{formatActivePathLabel(selectedPath, selectedPathLocalOnly, isGitRepo)}</h2>
            {showSelectedLocalOnly ? <MetaTag label="local" icon="local-only" tone="neutral" compact /> : null}
            {selectedPathSyncBadge ? <MetaTag label={selectedPathSyncBadge.label} icon={selectedPathSyncBadge.icon} tone={selectedPathSyncBadge.tone} compact /> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'view' ? (
            <>
            {canReadAloud ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (readAloudActive) setReadAloud(null)
                  else startReadAloud()
                }}
                aria-pressed={readAloudActive}
                title={readAloudActive ? `Stop reading (${READ_ALOUD_SHORTCUT_LABEL})` : `Read aloud (${READ_ALOUD_SHORTCUT_LABEL})`}
              >
                <SpeakerIcon />
                {readAloudActive ? 'Stop reading' : 'Read aloud'}
              </Button>
            ) : null}
            {canSearchCurrentFile ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  const next = !fileFindOpen
                  setFileFindOpen(next)
                  if (!next) {
                    setFileFindQuery('')
                    setFileFindCaseSensitive(false)
                    setActiveFileFindIndex(0)
                  }
                }}
                aria-pressed={fileFindOpen}
              >
                <FindIcon />
                Find in file
              </Button>
            ) : null}
            {showMarkdownShareActions ? (
              <Suspense fallback={loadingFallback}>
                <MarkdownShareActions
                  path={selectedPath}
                  content={data.content}
                  hasUnsavedChanges={dirty}
                  inline
                  actions={['copy-rendered']}
                  onStatusMessage={onStatusMessage}
                />
              </Suspense>
            ) : null}
            {showSourceCopyAction ? (
              <CopyButton getText={() => data.content} className="copy-button copy-button-labeled" label="Copy" visibleLabel />
            ) : null}
            {hasFileActions ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="panel-icon-button content-actions-trigger"
                    aria-label={`File actions for ${selectedFileName || selectedPath}`}
                  >
                    <KebabIcon />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {showMarkdownShareActions ? (
                    <Suspense fallback={null}>
                      <MarkdownShareActions
                        path={selectedPath}
                        content={data.content}
                        hasUnsavedChanges={dirty}
                        mode="menu"
                        actions={['save-pdf', 'system-share']}
                        listenToNativeCommands={false}
                        onStatusMessage={onStatusMessage}
                      />
                    </Suspense>
                  ) : null}
                  {canToggleRaw ? (
                    <DropdownMenuItem
                      onSelect={() => {
                        if (!confirmDiscardIfNeeded()) return
                        const next = !showRaw
                        setShowRaw(next)
                        onRawChange?.(next)
                      }}
                    >
                      {showRaw ? 'View rendered' : 'View raw'}
                    </DropdownMenuItem>
                  ) : null}
                  {canMutateFiles ? (
                    <DropdownMenuItem
                      disabled={!canEditFile}
                      onSelect={() => {
                        setDraftContent(data.content)
                        setFormError('')
                        setMode('edit')
                      }}
                    >
                      Edit file
                    </DropdownMenuItem>
                  ) : null}
                  {canMutateFiles ? (
                    <DropdownMenuItem
                      className="dropdown-danger"
                      disabled={!data.revisionToken}
                      onSelect={() => {
                        if (!confirmDiscardIfNeeded()) return
                        beginDeleteFileMode()
                      }}
                    >
                      Delete file
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            </>
          ) : null}
        </div>
      </div>

      {mode === 'view' && fileFindOpen ? (
        <section
          className="mb-4 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] p-3"
          aria-label="find in current file"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <label className="block text-sm font-medium text-[var(--foreground)]" htmlFor="content-file-find">
                Find in this file
              </label>
              <input
                id="content-file-find"
                type="search"
                className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none ring-offset-2 ring-offset-[var(--background)] placeholder:text-[var(--muted-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                placeholder="Search the current file"
                value={fileFindQuery}
                ref={fileFindInputRef}
                onChange={(event) => setFileFindQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    cycleFileFindMatch(1)
                  }
                  if (event.key === 'Escape') {
                    setFileFindOpen(false)
                    setFileFindQuery('')
                    setFileFindCaseSensitive(false)
                    setActiveFileFindIndex(0)
                  }
                }}
                aria-label="find in file query"
                autoFocus
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]">
                <input
                  type="checkbox"
                  checked={fileFindCaseSensitive}
                  onChange={(event) => setFileFindCaseSensitive(event.target.checked)}
                />
                <span>Case sensitive</span>
              </label>
              <Button type="button" variant="secondary" size="sm" disabled={fileFindMatches.length === 0} onClick={() => cycleFileFindMatch(-1)}>
                Previous
              </Button>
              <Button type="button" variant="secondary" size="sm" disabled={fileFindMatches.length === 0} onClick={() => cycleFileFindMatch(1)}>
                Next
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close find in file"
                onClick={() => {
                  setFileFindOpen(false)
                  setFileFindQuery('')
                  setFileFindCaseSensitive(false)
                  setActiveFileFindIndex(0)
                }}
              >
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                  <path d="M4 4L12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  <path d="M12 4L4 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </Button>
            </div>
          </div>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">{fileFindSummary}</p>
          {activeFileFindMatch ? (
            <p className="mt-1 text-xs font-medium uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
              Match {activeFileFindIndex + 1} of {fileFindMatches.length}: line {activeFileFindMatch.line}, column {activeFileFindMatch.column}
            </p>
          ) : null}
          {trimmedFileFindQuery.length > 0 && fileFindMatches.length > 0 ? (
            <div className="mt-3 max-h-56 overflow-auto rounded-md border border-[var(--border)] bg-[var(--background)]">
              <ul className="divide-y divide-[var(--border)]" aria-label="find in file matches">
                {visibleFileFindMatches.map((match, index) => {
                  const isActive = index === activeFileFindIndex
                  return (
                    <li key={match.id}>
                      <button
                        type="button"
                        className={`flex w-full items-start justify-between gap-3 px-3 py-2 text-left text-sm ${
                          isActive ? 'bg-[var(--muted)] text-[var(--foreground)]' : 'text-[var(--foreground)] hover:bg-[var(--muted)]'
                        }`}
                        onClick={() => setActiveFileFindIndex(index)}
                        aria-pressed={isActive}
                      >
                        <span className="min-w-0 flex-1 break-words">
                          {match.before}
                          <mark className="rounded bg-[var(--warning-soft)] px-0.5 text-[var(--foreground)]">
                            {match.match}
                          </mark>
                          {match.after}
                        </span>
                        <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
                          Ln {match.line}, Col {match.column}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              {fileFindMatches.length > visibleFileFindMatches.length ? (
                <p className="border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
                  Showing the first {visibleFileFindMatches.length} matches of {fileFindMatches.length}.
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="content-panel-selection-root">
        {mode === 'edit' ? (
          <div ref={setSelectionRoot}>
            <InlineFileEditor
              path={selectedPath}
              content={draftContent}
              busy={busy}
              error={formError}
              onChange={setDraftContent}
              onSave={() => { void handleSaveEdit() }}
              onCancel={() => {
                if (!confirmDiscardIfNeeded()) return
                setDraftContent(data.content)
                setMode('view')
              }}
              onReloadFromDisk={() => { void reloadFileFromDisk() }}
            />
          </div>
        ) : mode === 'confirm-delete' ? (
          <div ref={setSelectionRoot}>
            <DeleteFileDialog
              path={selectedPath}
              name={selectedFileName}
              location={selectedFileLocation}
              confirmationName={fileDeleteConfirmationName}
              busy={busy}
              error={formError}
              onConfirmationNameChange={setFileDeleteConfirmationName}
              onConfirm={() => { void handleDeleteFile() }}
              onCancel={() => {
                setFormError('')
                setFileDeleteConfirmationName('')
                setMode('view')
              }}
            />
          </div>
        ) : (
          (() => {
            const PreviewComponent = previewRegistry[data.type].Component
            return (
              <ReadAloudRenderAllContext.Provider value={readAloudActive}>
              <PreviewComponent
                data={data}
                selectedPath={selectedPath}
                selectedFileName={selectedFileName}
                branch={branch}
                showRaw={effectiveShowRaw}
                jsonRoot={!effectiveShowRaw && jsonParseResult?.ok ? jsonParseResult.root : null}
                jsonError={jsonParseResult && !jsonParseResult.ok ? jsonParseResult.message : null}
                findQuery={fileFindOpen ? fileFindQuery : ''}
                findCaseSensitive={fileFindCaseSensitive}
                onNavigate={onNavigate}
                setSelectionRoot={setSelectionRoot}
              />
              </ReadAloudRenderAllContext.Provider>
            )
          })()
        )}
      </div>
      {readAloudActive && readAloud ? (
        <Suspense fallback={null}>
          <ReadAloudBar
            key={readAloud.key}
            ref={readAloudBarRef}
            getRoot={() => selectionRootRef.current}
            options={{ type: data.type, language: data.language, content: data.content, showRaw: effectiveShowRaw }}
            selection={readAloud.selection}
            onClose={() => setReadAloud(null)}
          />
        </Suspense>
      ) : null}
    </div>
  )
}
