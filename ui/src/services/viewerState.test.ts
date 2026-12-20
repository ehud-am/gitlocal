import { beforeEach, describe, expect, it } from 'vitest'
import {
  currentHistoryIndex,
  pushViewerHistoryEntry,
  clearViewerPath,
  readDefaultReaderPromptPreference,
  readViewerState,
  resetViewerState,
  writeDefaultReaderPromptPreference,
  writeViewerState,
} from './viewerState'

describe('viewerState', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/')
    const storage = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
      writable: true,
    })
  })

  it('remembers view options across launches when the URL does not carry them', () => {
    writeViewerState({ hideDotfiles: true, sidebarCollapsed: true, generatedLocalVisibility: 'show' })
    window.history.replaceState(null, '', '/')
    expect(readViewerState()).toMatchObject({ hideDotfiles: true, sidebarCollapsed: true, generatedLocalVisibility: 'show' })
    window.history.replaceState(null, '', '/?generatedLocalVisibility=only')
    expect(readViewerState().generatedLocalVisibility).toBe('only')
    window.localStorage.setItem('gitlocal:view-settings', '{not json')
    window.history.replaceState(null, '', '/')
    expect(readViewerState()).toMatchObject({ hideDotfiles: false, sidebarCollapsed: false, generatedLocalVisibility: 'hide' })
  })

  it('keeps working when storage refuses writes', () => {
    Object.defineProperty(window, 'localStorage', {
      value: { getItem: () => null, setItem: () => { throw new Error('quota') }, removeItem: () => undefined },
      writable: true,
    })
    expect(writeViewerState({ hideDotfiles: true }).hideDotfiles).toBe(true)
  })

  it('reads empty defaults from the URL', () => {
    expect(readViewerState()).toEqual({
      repoPath: '',
      branch: '',
      path: '',
      pathType: 'none',
      raw: false,
      sidebarCollapsed: false,
      sidebarRoot: '',
      hideDotfiles: false,
      generatedLocalVisibility: 'hide',
      searchRootPath: '',
      searchContentKind: 'all',
      searchTrackedMode: 'tracked-only',
      searchLimit: 50,
      searchPresentation: 'collapsed',
      searchQuery: '',
      searchMode: 'both',
      searchCaseSensitive: false,
      tabs: [],
    })
  })

  it('writes and reads viewer state from query params', () => {
    writeViewerState({
      repoPath: '/tmp/repo',
      branch: 'main',
      path: 'src/index.ts',
      pathType: 'file',
      raw: true,
      sidebarCollapsed: true,
      sidebarRoot: '',
      hideDotfiles: true,
      generatedLocalVisibility: 'show',
      searchRootPath: 'docs/specs',
      searchContentKind: 'markdown',
      searchTrackedMode: 'include-generated-local',
      searchLimit: 25,
      searchPresentation: 'expanded',
      searchQuery: 'hello',
      searchMode: 'content',
      searchCaseSensitive: true,
      tabs: ['README.md', 'src/index.ts'],
    })

    expect(readViewerState()).toEqual({
      repoPath: '/tmp/repo',
      branch: 'main',
      path: 'src/index.ts',
      pathType: 'file',
      raw: true,
      sidebarCollapsed: true,
      sidebarRoot: '',
      hideDotfiles: true,
      generatedLocalVisibility: 'show',
      searchRootPath: 'docs/specs',
      searchContentKind: 'markdown',
      searchTrackedMode: 'include-generated-local',
      searchLimit: 25,
      searchPresentation: 'expanded',
      searchQuery: 'hello',
      searchMode: 'content',
      searchCaseSensitive: true,
      tabs: ['README.md', 'src/index.ts'],
    })
  })

  it('clears the current path and raw mode without resetting other state', () => {
    writeViewerState({ branch: 'main', path: 'README.md', pathType: 'file', raw: true })
    const next = clearViewerPath()
    expect(next.branch).toBe('main')
    expect(next.path).toBe('')
    expect(next.pathType).toBe('none')
    expect(next.raw).toBe(false)
  })

  it('resets all state', () => {
    writeViewerState({ branch: 'main', path: 'README.md', pathType: 'file' })
    resetViewerState()
    expect(window.location.search).toBe('')
  })

  it('persists directory selections', () => {
    writeViewerState({ repoPath: '/tmp/repo', branch: 'main', path: 'docs', pathType: 'dir' })
    expect(readViewerState()).toEqual({
      repoPath: '/tmp/repo',
      branch: 'main',
      path: 'docs',
      pathType: 'dir',
      raw: false,
      sidebarCollapsed: false,
      sidebarRoot: '',
      hideDotfiles: false,
      generatedLocalVisibility: 'hide',
      searchRootPath: '',
      searchContentKind: 'all',
      searchTrackedMode: 'tracked-only',
      searchLimit: 50,
      searchPresentation: 'collapsed',
      searchQuery: '',
      searchMode: 'both',
      searchCaseSensitive: false,
      tabs: [],
    })
  })

  it('persists open file tabs in order, dropping empty and duplicate entries (049)', () => {
    window.history.replaceState(null, '', '/?tab=b.md&tab=&tab=a.md&tab=b.md')
    expect(readViewerState().tabs).toEqual(['b.md', 'a.md'])
    writeViewerState({ tabs: ['docs/x.md', 'y.md'] })
    expect(window.location.search).toBe('?tab=docs%2Fx.md&tab=y.md')
    writeViewerState({ branch: 'main' })
    expect(readViewerState().tabs).toEqual(['docs/x.md', 'y.md'])
  })

  it('keeps the sidebar root in the URL only when it differs from the open folder', () => {
    writeViewerState({ repoPath: '/demo/repoA', sidebarRoot: '/demo' })
    expect(readViewerState().sidebarRoot).toBe('/demo')
    writeViewerState({ repoPath: '/demo', sidebarRoot: '/demo' })
    expect(readViewerState().sidebarRoot).toBe('')
  })

  it('caps restored file tabs at 50 (049)', () => {
    const params = new URLSearchParams()
    for (let index = 0; index < 60; index += 1) params.append('tab', `f${index}.md`)
    window.history.replaceState(null, '', `/?${params.toString()}`)
    expect(readViewerState().tabs).toHaveLength(50)
  })

  it('persists expanded search presentation separately from query text', () => {
    writeViewerState({ searchPresentation: 'expanded' })
    expect(readViewerState().searchPresentation).toBe('expanded')
  })

  it('persists search mode and case sensitivity flags', () => {
    writeViewerState({ searchMode: 'name', searchCaseSensitive: true })
    expect(readViewerState().searchMode).toBe('name')
    expect(readViewerState().searchCaseSensitive).toBe(true)
  })

  it('persists generated/local visibility and search scope preferences', () => {
    writeViewerState({
      generatedLocalVisibility: 'only',
      searchRootPath: 'ui/src',
      searchContentKind: 'markdown',
      searchTrackedMode: 'generated-local-only',
      searchLimit: 10,
    })

    expect(readViewerState()).toMatchObject({
      generatedLocalVisibility: 'only',
      searchRootPath: 'ui/src',
      searchContentKind: 'markdown',
      searchTrackedMode: 'generated-local-only',
      searchLimit: 10,
    })
  })

  it('falls back to safe defaults for invalid preference query params', () => {
    window.history.replaceState(
      null,
      '',
      '/?generatedLocalVisibility=everything&searchContentKind=binary&searchTrackedMode=all&searchLimit=-1',
    )

    expect(readViewerState()).toMatchObject({
      generatedLocalVisibility: 'hide',
      searchContentKind: 'all',
      searchTrackedMode: 'tracked-only',
      searchLimit: 50,
    })
  })

  it('tags history entries with their position and keeps it when the URL is rewritten', () => {
    window.history.replaceState(null, '', '/')
    expect(currentHistoryIndex()).toBe(0)
    expect(pushViewerHistoryEntry()).toBe(1)
    writeViewerState({ path: 'docs', pathType: 'dir' })
    expect(currentHistoryIndex()).toBe(1)
    expect(window.location.search).toContain('path=docs')
  })

  it('persists the default Markdown reader prompt decision', () => {
    const preference = writeDefaultReaderPromptPreference('declined', 'Not now.')

    expect(preference.status).toBe('declined')
    expect(preference.askedAt).toBeTruthy()
    expect(preference.answeredAt).toBeTruthy()
    expect(preference.message).toBe('Not now.')
    expect(readDefaultReaderPromptPreference()).toEqual(preference)
  })

  it('falls back to not-asked for invalid default-reader prompt storage', () => {
    window.localStorage.setItem('gitlocal:default-markdown-reader-prompt', '{"status":"unknown"}')

    expect(readDefaultReaderPromptPreference()).toEqual({
      status: 'not-asked',
      askedAt: '',
      answeredAt: '',
      message: '',
    })
  })
})
