import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi, describe, it, expect, beforeEach } from 'vitest'
import { axe } from 'jest-axe'
import * as XLSX from 'xlsx'
import ContentPanel from './ContentPanel'

vi.mock('../../services/api', () => ({
  api: {
    getFile: vi.fn(),
    getTree: vi.fn(),
    getReadme: vi.fn(),
    createFile: vi.fn(),
    createFolder: vi.fn(),
    updateFile: vi.fn(),
    deleteFile: vi.fn(),
  },
}))

vi.mock('./CodeViewer', () => ({
  default: ({ content }: { content: string; language: string }) => (
    <div data-testid="code-viewer">
      <div data-testid="line-number-gutter">1</div>
      <pre>{content}</pre>
    </div>
  ),
}))

import { api } from '../../services/api'

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
}

function renderWithClient(ui: React.ReactElement, client?: QueryClient) {
  const queryClient = client ?? makeClient()
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
}

async function openFileActionsMenu() {
  const trigger = await screen.findByRole('button', { name: /file actions/i })
  await userEvent.setup().click(trigger)
  await waitFor(() => {
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  })
}

async function openFolderActionsMenu() {
  const trigger = await screen.findByRole('button', { name: /folder actions/i })
  await userEvent.setup().click(trigger)
  await waitFor(() => {
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  })
}

function makeTextFile(overrides: Partial<Awaited<ReturnType<typeof api.getFile>>> = {}) {
  return {
    path: 'README.md',
    type: 'text' as const,
    content: 'hello',
    language: 'markdown',
    encoding: 'utf-8' as const,
    editable: true,
    revisionToken: 'rev-1',
    ...overrides,
  }
}

describe('ContentPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(api.getTree).mockResolvedValue([])
    vi.mocked(api.getReadme).mockResolvedValue({ path: '' })
  })

  it('shows the root directory table without a synthetic parent-scope row when no file is selected', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    const { container } = renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )
    expect(await screen.findByRole('table', { name: /current folder contents/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /open parent folder outside this repository/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /open parent folder \.\./i })).not.toBeInTheDocument()
    expect(screen.getByRole('row', { name: /open file readme\.md/i })).toBeInTheDocument()
    await expect(axe(container)).resolves.toMatchObject({ violations: [] })
  })

  it('renders the folder listing inside a single bordered container, not a nested card-within-a-card', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    const table = await screen.findByRole('table', { name: /current folder contents/i })
    const directoryPanel = table.closest('.content-directory-panel') as HTMLElement
    expect(directoryPanel).toBeInTheDocument()
    expect(directoryPanel.className).not.toContain('content-panel ')
    expect(directoryPanel.closest('.content-panel')).toBeInTheDocument()

    // No other element between the outer card and the listing carries its own card-like class.
    let node: HTMLElement | null = directoryPanel.parentElement
    while (node && !node.classList.contains('content-panel')) {
      expect(node.className).not.toMatch(/content-directory-panel|content-readme-panel|content-panel(?!-selection-root)/)
      node = node.parentElement
    }

    const cell = table.querySelector('.content-directory-cell') as HTMLElement
    expect(cell).toBeInTheDocument()
  })

  it('shows the ".." row even in an empty folder and opens the parent from it', async () => {
    vi.mocked(api.getTree).mockResolvedValue([])
    const onOpenParent = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onOpenParent={onOpenParent}
      />,
    )

    fireEvent.doubleClick(await screen.findByRole('row', { name: 'Open parent folder' }))
    expect(onOpenParent).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Enclosing folder')).toBeInTheDocument()
    expect(screen.getByText(/does not have any visible files or folders yet/i)).toBeInTheDocument()
  })

  it('shows a failure message instead of an empty-folder message when the root listing fails to load', async () => {
    vi.mocked(api.getTree).mockRejectedValue(new Error('boom'))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByText(/failed to load this folder's contents/i)).toBeInTheDocument()
    expect(screen.queryByText(/does not have any visible files yet/i)).not.toBeInTheDocument()
  })

  it('shows no repository dashboard for a plain folder, and offers the folder actions', async () => {
    const onInitGit = vi.fn()
    const onCloneInto = vi.fn()
    vi.mocked(api.getTree).mockResolvedValue([{ name: 'notes', path: 'notes', type: 'dir', localOnly: false }])

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch=""
        recentItems={[{ path: 'elsewhere.md', type: 'file', label: 'elsewhere.md', available: true }]}
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onInitGit={onInitGit}
        onCloneInto={onCloneInto}
      />,
    )

    expect((await screen.findAllByText('notes')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('region', { name: /repository dashboard/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/browse repository files/i)).not.toBeInTheDocument()

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Run git init' }))
    expect(onInitGit).toHaveBeenCalledWith('')
    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clone into subfolder' }))
    expect(onCloneInto).toHaveBeenCalledWith('')

    fireEvent.click(screen.getByRole('button', { name: 'New folder' }))
    expect(screen.getByLabelText('Folder name')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'top folder' })).toBeInTheDocument()
  })

  it('renders root dashboard sections with key, recent, changed, and raw browsing shortcuts', async () => {
    const onOpenPath = vi.fn()
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
      { name: 'docs', path: 'docs', type: 'dir', localOnly: false },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        isGitRepo
        repoSummary={{
          repoName: 'repo',
          branch: 'main',
          statusSummary: {
            text: 'main has no local changes.',
            tone: 'neutral',
            remoteLabel: 'origin',
            syncState: 'up-to-date',
            localChangeCount: 0,
            untrackedChangeCount: 0,
          },
          keyDocuments: [{ path: 'README.md', label: 'README', category: 'README', reason: 'Repository overview', available: true }],
          recentItems: [],
          visibility: { generatedLocalMode: 'hide', hiddenCount: 0 },
        }}
        navigationHints={{
          keyDocuments: [{ path: 'README.md', label: 'README', category: 'README', reason: 'Repository overview', available: true }],
          recentItems: [],
          changedItems: [{ path: 'docs/guide.md', name: 'guide.md', type: 'file', changeState: 'modified', generatedLocalState: 'tracked', sourcePath: '', canOpen: true, reviewHint: 'Modified locally' }],
        }}
        recentItems={[{ path: 'docs', type: 'folder', label: 'docs', available: true, lastViewedAt: '2026-06-11T12:00:00.000Z' }]}
        onNavigate={vi.fn()}
        onOpenPath={onOpenPath}
      />,
    )

    expect(await screen.findByRole('region', { name: /repository dashboard/i })).toBeInTheDocument()
    expect(screen.getByText(/main has no local changes/i)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /key documents/i })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /recent files/i })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /recently changed files/i })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /raw directory browsing/i })).toHaveTextContent('2 visible items')

    fireEvent.click(within(screen.getByRole('region', { name: /key documents/i })).getByRole('button', { name: /README/i }))
    expect(onOpenPath).toHaveBeenCalledWith('README.md', 'file', false)
  })

  it('renders a git README directly without folder tabs', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
      { name: 'docs', path: 'docs', type: 'dir', localOnly: false },
    ])
    vi.mocked(api.getReadme).mockResolvedValue({ path: 'README.md' })
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'README.md', type: 'markdown', content: '# Root readme' }))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        isGitRepo
        repoSummary={{
          repoName: 'repo',
          branch: 'main',
          statusSummary: {
            text: 'main has no local changes.',
            tone: 'neutral',
            remoteLabel: 'origin',
            syncState: 'up-to-date',
            localChangeCount: 0,
            untrackedChangeCount: 0,
          },
          keyDocuments: [{ path: 'README.md', label: 'README', category: 'README', reason: 'Repository overview', available: true }],
          recentItems: [],
          visibility: { generatedLocalMode: 'hide', hiddenCount: 0 },
        }}
        navigationHints={{ keyDocuments: [], recentItems: [], changedItems: [] }}
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(screen.queryByRole('tablist', { name: /folder views/i })).not.toBeInTheDocument()
    const directoryTable = await screen.findByRole('table', { name: /current folder contents/i })
    const readmeRegion = await screen.findByRole('region', { name: /folder readme/i })
    expect(directoryTable.compareDocumentPosition(readmeRegion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Root readme' }, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /repository dashboard/i })).not.toBeInTheDocument()
  })

  it('renders a non-git README directly without folder tabs', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
      { name: 'notes.txt', path: 'notes.txt', type: 'file', localOnly: false },
    ])
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'README.md', type: 'markdown', content: '# Plain folder readme' }))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch=""
        isGitRepo={false}
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(screen.queryByRole('tablist', { name: /folder views/i })).not.toBeInTheDocument()
    expect(await screen.findByRole('table', { name: /current folder contents/i })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Plain folder readme' })).toBeInTheDocument()
  })

  it('filters root directory rows by generated/local visibility when no README is selected', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'guide.md', path: 'guide.md', type: 'file', localOnly: false, generatedLocalState: 'tracked' },
      { name: 'dist', path: 'dist', type: 'dir', localOnly: true, generatedLocalState: 'generated' },
    ])
    vi.mocked(api.getReadme).mockResolvedValue({ path: '' })

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        isGitRepo
        generatedLocalVisibility="hide"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    const directoryTable = await screen.findByRole('table', { name: /current folder contents/i })
    expect(within(directoryTable).getAllByText('guide.md')).not.toHaveLength(0)
    expect(screen.queryByText('dist')).not.toBeInTheDocument()
  })

  it('does not hide generated/local-only entries outside a git repository, where tracked-vs-generated is meaningless', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'notes.txt', path: 'notes.txt', type: 'file', localOnly: false },
      { name: 'downloads', path: 'downloads', type: 'dir', localOnly: true },
    ])
    vi.mocked(api.getReadme).mockResolvedValue({ path: '' })

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch=""
        isGitRepo={false}
        generatedLocalVisibility="hide"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    const directoryTable = await screen.findByRole('table', { name: /current folder contents/i })
    expect(within(directoryTable).getAllByText('notes.txt')).not.toHaveLength(0)
    expect(within(directoryTable).getAllByText('downloads')).not.toHaveLength(0)
  })

  it('offers a create action from the empty state when mutation is allowed', async () => {
    vi.mocked(api.createFile).mockResolvedValue({
      ok: true,
      operation: 'create',
      path: 'README.md',
      status: 'created',
      message: 'File created successfully.',
    })

    const onMutationComplete = vi.fn()
    const onStatusMessage = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onMutationComplete={onMutationComplete}
        onStatusMessage={onStatusMessage}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new file/i }))
    expect(screen.getByLabelText(/new file path/i)).toHaveValue('README.md')
    fireEvent.change(screen.getByLabelText(/new file path/i), { target: { value: 'README.md' } })
    fireEvent.change(screen.getByLabelText(/new file content/i), { target: { value: '# Draft' } })
    fireEvent.click(screen.getByRole('button', { name: /create file/i }))

    await waitFor(() => {
      expect(api.createFile).toHaveBeenCalledWith({ path: 'README.md', content: '# Draft' })
    })
    expect(onStatusMessage).toHaveBeenCalledWith('File created successfully.')
    expect(onMutationComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        nextPath: 'README.md',
        nextPathType: 'file',
      }),
    )
  })

  it('shows create errors and supports returning from create mode', async () => {
    vi.mocked(api.createFile).mockRejectedValue({ message: 'That path already exists in the repository.' })

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new file/i }))
    expect(screen.getByLabelText(/new file path/i)).toHaveAttribute('placeholder', 'README.md')
    fireEvent.change(screen.getByLabelText(/new file path/i), { target: { value: 'README.md' } })
    fireEvent.click(screen.getByRole('button', { name: /create file/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/i)

    fireEvent.click(screen.getByRole('button', { name: /back to viewer/i }))
    expect(screen.getByText(/does not have any visible files yet/i)).toBeInTheDocument()
  })

  it('falls back to a generic create error message for non-object failures', async () => {
    vi.mocked(api.createFile).mockRejectedValue('boom')

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new file/i }))
    fireEvent.change(screen.getByLabelText(/new file path/i), { target: { value: 'README.md' } })
    fireEvent.click(screen.getByRole('button', { name: /create file/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/failed to create the file/i)
  })

  it('suggests myfile names when README.md already exists in the folder', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
      { name: 'myfile.md', path: 'myfile.md', type: 'file', localOnly: false },
      { name: 'myfile 1.md', path: 'myfile 1.md', type: 'file', localOnly: false },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new file/i }))
    expect(screen.getByLabelText(/new file path/i)).toHaveValue('myfile 2.md')
  })

  it('suggests myfile.md when README.md exists but myfile.md does not', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new file/i }))
    expect(screen.getByLabelText(/new file path/i)).toHaveValue('myfile.md')
  })

  it('shows a directory list for folders and supports creating a file in that folder', async () => {
    vi.mocked(api.createFile).mockResolvedValue({
      ok: true,
      operation: 'create',
      path: 'docs/guide.md',
      status: 'created',
      message: 'File created successfully.',
    })
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'guide.md', path: 'docs/guide.md', type: 'file', localOnly: false },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByRole('row', { name: /open file guide\.md/i })).toBeInTheDocument()
    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new file here/i }))
    expect(screen.getByLabelText(/new file path/i)).toHaveValue('docs/README.md')
  })

  it('refetches a parent folder even when a fresh empty directory result is cached', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: 30_000,
        },
      },
    })
    client.setQueryData(['tree', 'docs', 'main', 0], [])
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'guide.md', path: 'docs/guide.md', type: 'file', localOnly: false },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
      client,
    )

    expect(screen.getByLabelText(/loading content/i)).toBeInTheDocument()
    expect(await screen.findByRole('row', { name: /open file guide\.md/i })).toBeInTheDocument()
    expect(api.getTree).toHaveBeenCalledWith('docs', 'main')
  })

  it('creates folders from the current directory and reports mutation completion', async () => {
    vi.mocked(api.createFolder).mockResolvedValue({
      ok: true,
      operation: 'create-folder',
      path: 'docs/assets',
      parentPath: 'docs',
      name: 'assets',
      status: 'created',
      message: 'Folder created successfully.',
    })
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'guide.md', path: 'docs/guide.md', type: 'file', localOnly: false },
    ])

    const onCreateFolderComplete = vi.fn()
    const onStatusMessage = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onCreateFolderComplete={onCreateFolderComplete}
        onStatusMessage={onStatusMessage}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new folder here/i }))
    fireEvent.change(screen.getByLabelText(/folder name/i), { target: { value: ' assets ' } })
    fireEvent.click(screen.getByRole('button', { name: /^create folder$/i }))

    await waitFor(() => {
      expect(api.createFolder).toHaveBeenCalledWith({ parentPath: 'docs', name: 'assets' })
    })
    expect(onStatusMessage).toHaveBeenCalledWith('Folder created successfully.')
    expect(onCreateFolderComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        nextPath: 'docs/assets',
        nextPathType: 'dir',
      }),
    )
  })

  it('shows create-folder errors, tracks dirty state, and supports canceling folder creation', async () => {
    vi.mocked(api.createFolder).mockRejectedValue({ error: 'Folder already exists.' })

    const onDirtyChange = vi.fn()
    const onStatusMessage = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onDirtyChange={onDirtyChange}
        onStatusMessage={onStatusMessage}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /^new folder$/i }))
    fireEvent.change(screen.getByLabelText(/folder name/i), { target: { value: 'docs' } })
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: /^create folder$/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/folder already exists/i)
    expect(onStatusMessage).toHaveBeenCalledWith('Folder already exists.')

    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }))
    expect(screen.queryByLabelText(/folder name/i)).not.toBeInTheDocument()
  })

  it('keeps dirty folder creation open when Back to viewer is canceled', async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false).mockReturnValueOnce(true)

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /^new folder$/i }))
    fireEvent.change(screen.getByLabelText(/folder name/i), { target: { value: 'docs' } })

    fireEvent.click(screen.getByRole('button', { name: /back to viewer/i }))
    expect(screen.getByLabelText(/folder name/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /back to viewer/i }))
    expect(screen.queryByLabelText(/folder name/i)).not.toBeInTheDocument()
  })

  it('responds to native select-all token changes', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ content: 'hello\nworld' }))

    const client = makeClient()
    const { rerender } = renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        nativeSelectAllToken={0}
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
      client,
    )

    expect(await screen.findByTestId('code-viewer')).toHaveTextContent('hello')
    rerender(
      <QueryClientProvider client={client}>
        <ContentPanel
          canMutateFiles={false}
          refreshToken={0}
          selectedPath="README.md"
          selectedPathType="file"
          branch="main"
          nativeSelectAllToken={1}
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(screen.getByTestId('code-viewer')).toHaveTextContent('world')
  })

  it('requests current folder deletion from the main folder action area without row delete controls', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'assets', path: 'docs/assets', type: 'dir', localOnly: false },
    ])

    const onDeleteFolder = vi.fn()
    const onOpenPath = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={onOpenPath}
        onDeleteFolder={onDeleteFolder}
      />,
    )

    await openFolderActionsMenu()
    expect(screen.getByRole('menuitem', { name: /new file here/i }).className).not.toContain('dropdown-danger')
    expect(screen.getByRole('menuitem', { name: /new folder here/i }).className).not.toContain('dropdown-danger')
    const deleteItem = await screen.findByRole('menuitem', { name: /^delete folder$/i })
    expect(deleteItem.className).toContain('dropdown-danger')
    expect(screen.queryByRole('button', { name: /delete folder assets/i })).not.toBeInTheDocument()
    fireEvent.click(deleteItem)

    expect(onDeleteFolder).toHaveBeenCalledWith('docs')
    expect(onOpenPath).not.toHaveBeenCalled()
  })

  it('hides the folder delete action for repository root and file views', async () => {
    vi.mocked(api.getTree).mockResolvedValue([])
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'README.md' }))

    const client = makeClient()
    const { rerender } = renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onDeleteFolder={vi.fn()}
      />,
      client,
    )

    await openFolderActionsMenu()
    expect(screen.queryByRole('menuitem', { name: /^delete folder$/i })).not.toBeInTheDocument()

    rerender(
      <QueryClientProvider client={client}>
        <ContentPanel
          canMutateFiles
          refreshToken={0}
          selectedPath="README.md"
          selectedPathType="file"
          branch="main"
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
          onDeleteFolder={vi.fn()}
        />
      </QueryClientProvider>,
    )

    await screen.findByText('hello')
    expect(screen.queryByRole('menuitem', { name: /^delete folder$/i })).not.toBeInTheDocument()
  })

  it('hides the folder actions menu when mutation commands are unavailable', async () => {
    vi.mocked(api.getTree).mockResolvedValue([])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await screen.findByText(/does not have any visible files or folders yet/i)
    expect(screen.queryByRole('button', { name: /folder actions/i })).not.toBeInTheDocument()
  })

  it('shows ignored files and folders in directory listings and opens them normally', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: '.cache', path: 'docs/.cache', type: 'dir', localOnly: true },
      { name: '.env', path: 'docs/.env', type: 'file', localOnly: true },
    ])

    const onOpenPath = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={onOpenPath}
      />,
    )

    fireEvent.doubleClick(await screen.findByRole('row', { name: /open folder \.cache/i }))
    fireEvent.doubleClick(screen.getByRole('row', { name: /open file \.env/i }))

    expect(onOpenPath).toHaveBeenNthCalledWith(1, 'docs/.cache', 'dir', true)
    expect(onOpenPath).toHaveBeenNthCalledWith(2, 'docs/.env', 'file', true)
  })

  it('shows dotfiles by default and hides them from directory listings when the hideDotfiles prop is set', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: '.env', path: 'docs/.env', type: 'file', localOnly: true },
      { name: 'guide.md', path: 'docs/guide.md', type: 'file', localOnly: false },
    ])

    const queryClient = makeClient()
    const { rerender } = renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
      queryClient,
    )

    expect(await screen.findByRole('row', { name: /open file \.env/i })).toBeInTheDocument()
    rerender(
      <QueryClientProvider client={queryClient}>
        <ContentPanel
          canMutateFiles={false}
          refreshToken={0}
          selectedPath="docs"
          selectedPathType="dir"
          branch="main"
          hideDotfiles
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.queryByRole('row', { name: /open file \.env/i })).not.toBeInTheDocument()
    expect(screen.getByRole('row', { name: /open file guide\.md/i })).toBeInTheDocument()
    expect(screen.getByText(/1 hidden/i)).toBeInTheDocument()
  })

  it('no longer renders an inline dotfile-visibility checkbox (moved to the View options toolbar control)', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: '.env', path: 'docs/.env', type: 'file', localOnly: true },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await screen.findByRole('row', { name: /open file \.env/i })
    expect(screen.queryByRole('checkbox', { name: /hide \.\* files/i })).not.toBeInTheDocument()
  })

  it('shows local-only cues in ignored directory rows and active folder context', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: '.cache', path: 'docs/.cache', type: 'dir', localOnly: true },
      { name: '.env', path: 'docs/.env', type: 'file', localOnly: true },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        selectedPathLocalOnly
        branch="main"
        isGitRepo
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getAllByText(/^local$/i)).toHaveLength(3)
      expect(screen.queryByText(/local only/i)).not.toBeInTheDocument()
    })
    expect(screen.getByRole('table', { name: 'Contents of docs' })).toBeInTheDocument()
  })

  it('does not show local-only cues for plain folder directory rows', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: '.cache', path: 'docs/.cache', type: 'dir', localOnly: true },
      { name: '.env', path: 'docs/.env', type: 'file', localOnly: true },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        selectedPathLocalOnly
        branch=""
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByRole('table', { name: 'Contents of docs' })).toBeInTheDocument()
    expect(screen.queryByText(/^local$/i)).not.toBeInTheDocument()
  })

  it('shows sync badges in directory rows and the active file context', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'notes.md', path: 'docs/notes.md', type: 'file', localOnly: false, syncState: 'diverged' },
    ])
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'docs/notes.md' }))

    const client = makeClient()
    const { rerender } = renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
      client,
    )

    expect(await screen.findByText(/diverged/i)).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={client}>
        <ContentPanel
          canMutateFiles={false}
          refreshToken={0}
          selectedPath="docs/notes.md"
          selectedPathType="file"
          selectedPathSyncState="local-committed"
          branch="main"
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(await screen.findByText(/local commit/i)).toBeInTheDocument()
  })

  it('shows a local-only cue in the active file context for ignored files', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: '.env' }))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=".env"
        selectedPathType="file"
        selectedPathLocalOnly
        branch="main"
        isGitRepo
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByText(/^local$/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'root/.env' })).toBeInTheDocument()
  })

  it('cancels create mode from the draft form', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'guide.md', path: 'docs/guide.md', type: 'file', localOnly: false },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new file here/i }))
    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }))

    expect(screen.getByRole('table', { name: 'Contents of docs' })).toBeInTheDocument()
  })

  it('opens directory entries with the row button and double click', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'src', path: 'src', type: 'dir', localOnly: false },
      { name: 'main.ts', path: 'main.ts', type: 'file', localOnly: false },
    ])

    const onOpenPath = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={onOpenPath}
      />,
    )

    fireEvent.doubleClick(await screen.findByRole('row', { name: /open folder src/i }))
    fireEvent.doubleClick(screen.getByRole('row', { name: /open file main\.ts/i }).closest('.content-directory-row') as HTMLElement)

    expect(onOpenPath).toHaveBeenNthCalledWith(1, 'src', 'dir', false)
    expect(onOpenPath).toHaveBeenNthCalledWith(2, 'main.ts', 'file', false)
  })

  it('selects rows with a click and the arrow keys, and opens them with Enter or Cmd+Down, like Finder', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'src', path: 'src', type: 'dir', localOnly: false, modifiedAt: new Date().toISOString(), gitRepository: true },
      { name: 'main.ts', path: 'main.ts', type: 'file', localOnly: false, size: 2048, modifiedAt: new Date().toISOString() },
    ])
    const onOpenPath = vi.fn()
    const onOpenParent = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={onOpenPath}
        onOpenParent={onOpenParent}
      />,
    )

    const parentRow = await screen.findByRole('row', { name: 'Open parent folder' })
    const folderRow = await screen.findByRole('row', { name: /open folder src/i })
    const fileRow = screen.getByRole('row', { name: /open file main\.ts/i })
    expect(parentRow).toHaveAttribute('tabindex', '0')
    expect(within(folderRow).getByText('Git repository')).toBeInTheDocument()
    expect(within(fileRow).getByText('2.0 KB')).toBeInTheDocument()
    expect(within(fileRow).getByText('TypeScript')).toBeInTheDocument()

    fireEvent.click(folderRow)
    expect(folderRow).toHaveAttribute('aria-selected', 'true')
    expect(onOpenPath).not.toHaveBeenCalled()

    fireEvent.keyDown(folderRow, { key: 'ArrowDown' })
    expect(fileRow).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(fileRow, { key: 'ArrowDown' })
    expect(fileRow).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(fileRow, { key: 'Enter' })
    expect(onOpenPath).toHaveBeenLastCalledWith('main.ts', 'file', false)

    fireEvent.keyDown(fileRow, { key: 'ArrowUp' })
    fireEvent.keyDown(folderRow, { key: 'ArrowUp' })
    expect(parentRow).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(parentRow, { key: 'ArrowUp' })
    fireEvent.keyDown(parentRow, { key: 'ArrowDown', metaKey: true })
    expect(onOpenParent).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(parentRow, { key: 'x' })
    expect(onOpenPath).toHaveBeenCalledTimes(1)
  })

  it('selects the folder you came from after going up a level', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'guide', path: 'docs/guide', type: 'dir', localOnly: false },
    ])
    const props = {
      canMutateFiles: false,
      refreshToken: 0,
      branch: 'main',
      onNavigate: vi.fn(),
      onOpenPath: vi.fn(),
    }

    const client = makeClient()
    const { rerender } = renderWithClient(<ContentPanel {...props} selectedPath="docs/guide/deep" selectedPathType="dir" />, client)
    rerender(
      <QueryClientProvider client={client}>
        <ContentPanel {...props} selectedPath="docs" selectedPathType="dir" />
      </QueryClientProvider>,
    )

    expect(await screen.findByRole('row', { name: /open folder guide/i })).toHaveAttribute('aria-selected', 'true')
  })

  it('shows an intentional empty-folder state for selected folders with no entries', async () => {
    vi.mocked(api.getTree).mockResolvedValue([])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="empty"
        selectedPathType="dir"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByText(/does not have any visible files or folders yet/i)).toBeInTheDocument()
  })

  it('shows ignored-only folder contents instead of the empty-folder state', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: '.cache', path: 'generated/.cache', type: 'dir', localOnly: true },
      { name: '.env', path: 'generated/.env', type: 'file', localOnly: true },
    ])

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="generated"
        selectedPathType="dir"
        selectedPathLocalOnly
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByRole('row', { name: /open folder \.cache/i })).toBeInTheDocument()
    expect(screen.queryByText(/does not have any visible files or folders yet/i)).not.toBeInTheDocument()
  })

  it('renders a folder README when browsing a repository directory', async () => {
    vi.mocked(api.getTree).mockResolvedValue([
      { name: 'guide.md', path: 'docs/guide.md', type: 'file', localOnly: false },
    ])
    vi.mocked(api.getReadme).mockResolvedValue({ path: 'docs/README.md' })
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'docs/README.md', type: 'markdown', language: '', content: '# Folder readme' }),
    )

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        isGitRepo
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    const directoryTable = await screen.findByRole('table', { name: /contents of docs/i })
    const readmeRegion = await screen.findByRole('region', { name: /folder readme/i })
    expect(directoryTable.compareDocumentPosition(readmeRegion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Folder readme' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'docs/README.md' })).toBeInTheDocument()
  })

  it('shows loading skeleton while fetching', async () => {
    vi.mocked(api.getFile).mockReturnValue(new Promise(() => {}))

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('loading content')).toBeInTheDocument()
  })

  it('shows an error state when file loading fails', async () => {
    vi.mocked(api.getFile).mockRejectedValue(new Error('boom'))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByText(/failed to load file/i)).toBeInTheDocument()
  })

  it('shows an unavailable message when an ignored local file disappears', async () => {
    vi.mocked(api.getFile).mockRejectedValue(new Error('boom'))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=".env"
        selectedPathType="file"
        selectedPathLocalOnly
        branch="main"
        isGitRepo
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByText(/local-only file is no longer available/i)).toBeInTheDocument()
  })

  it('shows an unavailable message when an ignored local folder disappears', async () => {
    vi.mocked(api.getTree).mockRejectedValue(new Error('boom'))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="generated"
        selectedPathType="dir"
        selectedPathLocalOnly
        branch="main"
        isGitRepo
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByText(/local-only folder is no longer available/i)).toBeInTheDocument()
  })

  it('shows a failure message for a regular (non-local-only) folder whose listing fails to load', async () => {
    vi.mocked(api.getTree).mockRejectedValue(new Error('boom'))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs"
        selectedPathType="dir"
        branch="main"
        isGitRepo
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByText(/failed to load this folder's contents/i)).toBeInTheDocument()
  })

  it('shows markdown renderer for markdown files', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ type: 'markdown', language: '', content: '# Hello' }),
    )

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    })
  })

  it('keeps rendered Markdown copy visible while moving save and share into the file menu', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ type: 'markdown', language: '', content: '# Hello' }),
    )

    const { rerender } = renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    const findButton = await screen.findByRole('button', { name: /find in file/i })
    const toolbar = findButton.parentElement
    expect(toolbar).not.toBeNull()
    expect(await within(toolbar as HTMLElement).findByRole('group', { name: /markdown output actions/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Print' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save PDF' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument()
    expect(within(toolbar as HTMLElement).getByRole('button', { name: 'Copy' })).toBeInTheDocument()
    await openFileActionsMenu()
    expect(await screen.findByRole('menuitem', { name: 'Save PDF' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Share' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: /view raw/i }))
    expect(screen.queryByText(/saved markdown content/i)).not.toBeInTheDocument()

    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'notes.txt', type: 'text', content: 'plain' }))
    rerender(
      <QueryClientProvider client={makeClient()}>
        <ContentPanel
          canMutateFiles
          refreshToken={0}
          selectedPath="notes.txt"
          selectedPathType="file"
          branch="main"
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('code-viewer')).toBeInTheDocument()
    })
    expect(screen.queryByRole('group', { name: /markdown output actions/i })).not.toBeInTheDocument()
  })

  it('shows a visible Copy button for raw text files and copies source content', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'notes.txt', type: 'text', content: 'plain source' }))

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="notes.txt"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await screen.findByTestId('code-viewer')
    const toolbar = screen.getByRole('button', { name: /find in file/i }).parentElement
    expect(toolbar).not.toBeNull()
    fireEvent.click(within(toolbar as HTMLElement).getByRole('button', { name: 'Copy' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('plain source'))
  })

  it('shows code viewer for text files and supports raw mode', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'main.go', language: 'go', content: 'package main' }))
    const onRawChange = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="main.go"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onRawChange={onRawChange}
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('code-viewer')).toBeInTheDocument()
    })

    expect(screen.getByTestId('line-number-gutter')).toBeInTheDocument()
    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /view raw/i }))
    expect(onRawChange).toHaveBeenCalledWith(true)
  })

  it('offers an explicit find-in-file panel for searchable files', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'notes.txt', language: 'text', content: 'Alpha beta\nalpha Beta\nbeta alpha' }),
    )

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="notes.txt"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await screen.findByTestId('code-viewer')
    fireEvent.click(screen.getByRole('button', { name: /find in file/i }))

    expect(screen.getByRole('searchbox', { name: /find in file query/i })).toBeInTheDocument()
    expect(screen.getByText(/enter text to search within this file/i)).toBeInTheDocument()

    fireEvent.change(screen.getByRole('searchbox', { name: /find in file query/i }), {
      target: { value: 'alpha' },
    })

    expect(screen.getByText(/3 matches in this file/i)).toBeInTheDocument()
    expect(screen.getByText(/match 1 of 3: line 1, column 1/i)).toBeInTheDocument()

    fireEvent.keyDown(screen.getByRole('searchbox', { name: /find in file query/i }), { key: 'Enter' })
    expect(screen.getByText(/match 2 of 3: line 2, column 1/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /previous/i }))
    expect(screen.getByText(/match 1 of 3: line 1, column 1/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /next/i }))
    expect(screen.getByText(/match 2 of 3: line 2, column 1/i)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText(/case sensitive/i))
    expect(screen.getByText(/2 matches in this file/i)).toBeInTheDocument()
    expect(screen.getByText(/match 1 of 2: line 2, column 1/i)).toBeInTheDocument()

    const matches = within(screen.getByRole('list', { name: /find in file matches/i })).getAllByRole('button')
    expect(matches).toHaveLength(2)
    fireEvent.click(matches[1])
    expect(screen.getByText(/match 2 of 2: line 3, column 6/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /close find in file/i }))
    expect(screen.queryByRole('searchbox', { name: /find in file query/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /find in file/i }))
    fireEvent.change(screen.getByRole('searchbox', { name: /find in file query/i }), {
      target: { value: 'alpha' },
    })

    fireEvent.keyDown(screen.getByRole('searchbox', { name: /find in file query/i }), { key: 'Escape' })
    expect(screen.queryByRole('searchbox', { name: /find in file query/i })).not.toBeInTheDocument()
  })

  it('opens preview-scoped find from a native Find command token', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'notes.txt', language: 'text', content: 'native-command-preview-only' }),
    )

    const client = makeClient()
    const { rerender } = renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        nativeFindToken={0}
        selectedPath="notes.txt"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
      client,
    )

    await screen.findByTestId('code-viewer')
    expect(screen.queryByRole('searchbox', { name: /find in file query/i })).not.toBeInTheDocument()

    rerender(
      <QueryClientProvider client={client}>
        <ContentPanel
          canMutateFiles={false}
          refreshToken={0}
          nativeFindToken={1}
          selectedPath="notes.txt"
          selectedPathType="file"
          branch="main"
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
        />
      </QueryClientProvider>,
    )

    const input = await screen.findByRole('searchbox', { name: /find in file query/i })
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: 'native-command-preview-only' } })
    expect(screen.getByText(/1 match in this file/i)).toBeInTheDocument()

    fireEvent.change(input, { target: { value: 'toolbar-only-text' } })
    expect(screen.getByText(/no matches for "toolbar-only-text" in this file/i)).toBeInTheDocument()
  })

  it('selects only current content panel text with platform select-all', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'notes.txt', language: 'text', content: 'panel-only-content' }),
    )

    renderWithClient(
      <>
        <header>Global app header</header>
        <ContentPanel
          canMutateFiles={false}
          refreshToken={0}
          selectedPath="notes.txt"
          selectedPathType="file"
          branch="main"
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
        />
        <aside>Repository sidebar</aside>
      </>,
    )

    expect(await screen.findByText('panel-only-content')).toBeInTheDocument()
    const panel = document.querySelector('.content-panel') as HTMLElement
    panel.focus()

    fireEvent.keyDown(panel, { key: 'a', metaKey: true })

    const selection = document.getSelection()?.toString() ?? ''
    expect(selection).toContain('panel-only-content')
    expect(selection).not.toContain('Global app header')
    expect(selection).not.toContain('Repository sidebar')
    expect(selection).not.toContain('notes.txt')
  })

  it('preserves focused file-search field select-all behavior', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'notes.txt', language: 'text', content: 'panel-only-content' }),
    )

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="notes.txt"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByText('panel-only-content')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /find in file/i }))
    const input = await screen.findByRole('searchbox', { name: /find in file query/i })
    fireEvent.change(input, { target: { value: 'panel' } })

    fireEvent.keyDown(input, { key: 'a', metaKey: true })

    expect(input).toHaveFocus()
    expect((input as HTMLInputElement).selectionStart).toBe(0)
    expect((input as HTMLInputElement).selectionEnd).toBe('panel'.length)
    expect(document.getSelection()?.toString()).not.toContain('panel-only-content')
  })

  it('refetches visible file content when the refresh token changes', async () => {
    vi.mocked(api.getFile)
      .mockResolvedValueOnce(makeTextFile({ content: 'old content' }))
      .mockResolvedValueOnce(makeTextFile({ content: 'changed content' }))

    const client = makeClient()
    const { rerender } = renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
      client,
    )

    expect(await screen.findByText('old content')).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={client}>
        <ContentPanel
          canMutateFiles={false}
          refreshToken={1}
          selectedPath="README.md"
          selectedPathType="file"
          branch="main"
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(await screen.findByText('changed content')).toBeInTheDocument()
  })

  it('keeps file actions scoped to the current file', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile())

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFileActionsMenu()

    expect(screen.getByRole('menuitem', { name: /edit file/i })).toBeInTheDocument()
    const deleteItem = screen.getByRole('menuitem', { name: /^delete file$/i })
    expect(deleteItem).toBeInTheDocument()
    expect(deleteItem.className).toContain('dropdown-danger')
    expect(screen.queryByRole('menuitem', { name: /^new file$/i })).not.toBeInTheDocument()
  })

  it('disables Edit file for a type the registry never allows editing, even if the server reports editable', async () => {
    // pdf/svg are always non-editable per the preview registry (data-model.md), regardless of
    // what an individual file's server response says — the registry entry is the source of truth
    // for whether a *type* can ever be edited, combined with (not replaced by) the server's flag.
    vi.mocked(api.getFile).mockResolvedValue({
      path: 'diagram.svg',
      type: 'svg',
      content: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      language: 'xml',
      encoding: 'utf-8',
      editable: true,
      revisionToken: 'rev-svg',
    })

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="diagram.svg"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFileActionsMenu()

    const editItem = screen.getByRole('menuitem', { name: /edit file/i })
    expect(editItem).toHaveAttribute('aria-disabled', 'true')
  })

  it('shows binary and image presentations without inline editing', async () => {
    vi.mocked(api.getFile)
      .mockResolvedValueOnce({
        path: 'image.bin',
        type: 'binary',
        content: '',
        language: '',
        encoding: 'none',
        editable: false,
        revisionToken: 'rev-bin',
      })
      .mockResolvedValueOnce({
        path: 'photo.png',
        type: 'image',
        encoding: 'base64',
        content: 'abc123',
        language: '',
        editable: false,
        revisionToken: 'rev-image',
      })

    const { rerender } = renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="image.bin"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText(/Binary file/i)).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: /find in file/i })).not.toBeInTheDocument()

    rerender(
      <QueryClientProvider client={makeClient()}>
        <ContentPanel
          canMutateFiles
          refreshToken={0}
          selectedPath="photo.png"
          selectedPathType="file"
          branch="main"
          onNavigate={vi.fn()}
          onOpenPath={vi.fn()}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      const img = screen.getByRole('img')
      expect(img).toBeInTheDocument()
      expect(img.getAttribute('src')).toContain('abc123')
    })
    expect(screen.queryByRole('button', { name: /find in file/i })).not.toBeInTheDocument()
  })

  it('renders CsvViewer as a table for csv files and disables Edit file', async () => {
    vi.mocked(api.getFile).mockResolvedValue({
      path: 'data.csv',
      type: 'csv',
      content: 'Name,Role\nAda,Engineer\n',
      language: '',
      encoding: 'utf-8',
      editable: false,
      revisionToken: 'rev-csv',
    })

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="data.csv"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument()
      expect(screen.getByRole('cell', { name: 'Ada' })).toBeInTheDocument()
    })

    await openFileActionsMenu()
    const editItem = screen.getByRole('menuitem', { name: /edit file/i })
    expect(editItem).toHaveAttribute('aria-disabled', 'true')
  })

  it('renders ExcelViewer as a table for excel files and disables Edit file', async () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Name', 'Role'], ['Ada', 'Engineer']]), 'Sheet1')
    const content = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' })

    vi.mocked(api.getFile).mockResolvedValue({
      path: 'data.xlsx',
      type: 'excel',
      content,
      language: '',
      encoding: 'base64',
      editable: false,
      revisionToken: 'rev-excel',
    })

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="data.xlsx"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument()
      expect(screen.getByRole('cell', { name: 'Ada' })).toBeInTheDocument()
    })

    await openFileActionsMenu()
    const editItem = screen.getByRole('menuitem', { name: /edit file/i })
    expect(editItem).toHaveAttribute('aria-disabled', 'true')
  })

  it('hides the file actions menu when no file commands are available', async () => {
    vi.mocked(api.getFile).mockResolvedValue({
      path: 'image.bin',
      type: 'binary',
      content: '',
      language: '',
      encoding: 'none',
      editable: false,
      revisionToken: '',
    })

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="image.bin"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText(/Binary file/i)).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: /file actions/i })).not.toBeInTheDocument()
  })

  it('enters edit mode, tracks dirty state, and saves updates', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ content: 'original text' }))
    vi.mocked(api.updateFile).mockResolvedValue({
      ok: true,
      operation: 'update',
      path: 'README.md',
      status: 'updated',
      message: 'File updated successfully.',
    })

    const onDirtyChange = vi.fn()
    const onMutationComplete = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onDirtyChange={onDirtyChange}
        onMutationComplete={onMutationComplete}
      />,
    )

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit file/i }))
    expect(document.querySelector('.content-panel.content-panel-editing')).toBeTruthy()
    expect(document.querySelector('.manual-editor-card.manual-editor-expanded')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/edit file content/i), { target: { value: 'updated text' } })

    await waitFor(() => {
      expect(onDirtyChange).toHaveBeenCalledWith(true)
    })

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(api.updateFile).toHaveBeenCalledWith({
        path: 'README.md',
        content: 'updated text',
        revisionToken: 'rev-1',
      })
    })
    expect(onMutationComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        nextPath: 'README.md',
        nextPathType: 'file',
      }),
    )
  })

  it('shows update conflicts inline and offers reload recovery when save fails', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile())
    vi.mocked(api.updateFile).mockRejectedValue({ error: 'The file changed on disk before your save completed. Your edit was not saved. Reload the file to review the latest version, then apply your changes again.' })
    const onStatusMessage = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onStatusMessage={onStatusMessage}
      />,
    )

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit file/i }))
    fireEvent.change(screen.getByLabelText(/edit file content/i), { target: { value: 'updated' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/changed on disk/i)
    expect(screen.getByRole('alert')).toHaveTextContent(/edit was not saved/i)
    fireEvent.click(screen.getByRole('button', { name: /reload from disk/i }))
    await waitFor(() => {
      expect(onStatusMessage).toHaveBeenCalledWith('Reloaded the file from disk.')
    })
    expect(screen.queryByLabelText(/edit file content/i)).not.toBeInTheDocument()
  })

  it('warns before discarding dirty edits', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile())
    vi.mocked(window.confirm).mockReturnValue(false)

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit file/i }))
    fireEvent.change(screen.getByLabelText(/edit file content/i), { target: { value: 'dirty' } })
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))

    expect(screen.getByLabelText(/edit file content/i)).toBeInTheDocument()
  })

  it('cancels edit mode after confirmation', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile())

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit file/i }))
    fireEvent.change(screen.getByLabelText(/edit file content/i), { target: { value: 'dirty' } })
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))

    expect(screen.queryByLabelText(/edit file content/i)).not.toBeInTheDocument()
  })

  it('confirms and deletes a file', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile())
    vi.mocked(api.deleteFile).mockResolvedValue({
      ok: true,
      operation: 'delete',
      path: 'README.md',
      status: 'deleted',
      message: 'File deleted successfully.',
    })

    const onMutationComplete = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onMutationComplete={onMutationComplete}
      />,
    )

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /^delete file$/i }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getAllByText('README.md').length).toBeGreaterThan(0)
    expect(within(dialog).getByText(/repository root/i)).toBeInTheDocument()
    const deleteButton = within(dialog).getByRole('button', { name: /^delete file$/i })
    expect(deleteButton).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/file deletion confirmation name/i), {
      target: { value: 'readme.md' },
    })
    expect(deleteButton).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/file deletion confirmation name/i), {
      target: { value: 'README.md' },
    })
    expect(deleteButton).not.toBeDisabled()
    fireEvent.click(deleteButton)

    await waitFor(() => {
      expect(api.deleteFile).toHaveBeenCalledWith({
        path: 'README.md',
        revisionToken: 'rev-1',
      })
    })
    expect(onMutationComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        nextPath: '',
        nextPathType: 'none',
      }),
    )
  })

  it('returns to the parent directory after deleting a nested file', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'docs/README.md' }))
    vi.mocked(api.deleteFile).mockResolvedValue({
      ok: true,
      operation: 'delete',
      path: 'docs/README.md',
      status: 'deleted',
      message: 'File deleted successfully.',
    })

    const onMutationComplete = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="docs/README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        onMutationComplete={onMutationComplete}
      />,
    )

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /^delete file$/i }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getAllByText('README.md').length).toBeGreaterThan(0)
    expect(within(dialog).getAllByText('docs').length).toBeGreaterThan(0)
    fireEvent.change(within(dialog).getByLabelText(/file deletion confirmation name/i), {
      target: { value: 'README.md' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: /^delete file$/i }))

    await waitFor(() => {
      expect(api.deleteFile).toHaveBeenCalledWith({
        path: 'docs/README.md',
        revisionToken: 'rev-1',
      })
    })

    expect(onMutationComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        nextPath: 'docs',
        nextPathType: 'dir',
      }),
    )
  })

  it('requires exact punctuation and case before confirming file deletion', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'docs/Release Notes (Final).md' }))

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="docs/Release Notes (Final).md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /^delete file$/i }))
    const dialog = screen.getByRole('alertdialog')
    const deleteButton = within(dialog).getByRole('button', { name: /^delete file$/i })

    fireEvent.change(within(dialog).getByLabelText(/file deletion confirmation name/i), {
      target: { value: 'release notes (final).md' },
    })
    expect(deleteButton).toBeDisabled()

    fireEvent.change(within(dialog).getByLabelText(/file deletion confirmation name/i), {
      target: { value: 'Release Notes Final.md' },
    })
    expect(deleteButton).toBeDisabled()

    fireEvent.change(within(dialog).getByLabelText(/file deletion confirmation name/i), {
      target: { value: 'Release Notes (Final).md' },
    })
    expect(deleteButton).not.toBeDisabled()
  })

  it('shows delete errors and allows canceling the confirmation state', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile())
    vi.mocked(api.deleteFile).mockRejectedValue({ error: 'The file changed on disk before your delete completed.' })

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /^delete file$/i }))
    const dialog = screen.getByRole('alertdialog')
    fireEvent.change(within(dialog).getByLabelText(/file deletion confirmation name/i), {
      target: { value: 'README.md' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: /^delete file$/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/delete completed/i)
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /^cancel$/i }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('honors discard confirmation when leaving create mode with a dirty draft', async () => {
    vi.mocked(window.confirm).mockReturnValue(false)

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await openFolderActionsMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: /new file/i }))
    fireEvent.change(screen.getByLabelText(/new file path/i), { target: { value: 'docs/draft.md' } })
    fireEvent.click(screen.getByRole('button', { name: /back to viewer/i }))

    expect(screen.getByLabelText(/new file path/i)).toBeInTheDocument()
  })

  it('shows custom placeholder when filePath empty and placeholder prop provided', async () => {
    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        placeholder="No README found in this repository."
      />,
    )
    expect(await screen.findByText('No README found in this repository.')).toBeInTheDocument()
  })

  it('renders a structured landing state with title and detail, and no synthetic parent row', async () => {
    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath=""
        selectedPathType="none"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
        placeholder="No README found in this repository."
        emptyStateTitle="This repository is ready for a first file"
        emptyStateDetail="There is no README yet, so GitLocal is showing a guided landing state instead."
        emptyStateActions={[
          { label: 'Create first file', action: 'create-file' },
        ]}
      />,
    )

    expect(await screen.findByRole('heading', { name: /ready for a first file/i })).toBeInTheDocument()
    expect(screen.getAllByText(/guided landing state/i)).not.toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: /create first file/i }))
    expect(screen.getByLabelText(/new file path/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /back to viewer/i }))
    expect(screen.queryByRole('button', { name: /open parent folder outside this repository/i })).not.toBeInTheDocument()
  })

  it('relative link in MarkdownRenderer calls onNavigate', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ type: 'markdown', language: '', content: '[Guide](docs/guide.md)' }),
    )

    const onNavigate = vi.fn()

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={onNavigate}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Guide' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('link', { name: 'Guide' }))

    expect(onNavigate).toHaveBeenCalledWith('docs/guide.md')
  })

  it('hides markdown comments in rendered mode while raw mode still shows them', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({
        type: 'markdown',
        language: '',
        content: '# Hello\n\n<!-- hidden comment -->\n\n[//]: # (hidden reference)\n\nVisible text',
      }),
    )

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="README.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    })
    expect(screen.queryByText(/hidden comment/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/hidden reference/i)).not.toBeInTheDocument()

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /view raw/i }))

    await waitFor(() => {
      expect(screen.getByText(/hidden comment/i)).toBeInTheDocument()
      expect(screen.getByText(/hidden reference/i)).toBeInTheDocument()
    })
  })

  it('shows the JSON tree view by default for valid JSON files', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'package.json', type: 'json', language: 'json', content: JSON.stringify({ name: 'gitlocal' }) }),
    )

    const { container } = renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="package.json"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('JSON document structure')).toBeInTheDocument()
    })
    expect(screen.getByText('"name"')).toBeInTheDocument()
    expect(screen.getByText('"gitlocal"')).toBeInTheDocument()
    expect(screen.queryByTestId('code-viewer')).not.toBeInTheDocument()
    await expect(axe(container)).resolves.toMatchObject({ violations: [] })
  })

  it('toggles a valid JSON file between the tree view and raw source', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'package.json', type: 'json', language: 'json', content: JSON.stringify({ name: 'gitlocal' }) }),
    )

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="package.json"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('JSON document structure')).toBeInTheDocument()
    })

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /view raw/i }))

    await waitFor(() => {
      expect(screen.getByTestId('code-viewer')).toBeInTheDocument()
    })
    expect(screen.queryByLabelText('JSON document structure')).not.toBeInTheDocument()

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /view rendered/i }))

    await waitFor(() => {
      expect(screen.getByLabelText('JSON document structure')).toBeInTheDocument()
    })
  })

  it('falls back to raw view with an inline notice for malformed JSON, without offering a toggle', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'broken.json', type: 'json', language: 'json', content: '{"a": 1,}' }),
    )

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="broken.json"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('code-viewer')).toBeInTheDocument()
    })
    expect(screen.getByText(/could not be parsed as valid json/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /file actions/i })).not.toBeInTheDocument()
  })

  it('falls back to raw view with an inline notice for an empty JSON file', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'empty.json', type: 'json', language: 'json', content: '' }),
    )

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="empty.json"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('code-viewer')).toBeInTheDocument()
    })
    expect(screen.getByText(/this file is empty/i)).toBeInTheDocument()
  })

  it('saves a valid JSON edit without a warning and returns to the tree view', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'package.json', type: 'json', language: 'json', content: JSON.stringify({ name: 'gitlocal' }) }),
    )
    vi.mocked(api.updateFile).mockResolvedValue({
      ok: true,
      operation: 'update',
      path: 'package.json',
      status: 'updated',
      message: 'File updated successfully.',
    })

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="package.json"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('JSON document structure')).toBeInTheDocument()
    })

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit file/i }))
    fireEvent.change(screen.getByLabelText(/edit file content/i), {
      target: { value: JSON.stringify({ name: 'gitlocal', version: '1.0.0' }) },
    })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(api.updateFile).toHaveBeenCalled()
    })
    expect(window.confirm).not.toHaveBeenCalled()
  })

  it('warns before saving an edit that is not valid JSON, without blocking the save', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'package.json', type: 'json', language: 'json', content: JSON.stringify({ name: 'gitlocal' }) }),
    )
    vi.mocked(api.updateFile).mockResolvedValue({
      ok: true,
      operation: 'update',
      path: 'package.json',
      status: 'updated',
      message: 'File updated successfully.',
    })

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="package.json"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('JSON document structure')).toBeInTheDocument()
    })

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit file/i }))
    fireEvent.change(screen.getByLabelText(/edit file content/i), { target: { value: '{"name": "gitlocal"' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalledWith('This content is not valid JSON. Save anyway?')
    })
    expect(api.updateFile).toHaveBeenCalled()
  })

  it('does not save an invalid JSON edit when the user declines the warning', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'package.json', type: 'json', language: 'json', content: JSON.stringify({ name: 'gitlocal' }) }),
    )
    vi.mocked(window.confirm).mockReturnValue(false)

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="package.json"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('JSON document structure')).toBeInTheDocument()
    })

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit file/i }))
    fireEvent.change(screen.getByLabelText(/edit file content/i), { target: { value: '{"name": "gitlocal"' } })
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalledWith('This content is not valid JSON. Save anyway?')
    })
    expect(api.updateFile).not.toHaveBeenCalled()
  })

  it('still warns before discarding dirty edits to a JSON file', async () => {
    vi.mocked(api.getFile).mockResolvedValue(
      makeTextFile({ path: 'package.json', type: 'json', language: 'json', content: JSON.stringify({ name: 'gitlocal' }) }),
    )
    vi.mocked(window.confirm).mockReturnValue(false)

    renderWithClient(
      <ContentPanel
        canMutateFiles
        refreshToken={0}
        selectedPath="package.json"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('JSON document structure')).toBeInTheDocument()
    })

    await openFileActionsMenu()
    fireEvent.click(await screen.findByRole('menuitem', { name: /edit file/i }))
    fireEvent.change(screen.getByLabelText(/edit file content/i), { target: { value: 'dirty' } })
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))

    expect(window.confirm).toHaveBeenCalledWith('Discard your unsaved file changes?')
    expect(screen.getByLabelText(/edit file content/i)).toBeInTheDocument()
  })

  it('does not render a Back to folder button in the file view (049: tabs and the tree cover it)', async () => {
    vi.mocked(api.getFile).mockResolvedValue(makeTextFile({ path: 'docs/notes.md' }))

    renderWithClient(
      <ContentPanel
        canMutateFiles={false}
        refreshToken={0}
        selectedPath="docs/notes.md"
        selectedPathType="file"
        branch="main"
        onNavigate={vi.fn()}
        onOpenPath={vi.fn()}
      />,
    )

    expect(await screen.findByRole('heading', { name: 'docs/notes.md' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /back to folder/i })).not.toBeInTheDocument()
  })
})
