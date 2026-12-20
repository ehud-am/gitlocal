import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { axe } from 'jest-axe'
import FileTree from './FileTree'

vi.mock('../../services/api', () => ({
  api: {
    getTree: vi.fn(),
    listFolder: vi.fn(),
  },
}))

import { api } from '../../services/api'

const mockedApi = vi.mocked(api)

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
}

function renderWithClient(ui: React.ReactElement, client?: QueryClient) {
  const queryClient = client ?? makeQueryClient()
  return render(
    <QueryClientProvider client={queryClient}>
      {ui}
    </QueryClientProvider>
  )
}

const defaultProps = {
  branch: 'main',
  refreshToken: 0,
  selectedPath: '',
  selectedPathType: 'none' as const,
  onSelect: vi.fn(),
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('FileTree', () => {
  it('keeps an outer sidebar root: lists outside folders by path and the open repository through the tree API', async () => {
    mockedApi.listFolder.mockImplementation(async (path: string) =>
      path === '/demo'
        ? [{ name: 'repoA', path: '/demo/repoA', type: 'dir', localOnly: false }, { name: 'plain', path: '/demo/plain', type: 'dir', localOnly: false }]
        : [{ name: 'note.md', path: '/demo/plain/note.md', type: 'file', localOnly: false }])
    mockedApi.getTree.mockResolvedValue([{ name: 'README.md', path: 'README.md', type: 'file', localOnly: false }])
    const onSelect = vi.fn()

    renderWithClient(<FileTree {...defaultProps} sidebarRoot="/demo" rootPrefix="repoA" onSelect={onSelect} />)

    fireEvent.click(await screen.findByText('repoA'))
    fireEvent.click(await screen.findByText('README.md'))
    expect(mockedApi.getTree).toHaveBeenCalledWith('', 'main')
    expect(onSelect).toHaveBeenLastCalledWith('repoA/README.md', 'file', false)

    fireEvent.click(screen.getByText('plain'))
    fireEvent.click(await screen.findByText('note.md'))
    expect(mockedApi.listFolder).toHaveBeenCalledWith('/demo/plain')
    expect(onSelect).toHaveBeenLastCalledWith('plain/note.md', 'file', false)
  })

  it('roots the tree at a subfolder of the open repository and offers the enclosing folder', async () => {
    mockedApi.getTree.mockImplementation(async (path: string) =>
      path === 'docs'
        ? [{ name: 'api', path: 'docs/api', type: 'dir', localOnly: false }, { name: 'guide.md', path: 'docs/guide.md', type: 'file', localOnly: false }]
        : [{ name: 'ref.md', path: 'docs/api/ref.md', type: 'file', localOnly: false }])
    const onSelect = vi.fn()
    const onOpenParent = vi.fn()

    renderWithClient(<FileTree {...defaultProps} subRoot="docs" onSelect={onSelect} onOpenParent={onOpenParent} />)

    fireEvent.click(await screen.findByText('guide.md'))
    expect(onSelect).toHaveBeenLastCalledWith('guide.md', 'file', false)
    fireEvent.click(screen.getByText('api'))
    fireEvent.click(await screen.findByText('ref.md'))
    expect(mockedApi.getTree).toHaveBeenCalledWith('docs/api', 'main')
    expect(onSelect).toHaveBeenLastCalledWith('api/ref.md', 'file', false)

    fireEvent.click(screen.getByRole('button', { name: 'Enclosing folder' }))
    expect(onOpenParent).toHaveBeenCalledTimes(1)
  })

  it('shows no enclosing folder row without a handler', async () => {
    mockedApi.getTree.mockResolvedValue([{ name: 'README.md', path: 'README.md', type: 'file', localOnly: false }])
    renderWithClient(<FileTree {...defaultProps} />)
    expect(await screen.findByText('README.md')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enclosing folder' })).not.toBeInTheDocument()
  })

  it('renders loading skeleton while fetching', () => {
    mockedApi.getTree.mockReturnValue(new Promise(() => {}))

    renderWithClient(<FileTree {...defaultProps} />)

    expect(screen.getByLabelText('loading')).toBeInTheDocument()
  })

  it('renders top-level nodes', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: 'src', path: 'src', type: 'dir', localOnly: false },
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText('src')).toBeInTheDocument()
      expect(screen.getByText('README.md')).toBeInTheDocument()
    })

    expect(screen.getByRole('tree', { name: /repository files/i })).toBeInTheDocument()
  })

  it('renders ignored files and folders returned by the tree API', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: '.env', path: '.env', type: 'file', localOnly: true },
      { name: '.cache', path: '.cache', type: 'dir', localOnly: true },
    ])

    renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText('.env')).toBeInTheDocument()
      expect(screen.getByText('.cache')).toBeInTheDocument()
    })
  })

  it('shows dotfiles by default and hides them when the hideDotfiles prop is set', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: '.env', path: '.env', type: 'file', localOnly: true },
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    const queryClient = makeQueryClient()
    const { rerender } = renderWithClient(<FileTree {...defaultProps} />, queryClient)

    expect(await screen.findByText('.env')).toBeInTheDocument()
    rerender(
      <QueryClientProvider client={queryClient}>
        <FileTree {...defaultProps} hideDotfiles />
      </QueryClientProvider>
    )
    expect(screen.queryByText('.env')).not.toBeInTheDocument()
    expect(screen.getByText('README.md')).toBeInTheDocument()
  })

  it('keeps the active dotfile visible when dotfiles are hidden', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: '.env', path: '.env', type: 'file', localOnly: true },
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    renderWithClient(<FileTree {...defaultProps} selectedPath=".env" selectedPathType="file" hideDotfiles />)

    expect(await screen.findByText('.env')).toBeInTheDocument()
  })

  it('no longer renders an inline dotfile-visibility checkbox (moved to the View options toolbar control)', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: '.env', path: '.env', type: 'file', localOnly: true },
    ])

    renderWithClient(<FileTree {...defaultProps} />)

    await screen.findByText('.env')
    expect(screen.queryByRole('checkbox', { name: /hide \.\* files/i })).not.toBeInTheDocument()
  })

  it('shows a local-only cue for ignored tree entries in git repos', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: '.env', path: '.env', type: 'file', localOnly: true },
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    renderWithClient(<FileTree {...defaultProps} isGitRepo />)

    const ignoredEntry = await screen.findByRole('treeitem', { name: /\.env/i })
    expect(within(ignoredEntry).getByText(/^local$/i)).toBeInTheDocument()
    expect(screen.queryByText(/local only/i)).not.toBeInTheDocument()
    expect(screen.queryAllByText(/^local$/i)).toHaveLength(1)
  })

  it('filters generated and local-only entries while preserving the active path exception', async () => {
    mockedApi.getTree.mockImplementation(async (path?: string) => {
      if (path === 'dist') {
        return [{ name: 'bundle.js', path: 'dist/bundle.js', type: 'file', localOnly: true, generatedLocalState: 'generated' }]
      }
      return [
        { name: 'src', path: 'src', type: 'dir', localOnly: false, generatedLocalState: 'tracked' },
        { name: 'dist', path: 'dist', type: 'dir', localOnly: true, generatedLocalState: 'generated' },
        { name: 'scratch.md', path: 'scratch.md', type: 'file', localOnly: true, generatedLocalState: 'local-only' },
      ]
    })

    renderWithClient(
      <FileTree
        {...defaultProps}
        isGitRepo
        selectedPath="dist/bundle.js"
        selectedPathType="file"
        generatedLocalVisibility="hide"
      />,
    )

    expect(await screen.findByText('src')).toBeInTheDocument()
    expect(screen.getByText('dist')).toBeInTheDocument()
    expect(screen.queryByText('scratch.md')).not.toBeInTheDocument()
  })

  it('does not hide local-only entries outside a git repository, where tracked-vs-generated is meaningless', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: 'notes.txt', path: 'notes.txt', type: 'file', localOnly: false },
      { name: 'downloads', path: 'downloads', type: 'dir', localOnly: true },
    ])

    renderWithClient(
      <FileTree
        {...defaultProps}
        isGitRepo={false}
        generatedLocalVisibility="hide"
      />,
    )

    expect(await screen.findByText('notes.txt')).toBeInTheDocument()
    expect(screen.getByText('downloads')).toBeInTheDocument()
  })

  it('can show only generated and local-only entries with clear labels', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false, generatedLocalState: 'tracked' },
      { name: 'dist', path: 'dist', type: 'dir', localOnly: true, generatedLocalState: 'generated' },
      { name: '.env', path: '.env', type: 'file', localOnly: true, generatedLocalState: 'ignored' },
    ])

    renderWithClient(<FileTree {...defaultProps} isGitRepo generatedLocalVisibility="only" />)

    expect(await screen.findByText('dist')).toBeInTheDocument()
    expect(screen.getByText('.env')).toBeInTheDocument()
    expect(screen.getByText(/generated/i)).toBeInTheDocument()
    expect(screen.getByText(/ignored/i)).toBeInTheDocument()
    expect(screen.queryByText('README.md')).not.toBeInTheDocument()
  })

  it('does not show local-only cues for plain folders', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: '.env', path: '.env', type: 'file', localOnly: true },
    ])

    renderWithClient(<FileTree {...defaultProps} />)

    expect(await screen.findByRole('treeitem', { name: /\.env/i })).toBeInTheDocument()
    expect(screen.queryByText(/^local$/i)).not.toBeInTheDocument()
  })

  it('does not render folder delete controls in the left tree', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: 'src', path: 'src', type: 'dir', localOnly: false },
    ])

    renderWithClient(<FileTree {...defaultProps} />)

    expect(await screen.findByRole('treeitem', { name: /src/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /delete folder src/i })).not.toBeInTheDocument()
  })

  it('shows sync badges for changed files', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false, syncState: 'local-uncommitted' },
      { name: 'guide.md', path: 'guide.md', type: 'file', localOnly: false, syncState: 'remote-committed' },
    ])

    renderWithClient(<FileTree {...defaultProps} />)

    expect(await screen.findByText(/changed locally/i)).toBeInTheDocument()
    expect(screen.getByText(/remote update/i)).toBeInTheDocument()
  })

  it('has no obvious accessibility violations for the loaded tree', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: 'src', path: 'src', type: 'dir', localOnly: false },
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    const { container } = renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByRole('tree', { name: /repository files/i })).toBeInTheDocument()
    })

    expect((await axe(container)).violations).toHaveLength(0)
  })

  it('clicking a file calls onSelect with the file type', async () => {
    const onSelect = vi.fn()
    mockedApi.getTree.mockResolvedValue([
      { name: 'src', path: 'src', type: 'dir', localOnly: false },
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    renderWithClient(<FileTree {...defaultProps} onSelect={onSelect} />)

    await waitFor(() => {
      expect(screen.getByText('README.md')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('README.md'))
    expect(onSelect).toHaveBeenCalledWith('README.md', 'file', false)
  })

  it('clicking a folder fetches children', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([
        { name: 'src', path: 'src', type: 'dir', localOnly: false },
        { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
      ])
      .mockResolvedValueOnce([
        { name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false },
      ])

    renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText('src')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('src'))

    await waitFor(() => {
      expect(screen.getByText('main.go')).toBeInTheDocument()
    })

    expect(defaultProps.onSelect).toHaveBeenCalledWith('src', 'dir', false)
  })

  it('clicking expanded folder collapses it', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([
        { name: 'src', path: 'src', type: 'dir', localOnly: false },
        { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
      ])
      .mockResolvedValueOnce([
        { name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false },
      ])

    renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText('src')).toBeInTheDocument()
    })

    // Expand folder
    fireEvent.click(screen.getByText('src'))

    await waitFor(() => {
      expect(screen.getByText('main.go')).toBeInTheDocument()
    })

    // Collapse folder from its disclosure arrow
    fireEvent.click(screen.getByTestId('tree-disclosure'))

    await waitFor(() => {
      expect(screen.queryByText('main.go')).not.toBeInTheDocument()
    })
  })

  it('keeps an expanded folder open when its name opens it, and collapses it once it is the open folder', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([{ name: 'src', path: 'src', type: 'dir', localOnly: false }])
      .mockResolvedValueOnce([{ name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false }])
    const onSelect = vi.fn()
    const client = makeQueryClient()

    const { rerender } = renderWithClient(<FileTree {...defaultProps} onSelect={onSelect} />, client)

    fireEvent.click(await screen.findByText('src'))
    expect(await screen.findByText('main.go')).toBeInTheDocument()
    fireEvent.click(screen.getByText('src'))
    expect(screen.getByText('main.go')).toBeInTheDocument()
    expect(onSelect).toHaveBeenCalledWith('src', 'dir', false)

    rerender(
      <QueryClientProvider client={client}>
        <FileTree {...defaultProps} onSelect={onSelect} selectedPath="src" selectedPathType="dir" />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByText('src'))
    await waitFor(() => {
      expect(screen.queryByText('main.go')).not.toBeInTheDocument()
    })
  })

  it('reopens an already loaded folder without refetching children', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([
        { name: 'src', path: 'src', type: 'dir', localOnly: false },
      ])
      .mockResolvedValueOnce([
        { name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false },
      ])

    renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText('src')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('src'))

    await waitFor(() => {
      expect(screen.getByText('main.go')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('tree-disclosure'))
    await waitFor(() => {
      expect(screen.queryByText('main.go')).not.toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('src'))

    await waitFor(() => {
      expect(screen.getByText('main.go')).toBeInTheDocument()
    })

    expect(mockedApi.getTree).toHaveBeenCalledTimes(2)
  })

  it('shows an inline error when the root tree fails to load', async () => {
    mockedApi.getTree.mockRejectedValue(new Error('boom'))

    renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText(/failed to load file tree/i)).toBeInTheDocument()
    })
  })

  it('shows a loading row while fetching folder children', async () => {
    let resolveChildren: ((value: { name: string; path: string; type: 'file'; localOnly: boolean }[]) => void) | undefined

    mockedApi.getTree
      .mockResolvedValueOnce([
        { name: 'src', path: 'src', type: 'dir', localOnly: false },
      ])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveChildren = resolve
          })
      )

    renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText('src')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('src'))

    await waitFor(() => {
      expect(screen.getByText('Loading...')).toBeInTheDocument()
    })

    resolveChildren?.([{ name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false }])

    await waitFor(() => {
      expect(screen.getByText('main.go')).toBeInTheDocument()
    })
  })

  it('collapses a folder and marks it as errored when child loading fails', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([
        { name: 'src', path: 'src', type: 'dir', localOnly: false },
      ])
      .mockRejectedValueOnce(new Error('child load failed'))

    renderWithClient(<FileTree {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText('src')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('src'))

    await waitFor(() => {
      expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
    })

    const treeItem = screen.getByRole('treeitem', { name: /src/i })
    expect(treeItem).toHaveAttribute('aria-expanded', 'false')
  })

  it('refreshes expanded folders when the refresh token changes', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([{ name: 'src', path: 'src', type: 'dir', localOnly: false }])
      .mockResolvedValueOnce([{ name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false }])
      .mockResolvedValueOnce([{ name: 'src', path: 'src', type: 'dir', localOnly: false }])
      .mockResolvedValueOnce([{ name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false }, { name: 'new.go', path: 'src/new.go', type: 'file', localOnly: false }])

    const client = makeQueryClient()
    const { rerender } = renderWithClient(<FileTree {...defaultProps} />, client)

    await waitFor(() => {
      expect(screen.getByText('src')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('src'))

    await waitFor(() => {
      expect(screen.getByText('main.go')).toBeInTheDocument()
    })

    rerender(
      <QueryClientProvider client={client}>
        <FileTree {...defaultProps} refreshToken={1} />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('new.go')).toBeInTheDocument()
    })
  })

  it('marks expanded folders as errored when a refresh fetch fails', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([{ name: 'src', path: 'src', type: 'dir', localOnly: false }])
      .mockResolvedValueOnce([{ name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false }])
      .mockResolvedValueOnce([{ name: 'src', path: 'src', type: 'dir', localOnly: false }])
      .mockRejectedValueOnce(new Error('refresh failed'))

    const client = makeQueryClient()
    const { rerender } = renderWithClient(<FileTree {...defaultProps} />, client)

    await waitFor(() => {
      expect(screen.getByText('src')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('src'))
    await waitFor(() => {
      expect(screen.getByText('main.go')).toBeInTheDocument()
    })

    rerender(
      <QueryClientProvider client={client}>
        <FileTree {...defaultProps} refreshToken={2} />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      const treeItem = screen.getByRole('treeitem', { name: /src/i })
      expect(treeItem).toHaveAttribute('aria-expanded', 'true')
    })
  })

  it('handles auto-expansion failures for saved selected paths', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([{ name: 'src', path: 'src', type: 'dir', localOnly: false }])
      .mockRejectedValueOnce(new Error('expand failed'))

    renderWithClient(
      <FileTree
        {...defaultProps}
        selectedPath="src/main.go"
        selectedPathType="file"
      />,
    )

    await waitFor(() => {
      const treeItem = screen.getByRole('treeitem', { name: /src/i })
      expect(treeItem).toHaveAttribute('aria-expanded', 'false')
    })
  })

  it('moves to the first and last row with Home and End, and names Git repositories for screen readers', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: 'app', path: 'app', type: 'dir', localOnly: false, gitRepository: true },
      { name: 'notes', path: 'notes', type: 'dir', localOnly: false },
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    renderWithClient(<FileTree {...defaultProps} />)

    const appItem = await screen.findByRole('treeitem', { name: 'app, Git repository' })
    const readmeItem = screen.getByRole('treeitem', { name: 'README.md' })
    appItem.focus()
    fireEvent.keyDown(appItem, { key: 'End' })
    await waitFor(() => expect(readmeItem).toHaveFocus())
    fireEvent.keyDown(readmeItem, { key: 'Home' })
    await waitFor(() => expect(appItem).toHaveFocus())
  })

  it('supports roving tabindex with ArrowDown/ArrowUp keyboard navigation', async () => {
    mockedApi.getTree.mockResolvedValue([
      { name: 'src', path: 'src', type: 'dir', localOnly: false },
      { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
    ])

    renderWithClient(<FileTree {...defaultProps} />)

    const srcItem = await screen.findByRole('treeitem', { name: /src/i })
    const readmeItem = screen.getByRole('treeitem', { name: /README\.md/i })

    // Only the first visible node starts as part of the tab order.
    expect(srcItem).toHaveAttribute('tabindex', '0')
    expect(readmeItem).toHaveAttribute('tabindex', '-1')

    srcItem.focus()
    fireEvent.keyDown(srcItem, { key: 'ArrowDown' })

    await waitFor(() => {
      expect(readmeItem).toHaveFocus()
    })
    expect(readmeItem).toHaveAttribute('tabindex', '0')
    expect(srcItem).toHaveAttribute('tabindex', '-1')

    fireEvent.keyDown(readmeItem, { key: 'ArrowUp' })

    await waitFor(() => {
      expect(srcItem).toHaveFocus()
    })

    // An unhandled key (e.g. Tab) is a no-op: focus and tab order stay put.
    fireEvent.keyDown(srcItem, { key: 'Tab' })
    expect(srcItem).toHaveFocus()
    expect(srcItem).toHaveAttribute('tabindex', '0')
    expect(readmeItem).toHaveAttribute('tabindex', '-1')
  })

  it('expands a directory and moves focus to its first child via ArrowRight', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([
        { name: 'src', path: 'src', type: 'dir', localOnly: false },
      ])
      .mockResolvedValueOnce([
        { name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false },
      ])

    renderWithClient(<FileTree {...defaultProps} />)

    const srcItem = await screen.findByRole('treeitem', { name: /src/i })
    srcItem.focus()

    // First ArrowRight expands the collapsed directory but keeps focus on it.
    fireEvent.keyDown(srcItem, { key: 'ArrowRight' })
    await waitFor(() => {
      expect(srcItem).toHaveAttribute('aria-expanded', 'true')
    })
    expect(srcItem).toHaveFocus()

    // Second ArrowRight (now expanded) moves focus to the first child.
    fireEvent.keyDown(srcItem, { key: 'ArrowRight' })
    const mainGoItem = await screen.findByRole('treeitem', { name: /main\.go/i })
    await waitFor(() => {
      expect(mainGoItem).toHaveFocus()
    })

    // ArrowLeft on the child moves focus back up to the parent directory.
    fireEvent.keyDown(mainGoItem, { key: 'ArrowLeft' })
    await waitFor(() => {
      expect(srcItem).toHaveFocus()
    })

    // ArrowLeft on the expanded parent collapses it.
    fireEvent.keyDown(srcItem, { key: 'ArrowLeft' })
    await waitFor(() => {
      expect(srcItem).toHaveAttribute('aria-expanded', 'false')
    })
    expect(screen.queryByText('main.go')).not.toBeInTheDocument()
  })

  it('activates a file via Enter and a directory via Space, mirroring onClick', async () => {
    const onSelect = vi.fn()
    mockedApi.getTree
      .mockResolvedValueOnce([
        { name: 'src', path: 'src', type: 'dir', localOnly: false },
        { name: 'README.md', path: 'README.md', type: 'file', localOnly: false },
      ])
      .mockResolvedValueOnce([
        { name: 'main.go', path: 'src/main.go', type: 'file', localOnly: false },
      ])

    renderWithClient(<FileTree {...defaultProps} onSelect={onSelect} />)

    const readmeItem = await screen.findByRole('treeitem', { name: /README\.md/i })
    readmeItem.focus()
    fireEvent.keyDown(readmeItem, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith('README.md', 'file', false)

    const srcItem = screen.getByRole('treeitem', { name: /src/i })
    srcItem.focus()
    fireEvent.keyDown(srcItem, { key: ' ' })

    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledWith('src', 'dir', false)
      expect(screen.getByText('main.go')).toBeInTheDocument()
    })
  })

  it('auto-expands a saved selected directory path on first load', async () => {
    mockedApi.getTree
      .mockResolvedValueOnce([{ name: 'src', path: 'src', type: 'dir', localOnly: false }])
      .mockResolvedValueOnce([{ name: 'components', path: 'src/components', type: 'dir', localOnly: false }])

    renderWithClient(
      <FileTree
        {...defaultProps}
        selectedPath="src/components"
        selectedPathType="dir"
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('components')).toBeInTheDocument()
    })

    const treeItem = screen.getByRole('treeitem', { name: /src/i })
    expect(treeItem).toHaveAttribute('aria-expanded', 'true')
  })
})
