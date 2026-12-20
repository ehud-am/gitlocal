import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from './services/api'
import ContentPanel from './components/ContentPanel/ContentPanel'
import FileTree from './components/FileTree/FileTree'
import PickerPage from './components/Picker/PickerPage'
import BranchSwitchDialog from './components/RepoContext/BranchSwitchDialog'
import RepoContextHeader from './components/RepoContext/RepoContextHeader'
import SearchPanel from './components/Search/SearchPanel'
import { ContentTabStrip } from './components/ContentTabs/ContentTabStrip'
import { TerminalPanel, type TerminalPanelHandle } from './components/TerminalPanel/TerminalPanel'
import { useTerminalPanelPreference } from './hooks/useTerminalPanelPreference'
import GoToPathDialog from './components/GoToPath/GoToPathDialog'
import ReadAloudSettingsDialog from './components/ReadAloud/ReadAloudSettingsDialog'
import { openReadAloudSettings } from './components/ReadAloud/events'
import { resolveGoToPath } from './lib/go-to-path'
import {
  FolderDeleteDialog,
  GitIdentityDialog,
} from './components/AppDialogs'
import { Button } from './components/ui/button'
import { BackIcon, ForwardIcon, GitHubIcon, GlobeIcon, GoToPathIcon, ParentFolderIcon, PanelToggleIcon, RefreshIcon, SpeakerIcon, TerminalIcon, ThemeIcon, ViewOptionsIcon } from './components/ui/icons'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './components/ui/dropdown-menu'
import { applyTheme, getInitialTheme, writeStoredTheme, type ThemeMode } from './services/theme'
import { parentPathOf } from './lib/utils'
import { isNativeSelectionControl } from './components/ContentPanel/content-panel-selection'
import {
  closeTab,
  closeTabsUnder,
  openTab,
  tabToActivateAfterClose,
  type FileTab,
} from './lib/file-tabs'
import {
  currentHistoryIndex,
  pushViewerHistoryEntry,
  readDefaultReaderPromptPreference,
  readRecentItems,
  readViewerState,
  rememberRecentChangedItems,
  rememberRecentItem,
  resetViewerState,
  writeDefaultReaderPromptPreference,
  writeViewerState,
} from './services/viewerState'
import type {
  Branch,
  BranchSwitchResponse,
  ChangedFileItem,
  ChangedFilesResponse,
  DefaultReaderPreference,
  FileSyncState,
  FolderOperationResult,
  GeneratedLocalVisibility,
  GitUserIdentity,
  LocalActionResponse,
  NavigationHintsResponse,
  NativeAppCommandEvent,
  NativeAppOutboundCommand,
  RepoInfo,
  RepoLocationResponse,
  RepoSummaryResponse,
  RepoSyncState,
  SearchContentKind,
  SearchMode,
  SearchPresentation,
  SearchResult,
  SearchTrackedMode,
  SshKeyCandidate,
  StartupOpenTarget,
  ViewerPathType,
  ViewerState,
} from './types'
import {
  describeBranchTarget,
  getErrorMessage,
  shouldRefreshActiveFileAfterSyncChange,
  updateBranchCacheAfterSwitch,
} from './lib/app-helpers'

type LandingAction = { label: string; action: 'create-file' }
type BranchScope = 'local' | 'remote'

interface BranchSwitchDialogState {
  target: string
  targetLabel: string
  targetScope: BranchScope
  response: BranchSwitchResponse
}

function ErrorScreen({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: { label: string; onClick: () => void }
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--background)] px-6 py-12">
      <div className="w-full max-w-lg rounded-md border border-[var(--border)] bg-[var(--card)] p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-[var(--foreground)]">{title}</h2>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">{description}</p>
        {action ? (
          <Button type="button" variant="secondary" className="mt-4" onClick={action.onClick}>
            {action.label}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

// The native macOS app's menu bar already exposes Refresh, Hide Dotfiles, and the tracked-file
// visibility submenu, so the browser-only "View options" toolbar control stays hidden there.
function isRunningInNativeApp(): boolean {
  return Boolean(
    (window as typeof window & { webkit?: { messageHandlers?: { gitlocalNative?: unknown } } }).webkit
      ?.messageHandlers?.gitlocalNative,
  )
}

function postNativeAppCommand(command: NativeAppOutboundCommand, value?: string): boolean {
  const messageHandlers = (window as typeof window & {
    webkit?: { messageHandlers?: { gitlocalNative?: { postMessage: (message: { command: NativeAppOutboundCommand; value?: string }) => void } } }
  }).webkit?.messageHandlers
  const handler = messageHandlers?.gitlocalNative
  if (!handler) return false
  handler.postMessage(value === undefined ? { command } : { command, value })
  return true
}

const WORKSPACE_QUERY_KEYS = [
  'info',
  'git-context',
  'branches',
  'tree',
  'file',
  'readme',
  'directory-readme',
  'sync',
  'repo-summary',
  'navigation-hints',
  'repo-location',
] as const

const GIT_STATE_QUERY_KEYS = ['git-context', 'branches', 'sync', 'repo-summary', 'navigation-hints'] as const

function invalidateQueryKeys(queryClient: QueryClient, keys: readonly string[]): Promise<unknown> {
  return Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
}

function computeEmptyState({
  visibleSelectedPath,
  hasRepoMismatch,
  isWorkingTreeBranchSelected,
  isGitRepo,
  rootEntryCount,
  canMutateFiles,
}: {
  visibleSelectedPath: string
  hasRepoMismatch: boolean
  isWorkingTreeBranchSelected: boolean
  isGitRepo: boolean | undefined
  rootEntryCount: number | undefined
  canMutateFiles: boolean
}): { title: string; detail: string; actions?: LandingAction[] } | undefined {
  if (visibleSelectedPath || hasRepoMismatch) return undefined

  if (isWorkingTreeBranchSelected && rootEntryCount === 0) {
    return {
      title: isGitRepo ? 'This repository is ready for a first file' : 'This folder is ready for a first file',
      detail: isGitRepo
        ? 'This repository looks newly initialized or empty, so GitLocal is showing a guided landing state instead of an empty document view.'
        : 'This folder does not have any visible files or folders yet, so GitLocal is showing a guided landing state instead of an empty document view.',
      actions: canMutateFiles ? [{ label: 'Create first file', action: 'create-file' }] : undefined,
    }
  }

  if (!isWorkingTreeBranchSelected) {
    return {
      title: 'Browsing a non-current branch',
      detail: 'This branch opens in read-only mode so you can compare tree contents without changing your working tree.',
    }
  }

  return undefined
}

export default function App() {
  const initialViewerState = readViewerState()
  const savedInitialViewerStateRef = useRef(initialViewerState)
  const savedInitialViewerStateAppliedRef = useRef(false)
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme())
  const [viewerRepoPath, setViewerRepoPath] = useState(initialViewerState.repoPath)
  // Root of the open GitLocal is applying right now; see the repository-change effect below.
  const acceptedOpenRootRef = useRef('')
  // Folder named by the URL GitLocal was loaded with, while it is being opened (a reload or a
  // bookmark of a folder other than the one the server has open).
  const pendingUrlRootRef = useRef(initialViewerState.repoPath)
  const [selectedPath, setSelectedPath] = useState('')
  const [selectedPathType, setSelectedPathType] = useState<ViewerPathType>('none')
  const [selectedPathLocalOnly, setSelectedPathLocalOnly] = useState(false)
  const [currentBranch, setCurrentBranch] = useState(initialViewerState.branch)
  const [showRaw, setShowRaw] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(initialViewerState.sidebarCollapsed)
  const [hideDotfiles, setHideDotfiles] = useState(initialViewerState.hideDotfiles)
  const [generatedLocalVisibility, setGeneratedLocalVisibility] = useState<GeneratedLocalVisibility>(initialViewerState.generatedLocalVisibility)
  const [searchPresentation, setSearchPresentation] = useState<SearchPresentation>(initialViewerState.searchPresentation)
  const [searchQuery, setSearchQuery] = useState(initialViewerState.searchQuery)
  const [searchMode, setSearchMode] = useState<SearchMode>(initialViewerState.searchMode)
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(initialViewerState.searchCaseSensitive)
  const [searchRootPath, setSearchRootPath] = useState(initialViewerState.searchRootPath)
  const [searchContentKind, setSearchContentKind] = useState<SearchContentKind>(initialViewerState.searchContentKind)
  const [searchTrackedMode, setSearchTrackedMode] = useState<SearchTrackedMode>(initialViewerState.searchTrackedMode)
  const [searchLimit, setSearchLimit] = useState(initialViewerState.searchLimit)
  const [statusMessage, setStatusMessage] = useState('')
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const [goToPathOpen, setGoToPathOpen] = useState(false)
  const [branchSwitchState, setBranchSwitchState] = useState<BranchSwitchDialogState | null>(null)
  const [branchSwitchCommitMessage, setBranchSwitchCommitMessage] = useState('')
  const [branchSwitchPending, setBranchSwitchPending] = useState(false)
  const [branchSwitchError, setBranchSwitchError] = useState('')
  const [gitIdentityDialogOpen, setGitIdentityDialogOpen] = useState(false)
  const [gitIdentityName, setGitIdentityName] = useState('')
  const [gitIdentityEmail, setGitIdentityEmail] = useState('')
  const [gitIdentitySshKeyPath, setGitIdentitySshKeyPath] = useState('')
  const [gitIdentitySshKeys, setGitIdentitySshKeys] = useState<SshKeyCandidate[]>([])
  const [gitIdentitySshKeysMessage, setGitIdentitySshKeysMessage] = useState('')
  const [gitIdentitySshKeysPending, setGitIdentitySshKeysPending] = useState(false)
  const [gitIdentityPending, setGitIdentityPending] = useState(false)
  const [gitIdentityError, setGitIdentityError] = useState('')
  const [folderDeletePreview, setFolderDeletePreview] = useState<FolderOperationResult | null>(null)
  const [folderDeleteConfirmationName, setFolderDeleteConfirmationName] = useState('')
  const [folderDeletePending, setFolderDeletePending] = useState(false)
  const [folderDeleteError, setFolderDeleteError] = useState('')
  const [changedFiles, setChangedFiles] = useState<ChangedFilesResponse | null>(null)
  const [recentItems, setRecentItems] = useState(() => readRecentItems())
  const [treeRefreshToken, setTreeRefreshToken] = useState(0)
  const [nativeFindToken, setNativeFindToken] = useState(0)
  const [nativeSelectAllToken, setNativeSelectAllToken] = useState(0)
  const [nativeDefaultReaderAvailable, setNativeDefaultReaderAvailable] = useState(false)
  const [defaultReaderPreference, setDefaultReaderPreference] = useState<DefaultReaderPreference>(() => readDefaultReaderPromptPreference())
  const [defaultReaderSetupPending, setDefaultReaderSetupPending] = useState(false)
  const [refreshingCurrentView, setRefreshingCurrentView] = useState(false)
  // Main-view tabs (spec 049): every opened file gets a tab; the folder view is the permanent
  // first tab and remembers the last folder browsed so closing file tabs returns to it.
  const [fileTabs, setFileTabs] = useState<FileTab[]>(() =>
    (initialViewerState.tabs ?? []).map((path) => ({ path, localOnly: false })),
  )
  const [folderView, setFolderView] = useState(() => ({
    path: initialViewerState.pathType === 'dir' ? initialViewerState.path : '',
    localOnly: false,
  }))
  const previousActiveFileRef = useRef('')
  const tabsRepoPathRef = useRef(initialViewerState.repoPath)
  const queryClient = useQueryClient()
  const lastRevisionRef = useRef('')
  const nativeRefreshPendingRef = useRef(false)
  const startupOpenTargetAppliedRef = useRef('')
  const startupFolderFallbackAppliedRef = useRef(false)
  const terminalPanelRef = useRef<TerminalPanelHandle>(null)
  const { dockPosition, setDockPosition, effectiveDockPosition } = useTerminalPanelPreference()

  const { data: baseInfo, isLoading, isError: isInfoError, error: infoError } = useQuery({
    queryKey: ['info'],
    queryFn: api.getInfo,
  })

  const { data: startupOpenTargetResponse, isFetched: startupOpenTargetFetched } = useQuery({
    queryKey: ['startup-open-target'],
    queryFn: api.getStartupOpenTarget,
  })

  const { data: startupFolderResponse } = useQuery({
    queryKey: ['startup-folder'],
    queryFn: api.getStartupFolder,
  })

  const { data: gitContext } = useQuery({
    queryKey: ['git-context'],
    queryFn: api.getGitContext,
    enabled: !!baseInfo?.isGitRepo,
  })

  const info = useMemo<RepoInfo | undefined>(() => {
    if (!baseInfo) return undefined
    if (!baseInfo.isGitRepo) return baseInfo
    return {
      ...baseInfo,
      gitContext: gitContext ?? baseInfo.gitContext ?? null,
    }
  }, [baseInfo, gitContext])

  const hasRepoMismatch = Boolean(info && !info.pickerMode && viewerRepoPath && info.path && viewerRepoPath !== info.path)

  const { data: branches } = useQuery({
    queryKey: ['branches'],
    queryFn: api.getBranches,
    enabled: !!info?.isGitRepo,
  })

  const { data: syncStatus } = useQuery({
    queryKey: ['sync', selectedPath, currentBranch],
    queryFn: () => api.getSyncStatus(selectedPath, currentBranch),
    enabled: !!info?.isGitRepo && !hasRepoMismatch,
    refetchInterval: 3000,
  })

  const { data: repoSummary } = useQuery<RepoSummaryResponse>({
    queryKey: ['repo-summary', currentBranch],
    queryFn: () => api.getRepoSummary(currentBranch),
    enabled: !!info?.isGitRepo && !hasRepoMismatch,
  })

  const { data: navigationHints } = useQuery<NavigationHintsResponse>({
    queryKey: ['navigation-hints', currentBranch, generatedLocalVisibility],
    queryFn: () => api.getNavigationHints(currentBranch, true, generatedLocalVisibility !== 'hide'),
    enabled: !!info?.isGitRepo && !hasRepoMismatch,
  })

  const { data: repoLocation } = useQuery<RepoLocationResponse>({
    queryKey: ['repo-location', info?.path ?? '', selectedPath, currentBranch],
    queryFn: () => api.getRepoLocation(selectedPath, currentBranch),
    enabled: !!info && !hasRepoMismatch,
  })

  useEffect(() => {
    applyTheme(theme)
    writeStoredTheme(theme)
  }, [theme])

  useEffect(() => {
    if (info?.isGitRepo && info.currentBranch && !currentBranch) {
      setCurrentBranch(info.currentBranch)
    } else if (info && !info.isGitRepo && currentBranch) {
      setCurrentBranch('')
    }
  }, [currentBranch, info])

  useEffect(() => {
    if (!info?.isGitRepo || !branches) return

    if (branches.length === 0) {
      if (currentBranch) {
        setCurrentBranch('')
        setStatusMessage('GitLocal cleared the saved branch because this repository has no commits yet.')
      }
      return
    }

    if (!currentBranch) return

    const branchExists = branches.some((branch) =>
      branch.name === currentBranch || branch.trackingRef === currentBranch,
    )
    if (branchExists) return

    const fallbackBranch =
      info.currentBranch
      || branches.find((branch) => branch.isCurrent)?.name
      || branches[0]?.trackingRef
      || branches[0]?.name
      || ''

    if (!fallbackBranch || fallbackBranch === currentBranch) return

    setCurrentBranch(fallbackBranch)
    setStatusMessage('GitLocal reset the saved branch because it is not available in this repository.')
  }, [branches, currentBranch, info])

  useEffect(() => {
    if (!info || info.pickerMode || !info.path) return

    if (!viewerRepoPath) {
      setViewerRepoPath(info.path)
      return
    }

    if (viewerRepoPath === info.path) {
      if (acceptedOpenRootRef.current === info.path) acceptedOpenRootRef.current = ''
      return
    }

    // The server root changed because GitLocal itself just opened a path there (Go to, a native
    // open, entering a repository): keep the selection that open is applying, and take the new
    // root's branch. The refreshed info can render before or after that selection lands.
    if (acceptedOpenRootRef.current === info.path) {
      acceptedOpenRootRef.current = ''
      setViewerRepoPath(info.path)
      // Cleared here; the branch effect then picks the new root's current branch.
      setCurrentBranch('')
      return
    }

    if (pendingUrlRootRef.current && pendingUrlRootRef.current === viewerRepoPath) return

    setViewerRepoPath(info.path)
    setSelectedPath('')
    setSelectedPathType('none')
    setSelectedPathLocalOnly(false)
    setShowRaw(false)
    setSearchPresentation('collapsed')
    setSearchQuery('')
    setSearchMode('both')
    setSearchCaseSensitive(false)
    setStatusMessage('GitLocal reset the saved file context because you opened a different folder.')
    lastRevisionRef.current = ''

    if (info.isGitRepo && currentBranch !== info.currentBranch) {
      setCurrentBranch(info.currentBranch || '')
    } else if (!info.isGitRepo && currentBranch) {
      setCurrentBranch('')
    }
  }, [currentBranch, info, viewerRepoPath])

  const viewerStateSnapshot = useMemo(
    () => ({
      repoPath: viewerRepoPath,
      branch: currentBranch,
      path: selectedPath,
      pathType: selectedPathType,
      raw: showRaw,
      sidebarCollapsed,
      hideDotfiles,
      generatedLocalVisibility,
      searchPresentation,
      searchQuery,
      searchMode,
      searchCaseSensitive,
      searchRootPath,
      searchContentKind,
      searchTrackedMode,
      searchLimit,
      tabs: fileTabs.map((tab) => tab.path),
    }),
    [currentBranch, fileTabs, generatedLocalVisibility, hideDotfiles, searchCaseSensitive, searchContentKind, searchLimit, searchMode, searchPresentation, searchQuery, searchRootPath, searchTrackedMode, selectedPath, selectedPathType, showRaw, sidebarCollapsed, viewerRepoPath],
  )

  // Back/Forward, as in Finder: each move to another folder or file adds a browser history entry,
  // which the URL writer below then fills in, so the browser's own Back/Forward work too. A move
  // GitLocal makes by itself right after one of yours (entering a repository you clicked into)
  // takes over that entry instead of adding one.
  const [historyPosition, setHistoryPosition] = useState(() => {
    const index = currentHistoryIndex()
    return { index, length: index + 1 }
  })
  const historyKeyRef = useRef('')
  const replaceNextHistoryEntryRef = useRef(false)
  const restoringHistoryRef = useRef(false)
  useEffect(() => {
    if (!startupOpenTargetFetched || !viewerRepoPath || hasRepoMismatch) return
    const key = `${viewerRepoPath}\n${selectedPath}`
    const previous = historyKeyRef.current
    historyKeyRef.current = key
    if (!previous || previous === key) return
    if (restoringHistoryRef.current || replaceNextHistoryEntryRef.current) {
      restoringHistoryRef.current = false
      replaceNextHistoryEntryRef.current = false
      return
    }
    const index = pushViewerHistoryEntry()
    setHistoryPosition({ index, length: index + 1 })
  }, [hasRepoMismatch, selectedPath, startupOpenTargetFetched, viewerRepoPath])

  const openViewerLocationRef = useRef<(target: ViewerState) => void>(() => {})
  const openAbsoluteLocationRef = useRef<(absolutePath: string, selection?: { path: string; type: 'file' | 'dir' }) => Promise<boolean>>(async () => false)
  const navigateParentRef = useRef<() => void>(() => {})

  // Finder keys: Cmd/Ctrl+Up opens the enclosing folder. The macOS app has no browser Back/Forward
  // keys of its own, so it gets Cmd+[ / Cmd+] and Alt+Left/Right here; browsers already have them.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target && (isNativeSelectionControl(target) || target.closest('select, .xterm'))) return
      if (event.key === 'ArrowUp' && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault()
        navigateParentRef.current()
        return
      }
      if (!isRunningInNativeApp() || event.shiftKey) return
      const back = (event.metaKey && !event.altKey && event.key === '[') || (event.altKey && !event.metaKey && event.key === 'ArrowLeft')
      const forward = (event.metaKey && !event.altKey && event.key === ']') || (event.altKey && !event.metaKey && event.key === 'ArrowRight')
      if (!back && !forward) return
      event.preventDefault()
      if (back) window.history.back()
      else window.history.forward()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])
  useEffect(() => {
    const handlePopState = () => {
      const index = currentHistoryIndex()
      setHistoryPosition((position) => ({ index, length: Math.max(position.length, index + 1) }))
      openViewerLocationRef.current(readViewerState())
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  // Status messages report what just happened; they clear themselves instead of holding a band
  // of the window until the next navigation.
  useEffect(() => {
    if (!statusMessage) return
    const timer = window.setTimeout(() => setStatusMessage(''), 8000)
    return () => window.clearTimeout(timer)
  }, [statusMessage])

  // Gated separately from the snapshot above: this effect only decides *whether* to persist
  // (wait for the startup open-target fetch), not *what* to persist.
  useEffect(() => {
    if (!startupOpenTargetFetched) return
    writeViewerState(viewerStateSnapshot)
  }, [startupOpenTargetFetched, viewerStateSnapshot])

  // Keeps the native app's "Hide Dotfiles" menu checkmark in sync however hideDotfiles changed —
  // via this toolbar control or via the menu item itself dispatching 'toggle-dotfiles'.
  useEffect(() => {
    postNativeAppCommand('dotfiles-state', String(hideDotfiles))
  }, [hideDotfiles])

  // Keeps the native app's "Tracked/All/Local" submenu checkmark in sync however
  // generatedLocalVisibility changed — via this toolbar control or via the submenu itself
  // dispatching 'set-tracked-visibility'.
  useEffect(() => {
    postNativeAppCommand('tracked-visibility-state', generatedLocalVisibility)
  }, [generatedLocalVisibility])

  useEffect(() => {
    if (searchQuery.trim().length > 0 && searchPresentation !== 'expanded') {
      setSearchPresentation('expanded')
    }
  }, [searchPresentation, searchQuery])

  useEffect(() => {
    if (!info?.currentBranch || currentBranch === info.currentBranch) return
    setSelectedPathLocalOnly(false)
  }, [currentBranch, info?.currentBranch])

  // Tabs belong to one repository root. Any switch to another root (a different folder at launch,
  // a startup open target or a macOS open-file event in another repository) drops them. This
  // runs before the effect below, so a file opened in the new root still gets its tab.
  useEffect(() => {
    if (!viewerRepoPath) return
    const previousRepoPath = tabsRepoPathRef.current
    tabsRepoPathRef.current = viewerRepoPath
    if (!previousRepoPath || previousRepoPath === viewerRepoPath) return
    setFileTabs([])
    setFolderView({ path: '', localOnly: false })
    previousActiveFileRef.current = ''
  }, [viewerRepoPath])

  // Whatever route selected a file (tree, search, links, startup restore, a created file), it
  // shows up as a tab; selecting a folder moves the folder tab there. New tabs open right after
  // the previously active file tab, like VS Code.
  useEffect(() => {
    if (selectedPathType === 'file' && selectedPath) {
      const previousActiveFile = previousActiveFileRef.current
      setFileTabs((tabs) => openTab(tabs, selectedPath, selectedPathLocalOnly, previousActiveFile))
      previousActiveFileRef.current = selectedPath
      return
    }
    setFolderView({ path: selectedPath, localOnly: selectedPathLocalOnly })
    previousActiveFileRef.current = ''
  }, [selectedPath, selectedPathLocalOnly, selectedPathType])

  useEffect(() => {
    if (!syncStatus) return

    if (lastRevisionRef.current && lastRevisionRef.current !== syncStatus.workingTreeRevision) {
      queryClient.invalidateQueries({ queryKey: ['tree'] }).catch(() => {})
      if (shouldRefreshActiveFileAfterSyncChange(syncStatus)) {
        queryClient.invalidateQueries({ queryKey: ['file'] }).catch(() => {})
      }
      queryClient.invalidateQueries({ queryKey: ['repo-summary'] }).catch(() => {})
      queryClient.invalidateQueries({ queryKey: ['navigation-hints'] }).catch(() => {})
    }
    lastRevisionRef.current = syncStatus.workingTreeRevision

    if (syncStatus.currentPath && syncStatus.currentPathType === 'missing') {
      const missingPath = syncStatus.currentPath
      setFileTabs((tabs) => closeTab(tabs, missingPath))
      setStatusMessage(syncStatus.activePathNotice?.message ?? syncStatus.statusMessage)
      setSelectedPath(syncStatus.resolvedPath)
      setSelectedPathType(syncStatus.resolvedPathType === 'missing' ? 'none' : syncStatus.resolvedPathType)
      setSelectedPathLocalOnly(false)
      setShowRaw(false)
      return
    }

    if (syncStatus.activePathNotice?.message || syncStatus.statusMessage) {
      setStatusMessage(syncStatus.activePathNotice?.message ?? syncStatus.statusMessage)
    }

    if (selectedPath === syncStatus.currentPath && syncStatus.currentPathType !== 'missing') {
      setSelectedPathType(syncStatus.currentPathType)
    }
  }, [queryClient, selectedPath, syncStatus])

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges) return
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [hasUnsavedChanges])

  const refreshCurrentView = useCallback(async (): Promise<void> => {
    if (hasUnsavedChanges && !window.confirm('Discard your unsaved file changes?')) return
    if (nativeRefreshPendingRef.current) return
    nativeRefreshPendingRef.current = true
    setRefreshingCurrentView(true)
    setStatusMessage('Refreshing current view...')
    setTreeRefreshToken((value) => value + 1)

    try {
      // 'startup-folder' isn't part of WORKSPACE_QUERY_KEYS (kept separate from the open-target
      // acceptance flow that also uses that list) because a manual Refresh is the only realistic
      // trigger for it — window refocus refetching is disabled globally (see main.tsx), and this
      // query only changes as a side effect of a self-heal (recoverIfRepoPathUnavailable) that a
      // Refresh may have just caused by re-fetching 'info'.
      await Promise.all([invalidateQueryKeys(queryClient, WORKSPACE_QUERY_KEYS), queryClient.invalidateQueries({ queryKey: ['startup-folder'] })])
      setStatusMessage('Current view refreshed.')
    } finally {
      nativeRefreshPendingRef.current = false
      setRefreshingCurrentView(false)
    }
  }, [hasUnsavedChanges, queryClient])

  const persistDefaultReaderPreference = useCallback((status: DefaultReaderPreference['status'], message = '') => {
    const preference = writeDefaultReaderPromptPreference(status, message)
    setDefaultReaderPreference(preference)
    api.updateDefaultReaderPreference({
      status,
      askedAt: preference.askedAt,
      answeredAt: preference.answeredAt,
      message,
    }).catch(() => {})
    return preference
  }, [])

  const invalidateWorkspaceQueries = useCallback(async (): Promise<void> => {
    await invalidateQueryKeys(queryClient, WORKSPACE_QUERY_KEYS)
  }, [queryClient])

  const viewerRepoPathRef = useRef(viewerRepoPath)
  viewerRepoPathRef.current = viewerRepoPath

  const applyAcceptedOpenTarget = useCallback((target: Pick<StartupOpenTarget, 'rootPath' | 'selectedPath' | 'selectedPathType' | 'message'>): void => {
    // A different root has its own branches: drop the old one so the new root's current branch
    // is picked up, instead of carrying a branch name that may not exist there.
    if (viewerRepoPathRef.current && viewerRepoPathRef.current !== target.rootPath) {
      setCurrentBranch('')
      acceptedOpenRootRef.current = target.rootPath
    }
    setViewerRepoPath(target.rootPath)
    setSelectedPath(target.selectedPath)
    setSelectedPathType(target.selectedPathType)
    setSelectedPathLocalOnly(false)
    setShowRaw(false)
    setStatusMessage(target.message)
    setTreeRefreshToken((value) => value + 1)
    lastRevisionRef.current = ''
    if (target.selectedPath) {
      setRecentItems(rememberRecentItem({
        root: target.rootPath,
        path: target.selectedPath,
        type: target.selectedPathType === 'dir' ? 'folder' : 'file',
        label: target.selectedPath.split('/').pop() || target.selectedPath,
        available: true,
      }))
    }
  }, [])

  const applyOpenFailure = useCallback((message: string, clearSelection: boolean): void => {
    if (clearSelection) {
      setSelectedPath('')
      setSelectedPathType('none')
      setSelectedPathLocalOnly(false)
      setShowRaw(false)
    }
    setStatusMessage(message)
  }, [])

  // `quiet` is for plain navigation (path bar, parent folder, Back/Forward): like Finder, moving
  // to another folder doesn't need a banner saying so.
  const applyLocalOpenResponse = useCallback(async (response: LocalActionResponse, quiet = false): Promise<void> => {
    if (!response.ok || !response.rootPath) {
      applyOpenFailure(response.message || response.error || 'GitLocal could not open that file.', false)
      return
    }

    // Opening a file in another repository switches the server's root. Refresh the repository
    // info first: otherwise the stale info.path makes the repository-mismatch reset above clear
    // the file we are about to select, and the view lands on the new root without it.
    if (response.rootPath !== viewerRepoPathRef.current) {
      acceptedOpenRootRef.current = response.rootPath
      // Git queries are disabled for a plain folder, and a disabled query keeps its last data, so
      // drop the old root's repository state rather than show it under the new root.
      for (const key of GIT_STATE_QUERY_KEYS) queryClient.removeQueries({ queryKey: [key] })
    }
    await queryClient.refetchQueries({ queryKey: ['info'] })
    applyAcceptedOpenTarget({
      rootPath: response.rootPath,
      selectedPath: response.selectedPath ?? '',
      selectedPathType: response.selectedPathType ?? 'none',
      message: quiet ? '' : response.message || (response.selectedPath ? `Opened ${response.selectedPath}.` : `Opened ${response.rootPath}.`),
    })
    await invalidateWorkspaceQueries()
  }, [applyAcceptedOpenTarget, applyOpenFailure, invalidateWorkspaceQueries, queryClient])

  // Entering a Git repository from a plain folder (or a repository nested in another one) makes
  // that repository the open root, so its branch, sync and change state apply (#130). The
  // location query reports the repository that contains the current selection; when that is
  // not the open root, reopen at the selection's absolute path, which the server roots at the
  // repository with the same folder or file selected.
  const enteredRepositoryRef = useRef('')
  useEffect(() => {
    const repositoryRootPath = repoLocation?.repositoryRootPath
    if (!info || info.pickerMode || !info.path || !repositoryRootPath) return
    if (hasRepoMismatch || viewerRepoPath !== info.path || repositoryRootPath === info.path) return
    const absolutePath = selectedPath ? `${info.path}/${selectedPath}` : info.path
    const attemptKey = `${info.path}|${absolutePath}`
    if (enteredRepositoryRef.current === attemptKey) return
    enteredRepositoryRef.current = attemptKey
    const repositoryName = repositoryRootPath.split(/[\\/]/).pop()
    // Same move as the click that selected this folder, so it takes that click's history entry.
    replaceNextHistoryEntryRef.current = true
    void api.openRepository(absolutePath)
      .then((response) => applyLocalOpenResponse({
        ...response,
        message: response.ok && response.rootPath ? `Opened the Git repository ${repositoryName}.` : response.message,
      }))
      .catch((error) => applyOpenFailure(getErrorMessage(error, 'GitLocal could not open the Git repository.'), false))
  }, [applyLocalOpenResponse, applyOpenFailure, hasRepoMismatch, info, repoLocation, selectedPath, viewerRepoPath])

  const openNativeFile = useCallback(async (path: string): Promise<void> => {
    if (!path.trim()) {
      applyOpenFailure('GitLocal could not open the requested file because macOS did not provide a path.', false)
      return
    }
    if (!confirmDiscardChanges()) return

    try {
      const response = await api.openRepository(path)
      await applyLocalOpenResponse(response)
    } catch (error) {
      applyOpenFailure(getErrorMessage(error, 'GitLocal could not open the requested file.'), false)
    }
  }, [applyLocalOpenResponse, applyOpenFailure])

  useEffect(() => {
    const handleNativeCommand = (event: Event) => {
      const detail = (event as NativeAppCommandEvent).detail
      const command = detail?.command
      if (command === 'find') {
        event.preventDefault()
        setNativeFindToken((value) => value + 1)
        return
      }

      if (command === 'refresh') {
        event.preventDefault()
        void refreshCurrentView()
        return
      }

      if (command === 'select-all-panel') {
        event.preventDefault()
        setNativeSelectAllToken((value) => value + 1)
        return
      }

      if (command === 'toggle-terminal') {
        event.preventDefault()
        terminalPanelRef.current?.toggleTerminal()
        return
      }

      if (command === 'toggle-dotfiles') {
        event.preventDefault()
        setHideDotfiles((value) => !value)
        return
      }

      if (command === 'set-tracked-visibility') {
        event.preventDefault()
        const target = detail?.message
        if (target === 'hide' || target === 'show' || target === 'only') {
          setGeneratedLocalVisibility(target)
        }
        return
      }

      if (command === 'default-reader-available') {
        event.preventDefault()
        setNativeDefaultReaderAvailable(true)
        return
      }

      if (command === 'default-reader-setup-succeeded') {
        event.preventDefault()
        setDefaultReaderSetupPending(false)
        persistDefaultReaderPreference('accepted', detail?.message ?? 'GitLocal is now the default Markdown reader.')
        setStatusMessage(detail?.message ?? 'GitLocal is now the default Markdown reader.')
        return
      }

      if (command === 'default-reader-setup-failed') {
        event.preventDefault()
        setDefaultReaderSetupPending(false)
        persistDefaultReaderPreference('failed', detail?.message ?? 'GitLocal could not update the default Markdown reader.')
        setStatusMessage(detail?.message ?? 'GitLocal could not update the default Markdown reader.')
        return
      }

      if (command === 'open-file') {
        event.preventDefault()
        void openNativeFile(detail?.path ?? '')
      }
    }

    window.addEventListener('gitlocal:native-command', handleNativeCommand)
    return () => window.removeEventListener('gitlocal:native-command', handleNativeCommand)
  }, [openNativeFile, persistDefaultReaderPreference, refreshCurrentView])

  // Cmd/Ctrl+R is unusable as a browser shortcut (every browser reserves it for page reload),
  // so the browser distribution's refresh shortcut is Ctrl+Alt+R instead. The native macOS app
  // keeps its own Cmd+R menu item, wired through the 'refresh' native-command branch above.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'r' || !event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      void refreshCurrentView()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [refreshCurrentView])

  // Ctrl+Alt+G opens "Go to path", following the Ctrl+Alt+R refresh shortcut's pattern.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'g' || !event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      setGoToPathOpen(true)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (!nativeDefaultReaderAvailable) return
    api.getDefaultReaderPreference()
      .then((response) => {
        if (response.preference.status !== 'not-asked') {
          setDefaultReaderPreference(response.preference)
        }
      })
      .catch(() => {})
  }, [nativeDefaultReaderAvailable])

  useEffect(() => {
    const target = startupOpenTargetResponse?.target
    if (!startupOpenTargetFetched) return
    if (!target) {
      if (savedInitialViewerStateAppliedRef.current) return
      savedInitialViewerStateAppliedRef.current = true
      const saved = savedInitialViewerStateRef.current
      if (info && !info.pickerMode && saved.repoPath && info.path && saved.repoPath !== info.path) {
        // The URL names another folder than the one the server has open: open that folder, so a
        // reload or a bookmark shows what its address says.
        setSelectedPath('')
        setSelectedPathType('none')
        setShowRaw(false)
        const fallbackRoot = info.path
        const selection = saved.path ? { path: saved.path, type: saved.pathType === 'file' ? 'file' as const : 'dir' as const } : undefined
        void openAbsoluteLocationRef.current(saved.repoPath, selection).then((opened) => {
          pendingUrlRootRef.current = ''
          if (opened) return
          setViewerRepoPath(fallbackRoot)
          setStatusMessage(`GitLocal could not open ${saved.repoPath}, so it shows ${fallbackRoot} instead.`)
        })
        return
      }
      setSelectedPath(saved.path)
      setSelectedPathType(saved.pathType)
      setShowRaw(saved.raw)
      return
    }
    const targetKey = `${target.receivedAt}:${target.inputPath}:${target.status}`
    if (startupOpenTargetAppliedRef.current === targetKey) return
    startupOpenTargetAppliedRef.current = targetKey

    if (target.status === 'accepted' && target.rootPath) {
      applyAcceptedOpenTarget(target)
      void invalidateWorkspaceQueries()
      return
    }

    applyOpenFailure(target.message || 'GitLocal could not open the requested startup file.', true)
  }, [applyAcceptedOpenTarget, applyOpenFailure, info, invalidateWorkspaceQueries, startupOpenTargetFetched, startupOpenTargetResponse])

  useEffect(() => {
    if (startupFolderFallbackAppliedRef.current) return
    if (!info || info.pickerMode) return
    const fallbackReason = startupFolderResponse?.fallbackReason
    if (!fallbackReason) return
    startupFolderFallbackAppliedRef.current = true
    setStatusMessage(fallbackReason)
  }, [info, startupFolderResponse])

  const showDefaultReaderPrompt =
    nativeDefaultReaderAvailable
    && !defaultReaderSetupPending
    && (defaultReaderPreference.status === 'not-asked' || defaultReaderPreference.status === 'failed')

  function declineDefaultReaderSetup(): void {
    persistDefaultReaderPreference('declined', 'GitLocal will not become the default Markdown reader unless you choose it later.')
    setStatusMessage('GitLocal will not become the default Markdown reader unless you choose it later.')
  }

  function requestDefaultReaderSetup(): void {
    setDefaultReaderSetupPending(true)
    const posted = postNativeAppCommand('set-default-markdown-reader')
    if (!posted) {
      setDefaultReaderSetupPending(false)
      persistDefaultReaderPreference('failed', 'Default Markdown reader setup is only available in the macOS app.')
      setStatusMessage('Default Markdown reader setup is only available in the macOS app.')
    }
  }

  function confirmDiscardChanges(): boolean {
    if (!hasUnsavedChanges) return true
    return window.confirm('Discard your unsaved file changes?')
  }

  function selectPath(path: string, type: 'file' | 'dir', localOnly = false): boolean {
    if (!confirmDiscardChanges()) return false
    navigateTo(path, type, localOnly)
    return true
  }

  function navigateTo(path: string, type: 'file' | 'dir', localOnly: boolean): void {
    setSelectedPath(path)
    setSelectedPathType(path ? type : 'none')
    setSelectedPathLocalOnly(path ? localOnly : false)
    setStatusMessage('')
    setShowRaw(false)
    if (path) {
      setRecentItems(rememberRecentItem({
        root: viewerRepoPathRef.current,
        path,
        type: type === 'file' ? 'file' : 'folder',
        label: path.split('/').pop() || path,
        available: true,
      }))
    }
  }

  // Paths inside the open root are browsed in place; anything else goes through the same
  // open-repository flow as a file opened from Finder. Returns an error for the dialog, or null.
  async function handleGoToPath(input: string): Promise<string | null> {
    const target = resolveGoToPath(input, info?.path ?? '')
    try {
      if (target.kind === 'empty') return 'Enter a path to go to.'
      if (target.kind === 'root') {
        selectPath('', 'dir')
        return null
      }
      if (target.kind === 'in-root') {
        const status = await api.getSyncStatus(target.path, currentBranch)
        if (status.currentPathType !== 'file' && status.currentPathType !== 'dir') {
          return `Nothing found at ${target.path}.`
        }
        selectPath(target.path, status.currentPathType)
        return null
      }
      if (!confirmDiscardChanges()) return null
      const response = await api.openRepository(target.path)
      if (!response.ok || !response.rootPath) {
        return response.message || response.error || `GitLocal could not open ${target.path}.`
      }
      await applyLocalOpenResponse(response)
      return null
    } catch (error) {
      return getErrorMessage(error, 'GitLocal could not open that path.')
    }
  }

  function handleSelectFolderTab(): void {
    if (selectedPathType !== 'file') return
    selectPath(folderView.path, 'dir', folderView.localOnly)
  }

  function handleSelectFileTab(path: string): void {
    if (selectedPathType === 'file' && selectedPath === path) return
    const tab = fileTabs.find((candidate) => candidate.path === path)
    selectPath(path, 'file', tab?.localOnly ?? false)
  }

  // Closing an inactive tab never touches the view. Closing the active one (after the usual
  // unsaved-changes check) activates its right neighbor, else its left one, else the folder view.
  function handleCloseTab(path: string): void {
    const isActive = selectedPathType === 'file' && selectedPath === path
    if (!isActive) {
      setFileTabs((tabs) => closeTab(tabs, path))
      return
    }
    if (!confirmDiscardChanges()) return
    const nextTab = tabToActivateAfterClose(fileTabs, path)
    setFileTabs((tabs) => closeTab(tabs, path))
    if (nextTab) {
      navigateTo(nextTab.path, 'file', nextTab.localOnly)
    } else {
      navigateTo(folderView.path, 'dir', folderView.localOnly)
    }
  }

  function handleCloseAllTabs(): void {
    if (selectedPathType === 'file' && !confirmDiscardChanges()) return
    setFileTabs([])
    if (selectedPathType === 'file') {
      navigateTo(folderView.path, 'dir', folderView.localOnly)
    }
  }

  function handleSelectFile(path: string, localOnly = false): boolean {
    return selectPath(path, 'file', localOnly)
  }

  function handleSelectFolder(path: string, localOnly = false): boolean {
    return selectPath(path, 'dir', localOnly)
  }

  async function openChangedFiles(): Promise<void> {
    try {
      const response = await api.getChangedFiles(currentBranch, true)
      setChangedFiles(response)
      setRecentItems(rememberRecentChangedItems(response.items.slice(0, 8).map((item) => ({
        root: viewerRepoPathRef.current,
        path: item.path,
        type: item.type === 'folder' ? 'folder' : 'file',
        label: item.name,
        available: item.canOpen,
        lastChangedAt: response.checkedAt,
      }))))
    } catch {
      setStatusMessage('GitLocal could not load changed files.')
    }
  }

  function openSearch(): void {
    setSearchPresentation('expanded')
  }

  function handleOpenChangedFile(item: ChangedFileItem): void {
    const localOnly = item.generatedLocalState !== 'tracked'
    if (!item.canOpen) {
      const parentPath = parentPathOf(item.path)
      handleSelectFolder(parentPath, false)
      setStatusMessage(`${item.path} is no longer available. GitLocal opened its parent folder.`)
      return
    }

    if (item.type === 'folder') {
      handleSelectFolder(item.path, localOnly)
      return
    }

    handleSelectFile(item.path, localOnly)
  }

  function handleSelectSearchResult(result: SearchResult) {
    const didNavigate = result.type === 'dir'
      ? handleSelectFolder(result.path, result.localOnly)
      : handleSelectFile(result.path, result.localOnly)
    if (!didNavigate) return
    setSearchPresentation('collapsed')
    setSearchQuery('')
  }

  async function handleBrowseParentFolder() {
    const result = await api.showParentFolder()
    if (result.ok && result.rootPath) {
      // The parent opens in this same view: as a plain folder, or as the repository it is in.
      await applyLocalOpenResponse(result, true)
      return
    }
    // No readable parent: the server fell back to its default location in the folder picker.
    if (result.ok) {
      resetViewerState()
      window.location.reload()
      return
    }
    setStatusMessage(result.message || result.error || 'GitLocal could not open the parent folder.')
  }

  function absolutePathInRoot(path: string): string {
    return path ? `${info!.path}/${path}` : info!.path
  }

  // Shared end of "Run git init" and "Clone into subfolder": open the repository they made.
  async function openCreatedRepository(result: LocalActionResponse, message: string): Promise<void> {
    if (!result.ok || !result.path) {
      setStatusMessage(result.error)
      return
    }
    const response = await api.openRepository(result.path)
    await applyLocalOpenResponse(response.ok ? { ...response, message } : response)
  }

  // The folder picker's "Run git init" and "Clone into subfolder", available in the folder view
  // too now that Parent Folder no longer passes through the picker. Both open the new repository.
  async function handleInitGitHere(path: string): Promise<void> {
    if (!confirmDiscardChanges()) return
    try {
      const result = await api.initFolderRepository({ path: absolutePathInRoot(path) })
      await openCreatedRepository(result, `Initialized Git in ${result.path}.`)
    } catch (error) {
      setStatusMessage(getErrorMessage(error, 'GitLocal could not initialize Git in this folder.'))
    }
  }

  async function handleCloneIntoHere(path: string): Promise<void> {
    const repositoryUrl = window.prompt('Repository URL to clone')?.trim()
    if (!repositoryUrl) return
    const suggestedName = repositoryUrl.split('/').pop()!.replace(/\.git$/i, '')
    const name = window.prompt('Clone into subfolder', suggestedName)?.trim()
    if (!name || !confirmDiscardChanges()) return
    setStatusMessage(`Cloning ${repositoryUrl}...`)
    try {
      const result = await api.cloneRepositoryIntoFolder({ parentPath: absolutePathInRoot(path), name, repositoryUrl })
      await openCreatedRepository(result, `Cloned ${repositoryUrl} into ${name}.`)
    } catch (error) {
      setStatusMessage(getErrorMessage(error, 'GitLocal could not clone the repository.'))
    }
  }

  // Enclosing folder (Finder's Cmd+Up): the same move from the toolbar, the ".." row and the
  // keyboard. From the top of the open folder it opens the folder above, repository or not.
  function handleNavigateParent(): void {
    if (visibleSelectedPathType !== 'none' && visibleSelectedPath) {
      handleSelectFolder(parentPathOf(visibleSelectedPath))
      return
    }
    if (repoLocation?.atFilesystemRoot || !confirmDiscardChanges()) return
    void handleBrowseParentFolder()
  }
  navigateParentRef.current = handleNavigateParent

  // Path of `absolutePath` inside the open folder ('' for the folder itself), or null outside it.
  function relativeToViewerRoot(absolutePath: string): string | null {
    const root = info?.path ?? ''
    if (!root || !absolutePath) return null
    if (absolutePath === root) return ''
    const next = absolutePath.charAt(root.length)
    if (!absolutePath.startsWith(root) || (next !== '/' && next !== '\\')) return null
    return absolutePath.slice(root.length + 1).split(/[\\/]+/).filter(Boolean).join('/')
  }

  // Opens any folder by absolute path in this same view: one inside the open folder is browsed in
  // place, any other one becomes the open folder (as a repository when it is in one).
  async function openAbsoluteLocation(absolutePath: string, selection?: { path: string; type: 'file' | 'dir' }): Promise<boolean> {
    try {
      const response = await api.openRepository(absolutePath)
      const opened = response.ok && Boolean(response.rootPath)
      if (!opened) restoringHistoryRef.current = false
      const keepSelection = selection && opened && response.rootPath === absolutePath
      await applyLocalOpenResponse(keepSelection ? { ...response, selectedPath: selection.path, selectedPathType: selection.type } : response, true)
      return opened
    } catch (error) {
      restoringHistoryRef.current = false
      applyOpenFailure(getErrorMessage(error, 'GitLocal could not open that folder.'), false)
      return false
    }
  }
  openAbsoluteLocationRef.current = openAbsoluteLocation

  function handleOpenLocation(absolutePath: string): void {
    const relative = relativeToViewerRoot(absolutePath)
    if (relative !== null) {
      selectPath(relative, 'dir')
      return
    }
    if (!confirmDiscardChanges()) return
    void openAbsoluteLocation(absolutePath)
  }

  // Back/Forward landed on another history entry: show what it recorded.
  function openViewerLocation(target: ViewerState): void {
    if (`${target.repoPath}\n${target.path}` === historyKeyRef.current) return
    if (!confirmDiscardChanges()) {
      writeViewerState(viewerStateSnapshot)
      return
    }
    restoringHistoryRef.current = true
    const type = target.pathType === 'file' ? 'file' : 'dir'
    if (!target.repoPath || target.repoPath === viewerRepoPath) {
      navigateTo(target.path, type, false)
      return
    }
    void openAbsoluteLocation(target.repoPath, target.path ? { path: target.path, type } : undefined)
  }
  openViewerLocationRef.current = openViewerLocation

  function handleDismissSearch() {
    setSearchPresentation('collapsed')
    setSearchQuery('')
  }

  async function loadGitIdentitySupport(): Promise<void> {
    setGitIdentitySshKeysPending(true)
    setGitIdentitySshKeysMessage('')
    try {
      const keys = await api.getGitIdentitySshKeys()
      setGitIdentitySshKeys(keys.keys)
      setGitIdentitySshKeysMessage(keys.message)
    } catch (error) {
      setGitIdentitySshKeys([])
      setGitIdentitySshKeysMessage(getErrorMessage(error, 'Could not load SSH key options.'))
    } finally {
      setGitIdentitySshKeysPending(false)
    }
  }

  function openGitIdentityDialog(): void {
    const gitUser = info?.gitContext?.user
    setGitIdentityName(gitUser?.name ?? '')
    setGitIdentityEmail(gitUser?.email ?? '')
    setGitIdentitySshKeyPath(gitUser?.sshKeyPath ?? '')
    setGitIdentityError('')
    setGitIdentityDialogOpen(true)
    void loadGitIdentitySupport()
  }

  function closeGitIdentityDialog(): void {
    if (gitIdentityPending) return
    setGitIdentityDialogOpen(false)
    setGitIdentityError('')
  }

  async function saveGitIdentity(): Promise<void> {
    const name = gitIdentityName.trim()
    const email = gitIdentityEmail.trim()
    const sshKeyPath = gitIdentitySshKeyPath.trim()

    if ((name && !email) || (!name && email)) {
      setGitIdentityError('Git name and email must both be set or both be cleared.')
      return
    }

    setGitIdentityPending(true)
    setGitIdentityError('')

    try {
      if (sshKeyPath) {
        await api.validateGitIdentitySshKey(sshKeyPath)
      }
      const result = await api.updateGitIdentity({ name, email, sshKeyPath })
      queryClient.setQueryData<RepoInfo>(['info'], (previous) =>
        previous
          ? {
              ...previous,
              gitContext: {
                user: result.user as GitUserIdentity | null,
                remote: previous.gitContext?.remote ?? null,
              },
            }
          : previous,
      )
      queryClient.setQueryData(['git-context'], {
        user: result.user as GitUserIdentity | null,
        remote: info?.gitContext?.remote ?? null,
      })
      setGitIdentityDialogOpen(false)
      setStatusMessage(result.message)
    } catch (error) {
      setGitIdentityError(getErrorMessage(error, 'Could not update the repository-local Git identity.'))
    } finally {
      setGitIdentityPending(false)
    }
  }

  const canMutateFiles = Boolean(
    info
    && !hasRepoMismatch
    && (!info.isGitRepo || !info.currentBranch || currentBranch === info.currentBranch),
  )
  const repoSync: RepoSyncState | undefined = syncStatus?.repoSync
  const selectedPathSyncState: FileSyncState | 'none' = syncStatus?.pathSyncState ?? 'none'
  const trackedChangeCount = syncStatus?.trackedChangeCount ?? 0
  const untrackedChangeCount = syncStatus?.untrackedChangeCount ?? 0

  async function handleMutationComplete(event: {
    nextPath: string
    nextPathType: ViewerPathType
    result: { message: string }
  }) {
    if (selectedPathType === 'file' && event.nextPathType !== 'file') {
      const deletedPath = selectedPath
      setFileTabs((tabs) => closeTab(tabs, deletedPath))
    }
    setHasUnsavedChanges(false)
    setSelectedPath(event.nextPath)
    setSelectedPathType(event.nextPathType)
    setSelectedPathLocalOnly(false)
    setShowRaw(false)
    setStatusMessage(event.result.message)
    setTreeRefreshToken((value) => value + 1)
    await queryClient.invalidateQueries({ queryKey: ['tree'] })
    await queryClient.invalidateQueries({ queryKey: ['sync'] })
  }

  async function openFolderDeleteDialog(path: string): Promise<void> {
    if (!confirmDiscardChanges()) return
    setFolderDeletePending(true)
    setFolderDeleteError('')
    setFolderDeleteConfirmationName('')
    try {
      const preview = await api.getFolderDeletePreview(path)
      setFolderDeletePreview(preview)
    } catch (error) {
      setStatusMessage(getErrorMessage(error, 'Could not inspect the folder before deletion.'))
    } finally {
      setFolderDeletePending(false)
    }
  }

  function closeFolderDeleteDialog(): void {
    if (folderDeletePending) return
    setFolderDeletePreview(null)
    setFolderDeleteConfirmationName('')
    setFolderDeleteError('')
  }

  async function submitFolderDelete(): Promise<void> {
    if (!folderDeletePreview) return
    setFolderDeletePending(true)
    setFolderDeleteError('')
    try {
      const result = await api.deleteFolder({
        path: folderDeletePreview.path,
        confirmationName: folderDeleteConfirmationName,
        previewFileCount: folderDeletePreview.fileCount ?? 0,
        previewFolderCount: folderDeletePreview.folderCount ?? 0,
        previewImpactToken: folderDeletePreview.impactToken ?? '',
      })
      const deletedFolderPath = folderDeletePreview.path
      setFileTabs((tabs) => closeTabsUnder(tabs, deletedFolderPath))
      setFolderDeletePreview(null)
      setFolderDeleteConfirmationName('')
      setHasUnsavedChanges(false)
      setSelectedPath(result.parentPath)
      setSelectedPathType(result.parentPath ? 'dir' : 'none')
      setSelectedPathLocalOnly(false)
      setShowRaw(false)
      setStatusMessage(result.message)
      setTreeRefreshToken((value) => value + 1)
      await invalidateQueryKeys(queryClient, ['tree', 'file', 'readme', 'directory-readme', 'sync'])
    } catch (error) {
      setFolderDeleteError(getErrorMessage(error, 'Could not delete the folder.'))
    } finally {
      setFolderDeletePending(false)
    }
  }

  function resetBranchSwitchDialog(): void {
    setBranchSwitchState(null)
    setBranchSwitchCommitMessage('')
    setBranchSwitchPending(false)
    setBranchSwitchError('')
  }

  function cancelBranchSwitch(): void {
    if (branchSwitchPending) return
    resetBranchSwitchDialog()
    setStatusMessage('Branch switch canceled.')
  }

  async function finalizeBranchSwitch(target: string, result: BranchSwitchResponse): Promise<void> {
    const nextBranch = result.currentBranch || target
    let nextStatusMessage = result.createdTrackingBranch
      ? `${result.message} GitLocal created local tracking branch ${result.createdTrackingBranch}.`
      : result.message

    queryClient.setQueryData<RepoInfo>(['info'], (previous) =>
      previous
        ? {
            ...previous,
            currentBranch: nextBranch,
          }
        : previous,
    )
    queryClient.setQueryData<Branch[]>(['branches'], (previous) =>
      updateBranchCacheAfterSwitch(previous, target, nextBranch, result),
    )

    if (selectedPath) {
      try {
        const nextSyncStatus = await api.getSyncStatus(selectedPath, nextBranch)
        if (nextSyncStatus.currentPathType === 'missing') {
          const fallbackPath = nextSyncStatus.resolvedPath
          const fallbackPathType = nextSyncStatus.resolvedPathType === 'missing'
            ? 'none'
            : nextSyncStatus.resolvedPathType

          const missingPath = selectedPath
          setFileTabs((tabs) => closeTab(tabs, missingPath))
          setSelectedPath(fallbackPath)
          setSelectedPathType(fallbackPathType)
          setSelectedPathLocalOnly(false)
          setShowRaw(false)

          const nextLocation = fallbackPath || 'the repository root'
          nextStatusMessage = `${nextStatusMessage} ${selectedPath} is not available on ${nextBranch}, so GitLocal moved you to ${nextLocation}.`
        } else if (nextSyncStatus.currentPathType !== 'none') {
          setSelectedPathType(nextSyncStatus.currentPathType)
        }
      } catch {
        // The regular sync query will still reconcile if this one-off refresh misses.
      }
    }

    resetBranchSwitchDialog()
    setHasUnsavedChanges(false)
    setCurrentBranch(nextBranch)
    setSelectedPathLocalOnly(false)
    setStatusMessage(nextStatusMessage)
    setTreeRefreshToken((value) => value + 1)

    await invalidateQueryKeys(queryClient, ['info', 'branches', 'tree', 'file', 'readme', 'directory-readme', 'sync'])
  }

  async function submitBranchSwitch(resolution: 'commit' | 'discard'): Promise<void> {
    if (!branchSwitchState) return

    setBranchSwitchPending(true)
    setBranchSwitchError('')

    try {
      const result = await api.switchBranch({
        target: branchSwitchState.target,
        resolution,
        commitMessage: resolution === 'commit' ? branchSwitchCommitMessage : undefined,
      })

      if (result.ok && result.status === 'switched') {
        await finalizeBranchSwitch(branchSwitchState.target, result)
        return
      }

      if (result.status === 'confirmation-required') {
        setBranchSwitchState({
          ...branchSwitchState,
          response: result,
        })
        if (!branchSwitchCommitMessage.trim() && result.suggestedCommitMessage) {
          setBranchSwitchCommitMessage(result.suggestedCommitMessage)
        }
        setBranchSwitchError('')
        return
      }

      setBranchSwitchError(result.message)
    } catch (error) {
      setBranchSwitchError(getErrorMessage(error, 'Branch switch failed.'))
    } finally {
      setBranchSwitchPending(false)
    }
  }

  async function handleBranchChange(nextBranch: string): Promise<void> {
    if (!nextBranch || nextBranch === currentBranch) return
    if (!confirmDiscardChanges()) return

    setBranchSwitchPending(true)
    setBranchSwitchError('')
    setStatusMessage('')

    const targetDetails = describeBranchTarget(branches, nextBranch)

    try {
      const result = await api.switchBranch({
        target: nextBranch,
        resolution: 'preview',
      })

      if (result.ok && result.status === 'switched') {
        await finalizeBranchSwitch(nextBranch, result)
        return
      }

      if (result.status === 'confirmation-required') {
        setBranchSwitchState({
          target: nextBranch,
          targetLabel: targetDetails.label,
          targetScope: targetDetails.scope,
          response: result,
        })
        setBranchSwitchCommitMessage(result.suggestedCommitMessage ?? `WIP before switching to ${targetDetails.label}`)
        setBranchSwitchError('')
        return
      }

      setStatusMessage(result.message)
    } catch (error) {
      setStatusMessage(getErrorMessage(error, 'Branch switch failed.'))
    } finally {
      setBranchSwitchPending(false)
    }
  }

  if (isLoading) {
    return <ErrorScreen title="Loading repository..." description="GitLocal is checking the current launch context." />
  }

  if (isInfoError) {
    return (
      <ErrorScreen
        title="GitLocal couldn't load this workspace"
        description={getErrorMessage(infoError, 'Something went wrong while checking the current launch context.')}
        action={{
          label: 'Try again',
          onClick: () => {
            queryClient.invalidateQueries({ queryKey: ['info'] }).catch(() => {})
          },
        }}
      />
    )
  }

  const darkMode = theme === 'dark'

  if (info?.pickerMode) {
    return (
      <PickerPage darkMode={darkMode} onToggleTheme={(checked) => setTheme(checked ? 'dark' : 'light')} />
    )
  }

  const startupOpenTargetPending = !startupOpenTargetFetched
  const startupOpenTargetBlocksSavedSelection = Boolean(startupOpenTargetResponse?.target && startupOpenTargetResponse.target.status !== 'accepted')
  const visibleSelectedPath = hasRepoMismatch || startupOpenTargetPending || startupOpenTargetBlocksSavedSelection ? '' : selectedPath
  const visibleSelectedPathType: ViewerPathType = hasRepoMismatch || startupOpenTargetPending || startupOpenTargetBlocksSavedSelection ? 'none' : selectedPathType
  const visibleSelectedPathLocalOnly = hasRepoMismatch || startupOpenTargetPending || startupOpenTargetBlocksSavedSelection ? false : selectedPathLocalOnly
  const visibleShowRaw = hasRepoMismatch ? false : showRaw
  const isWorkingTreeBranchSelected = !info?.currentBranch || currentBranch === info.currentBranch

  const emptyState = computeEmptyState({
    visibleSelectedPath,
    hasRepoMismatch,
    isWorkingTreeBranchSelected,
    isGitRepo: info?.isGitRepo,
    rootEntryCount: info?.rootEntryCount,
    canMutateFiles,
  })
  const emptyStateTitle = emptyState?.title
  const emptyStateDetail = emptyState?.detail
  const emptyStateActions = emptyState?.actions
  // Hidden until the saved/startup selection is settled, so the strip never shows the folder tab
  // as active over content that is about to be replaced.
  const showContentTabs = fileTabs.length > 0
    && !startupOpenTargetBlocksSavedSelection
    && !startupOpenTargetPending
    && !hasRepoMismatch

  return (
    <>
      <div className="flex h-screen flex-col overflow-hidden bg-[var(--background)] text-[var(--foreground)]">
        <header className="app-header sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--header-bg)] px-3 backdrop-blur">
          <span className="brand-lockup">
            <img className="brand-mark" src="/gitlocal-logo.svg" alt="" aria-hidden="true" />
            <span className="logo text-sm font-semibold text-[var(--foreground)]">GitLocal</span>
          </span>
          <div className="ml-2 flex items-center gap-0.5" role="group" aria-label="Navigation">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              disabled={historyPosition.index <= 0}
              onClick={() => window.history.back()}
              aria-label="Back"
              title="Back (Alt+Left)"
            >
              <BackIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              disabled={historyPosition.index >= historyPosition.length - 1}
              onClick={() => window.history.forward()}
              aria-label="Forward"
              title="Forward (Alt+Right)"
            >
              <ForwardIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              disabled={Boolean(repoLocation?.atFilesystemRoot) && !visibleSelectedPath}
              onClick={handleNavigateParent}
              aria-label="Parent Folder"
              title="Enclosing folder (Ctrl+Up)"
            >
              <ParentFolderIcon />
            </Button>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setGoToPathOpen(true)}
              aria-label="Go to path"
              title="Go to a file or folder by path (Ctrl+Alt+G)"
            >
              <GoToPathIcon />
              <span className="toolbar-label">Go to</span>
            </Button>
            <Button
              type="button"
              variant="highlight"
              size="sm"
              onClick={() => terminalPanelRef.current?.toggleTerminal()}
              aria-label="Toggle terminal"
              title="Toggle terminal (Ctrl+`)"
            >
              <TerminalIcon />
              <span className="toolbar-label">Terminal</span>
            </Button>
            {!isRunningInNativeApp() ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" aria-label="View options" title="View options">
                    <ViewOptionsIcon />
                    <span className="toolbar-label">View</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    className="gap-2"
                    disabled={refreshingCurrentView}
                    onSelect={() => { void refreshCurrentView() }}
                  >
                    <RefreshIcon spinning={refreshingCurrentView} />
                    {refreshingCurrentView ? 'Refreshing...' : 'Refresh'}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="gap-2" onSelect={openReadAloudSettings}>
                    <SpeakerIcon />
                    Read aloud voices…
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuCheckboxItem
                    checked={hideDotfiles}
                    onCheckedChange={(checked) => setHideDotfiles(checked === true)}
                  >
                    Hide Dotfiles
                  </DropdownMenuCheckboxItem>
                  {info?.isGitRepo ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuRadioGroup
                        value={generatedLocalVisibility}
                        onValueChange={(value) => setGeneratedLocalVisibility(value as GeneratedLocalVisibility)}
                      >
                        <DropdownMenuRadioItem value="hide">Tracked</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="show">All</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="only">Local</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                    </>
                  ) : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="gap-2" asChild>
                    <a href="https://github.com/ehud-am/gitlocal" target="_blank" rel="noreferrer">
                      <GitHubIcon />
                      GitLocal on GitHub
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuItem className="gap-2" asChild>
                    <a href="https://gitlocal.dev" target="_blank" rel="noreferrer">
                      <GlobeIcon />
                      gitlocal.dev
                    </a>
                  </DropdownMenuItem>
                  {info?.version ? (
                    <p className="px-2 py-1 text-xs text-[var(--muted-foreground)]">{`Version ${info.version.replace(/^v/i, '')}`}</p>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => setTheme(darkMode ? 'light' : 'dark')}
              aria-label="Toggle dark theme"
              aria-pressed={darkMode}
              title={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              <ThemeIcon darkMode={darkMode} />
            </Button>
          </div>
        </header>

        <div className={`flex min-h-0 flex-1 ${effectiveDockPosition === 'bottom' ? 'flex-col' : 'flex-row'}`}>
        <div className={`app-body flex min-h-0 flex-1 ${effectiveDockPosition !== 'bottom' ? 'min-w-0' : ''}`}>
          {sidebarCollapsed ? (
            <aside className="sidebar-rail flex w-14 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--sidebar)]" aria-label="collapsed navigation">
              <div className="sidebar-rail-toolbar flex flex-col items-center gap-2 p-3">
                <button
                  type="button"
                  className="panel-icon-button inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] transition hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                  aria-label="Expand navigation"
                  title="Expand navigation"
                  onClick={() => setSidebarCollapsed(false)}
                >
                  <PanelToggleIcon collapsed />
                </button>
              </div>
            </aside>
          ) : (
            <aside className="sidebar relative flex w-[300px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--sidebar)]">
              <button
                type="button"
                className="panel-icon-button sidebar-float-toggle absolute right-2 top-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] shadow-sm backdrop-blur transition hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                aria-label="Collapse navigation"
                title="Collapse navigation"
                onClick={() => setSidebarCollapsed(true)}
              >
                <PanelToggleIcon collapsed={false} />
              </button>
              <div className="min-h-0 flex-1 overflow-hidden px-2 pb-3 pt-3">
                <FileTree
                  branch={currentBranch}
                  refreshToken={treeRefreshToken}
                  selectedPath={visibleSelectedPath}
                  selectedPathType={visibleSelectedPathType}
                  isGitRepo={info?.isGitRepo}
                  generatedLocalVisibility={generatedLocalVisibility}
                  hideDotfiles={hideDotfiles}
                  onSelect={(path, type, localOnly) => {
                    if (type === 'dir') {
                      handleSelectFolder(path, localOnly)
                      return
                    }

                    handleSelectFile(path, localOnly)
                  }}
                />
              </div>
            </aside>
          )}

          <main className="content-area flex min-h-0 min-w-0 flex-1 flex-col">
            {showDefaultReaderPrompt ? (
              <div className="border-b border-[var(--border)] bg-[var(--card)] px-4 py-3 text-sm text-[var(--foreground)]" role="region" aria-label="Default Markdown reader setup">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">Open Markdown files with GitLocal?</p>
                    <p className="text-[var(--muted-foreground)]">Double-clicked .md files can open their folder in GitLocal and show the file in preview.</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button type="button" variant="secondary" onClick={declineDefaultReaderSetup}>
                      Not now
                    </Button>
                    <Button type="button" onClick={requestDefaultReaderSetup}>
                      Set as default
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
            {statusMessage ? (
              <div className="status-banner border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--accent)_45%,var(--background))] px-4 py-2 text-sm text-[var(--foreground)]" role="status">
                {statusMessage}
              </div>
            ) : null}

            <div className="viewer-stage flex min-h-0 flex-1 flex-col gap-2 p-2">
              <RepoContextHeader
                info={info}
                branch={currentBranch}
                branches={branches}
                selectedPath={visibleSelectedPath}
                selectedPathType={visibleSelectedPathType}
                repoSync={repoSync}
                repoSummary={repoSummary}
                trackedChangeCount={trackedChangeCount}
                untrackedChangeCount={untrackedChangeCount}
                activePathNotice={syncStatus?.activePathNotice}
                changedFiles={changedFiles}
                onBranchChange={(nextBranch) => {
                  void handleBranchChange(nextBranch)
                }}
                onEditGitIdentity={info?.isGitRepo ? openGitIdentityDialog : undefined}
                onOpenSearch={openSearch}
                onOpenChangedFiles={info?.isGitRepo ? () => { void openChangedFiles() } : undefined}
                onCloseChangedFiles={() => setChangedFiles(null)}
                onOpenChangedFile={handleOpenChangedFile}
                branchDisabled={branchSwitchPending}
                onOpenLocation={handleOpenLocation}
                branchSwitchDialog={
                  <BranchSwitchDialog
                    open={Boolean(branchSwitchState)}
                    targetLabel={branchSwitchState?.targetLabel ?? ''}
                    targetScope={branchSwitchState?.targetScope}
                    response={branchSwitchState?.response ?? null}
                    commitMessage={branchSwitchCommitMessage}
                    pending={branchSwitchPending}
                    errorMessage={branchSwitchError}
                    onCommitMessageChange={setBranchSwitchCommitMessage}
                    onCancel={cancelBranchSwitch}
                    onCommit={() => { void submitBranchSwitch('commit') }}
                    onDiscard={() => { void submitBranchSwitch('discard') }}
                  />
                }
              />

              {searchPresentation === 'expanded' ? (
                <div className="search-layer" data-testid="search-layer">
                  <SearchPanel
                    branch={currentBranch}
                    query={searchQuery}
                    mode={searchMode}
                    caseSensitive={searchCaseSensitive}
                    rootPath={searchRootPath}
                    currentFolderPath={visibleSelectedPathType === 'dir' ? visibleSelectedPath : parentPathOf(visibleSelectedPath)}
                    contentKinds={searchContentKind}
                    trackedMode={searchTrackedMode}
                    limit={searchLimit}
                    autoFocus
                    isGitRepo={!!info?.isGitRepo}
                    onSearch={({ query, mode, caseSensitive, rootPath, contentKinds, trackedMode, limit }) => {
                      setSearchPresentation('expanded')
                      setSearchQuery(query)
                      setSearchMode(mode)
                      setSearchCaseSensitive(caseSensitive)
                      setSearchRootPath(rootPath)
                      setSearchContentKind(contentKinds)
                      setSearchTrackedMode(trackedMode)
                      setSearchLimit(limit)
                    }}
                    onSelectResult={handleSelectSearchResult}
                    onDismiss={handleDismissSearch}
                  />
                </div>
              ) : null}

              {/* Repository block, then tabs, then content (049): the strip sits directly on top of
                  the content card, whose top corners square off while tabs are shown. */}
              <div className={`flex min-h-0 flex-1 flex-col ${showContentTabs ? 'content-with-tabs' : ''}`}>
                {showContentTabs ? (
                  <ContentTabStrip
                    tabs={fileTabs}
                    activePath={visibleSelectedPathType === 'file' ? visibleSelectedPath : null}
                    folderLabel={folderView.path ? folderView.path.split('/').pop() || folderView.path : info?.name || 'Folder'}
                    folderTitle={folderView.path ? `Folder view: ${folderView.path}` : 'Folder view: repository root'}
                    dirty={hasUnsavedChanges}
                    onSelectFolder={handleSelectFolderTab}
                    onSelectTab={handleSelectFileTab}
                    onCloseTab={handleCloseTab}
                    onCloseAll={handleCloseAllTabs}
                  />
                ) : null}
              <div className="min-h-0 flex-1 overflow-hidden">
                {startupOpenTargetBlocksSavedSelection ? (
                  <div className="content-panel" role="alert">
                    <div className="content-empty">
                      <h2 className="content-empty-title">Could not open the requested file</h2>
                      <p className="content-empty-detail">{startupOpenTargetResponse?.target?.message ?? statusMessage}</p>
                    </div>
                  </div>
                ) : (
                  <ContentPanel
                    canMutateFiles={canMutateFiles}
                    refreshToken={treeRefreshToken}
                    selectedPath={visibleSelectedPath}
                    selectedPathType={visibleSelectedPathType}
                    selectedPathLocalOnly={visibleSelectedPathLocalOnly}
                    selectedPathSyncState={selectedPathSyncState}
                    nativeFindToken={nativeFindToken}
                    nativeSelectAllToken={nativeSelectAllToken}
                    branch={currentBranch}
                    isGitRepo={info?.isGitRepo}
                    repoSummary={repoSummary}
                    navigationHints={navigationHints}
                    recentItems={recentItems.filter((item) => item.root === viewerRepoPath)}
                    generatedLocalVisibility={generatedLocalVisibility}
                    hideDotfiles={hideDotfiles}
                    onNavigate={handleSelectFile}
                    onOpenPath={(path, type, localOnly) => {
                      if (type === 'dir') {
                        handleSelectFolder(path, localOnly)
                        return
                      }
                      handleSelectFile(path, localOnly)
                    }}
                    onDirtyChange={setHasUnsavedChanges}
                    onMutationComplete={(event) => { void handleMutationComplete(event) }}
                    onCreateFolderComplete={(event) => { void handleMutationComplete(event) }}
                    onDeleteFolder={(path) => { void openFolderDeleteDialog(path) }}
                    onInitGit={(path) => { void handleInitGitHere(path) }}
                    onCloneInto={(path) => { void handleCloneIntoHere(path) }}
                    onOpenParent={repoLocation?.atFilesystemRoot ? undefined : handleNavigateParent}
                    emptyStateTitle={emptyStateTitle}
                    emptyStateDetail={emptyStateDetail}
                    emptyStateActions={emptyStateActions}
                    raw={visibleShowRaw}
                    onRawChange={setShowRaw}
                    onStatusMessage={setStatusMessage}
                  />
                )}
              </div>
              </div>
            </div>
          </main>
        </div>

          <TerminalPanel
            ref={terminalPanelRef}
            contextPath={visibleSelectedPath}
            contextType={visibleSelectedPathType}
            dockPosition={dockPosition}
            effectiveDockPosition={effectiveDockPosition}
            onDockPositionChange={setDockPosition}
          />
        </div>

      </div>

      <ReadAloudSettingsDialog />
      <GoToPathDialog
        open={goToPathOpen}
        rootPath={info?.path ?? ''}
        onOpenChange={setGoToPathOpen}
        onGo={handleGoToPath}
        onComplete={(input) => api.completePath(input).then((response) => response.suggestions)}
      />

      <GitIdentityDialog
        open={gitIdentityDialogOpen}
        pending={gitIdentityPending}
        error={gitIdentityError}
        name={gitIdentityName}
        email={gitIdentityEmail}
        sshKeyPath={gitIdentitySshKeyPath}
        sshKeys={gitIdentitySshKeys}
        sshKeysMessage={gitIdentitySshKeysMessage}
        sshKeysPending={gitIdentitySshKeysPending}
        onOpenChange={(open) => {
          if (!gitIdentityPending) setGitIdentityDialogOpen(open)
        }}
        onNameChange={setGitIdentityName}
        onEmailChange={setGitIdentityEmail}
        onSshKeyPathChange={setGitIdentitySshKeyPath}
        onCancel={closeGitIdentityDialog}
        onSave={() => { void saveGitIdentity() }}
      />

      <FolderDeleteDialog
        open={Boolean(folderDeletePreview)}
        pending={folderDeletePending}
        error={folderDeleteError}
        path={folderDeletePreview?.path ?? ''}
        name={folderDeletePreview?.name ?? ''}
        fileCount={folderDeletePreview?.fileCount ?? 0}
        folderCount={folderDeletePreview?.folderCount ?? 0}
        message={folderDeletePreview?.message ?? ''}
        confirmationName={folderDeleteConfirmationName}
        onOpenChange={(open) => {
          if (!open) closeFolderDeleteDialog()
        }}
        onConfirmationNameChange={setFolderDeleteConfirmationName}
        onCancel={closeFolderDeleteDialog}
        onDelete={() => { void submitFolderDelete() }}
      />
    </>
  )
}
