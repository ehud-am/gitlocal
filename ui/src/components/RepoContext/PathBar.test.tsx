import { describe, expect, it } from 'vitest'
import { buildPathSegments } from './PathBar'

describe('buildPathSegments', () => {
  it('lists every folder from the filesystem root, marking the repository root', () => {
    expect(buildPathSegments('/tmp/repo', 'docs/a.md', true)).toEqual([
      { label: '/', absolutePath: '/', isRepositoryRoot: false },
      { label: 'tmp', absolutePath: '/tmp', isRepositoryRoot: false },
      { label: 'repo', absolutePath: '/tmp/repo', isRepositoryRoot: true },
      { label: 'docs', absolutePath: '/tmp/repo/docs', isRepositoryRoot: false },
      { label: 'a.md', absolutePath: '/tmp/repo/docs/a.md', isRepositoryRoot: false },
    ])
  })

  it('handles the filesystem root, Windows drive paths and an empty root', () => {
    expect(buildPathSegments('/', '', false)).toEqual([{ label: '/', absolutePath: '/', isRepositoryRoot: false }])
    expect(buildPathSegments('C:\\Users\\me', 'notes', false).map((segment) => segment.absolutePath)).toEqual([
      'C:\\',
      'C:\\Users',
      'C:\\Users\\me',
      'C:\\Users\\me\\notes',
    ])
    expect(buildPathSegments('', 'x', true)).toEqual([])
  })
})
