import { useEffect, useRef } from 'react'
import type { ViewerPathType } from '../../types'

export interface PathSegment {
  label: string
  absolutePath: string
  isRepositoryRoot: boolean
}

// Splits the open root plus the selection into Finder-style path bar segments, from the
// filesystem root down. Handles POSIX paths and Windows drive paths (C:\Users\me).
export function buildPathSegments(rootPath: string, selectedPath: string, isGitRepo: boolean): PathSegment[] {
  if (!rootPath) return []
  const windows = /^[A-Za-z]:[\\/]?/.test(rootPath) || (rootPath.includes('\\') && !rootPath.includes('/'))
  const separator = windows ? '\\' : '/'
  const rootParts = rootPath.split(/[\\/]+/).filter(Boolean)
  const segments: PathSegment[] = []
  let current = ''

  if (!windows) {
    current = '/'
    segments.push({ label: '/', absolutePath: '/', isRepositoryRoot: false })
  }
  rootParts.forEach((part, index) => {
    if (windows && index === 0) current = `${part}${separator}`
    else current = current.endsWith(separator) ? `${current}${part}` : `${current}${separator}${part}`
    segments.push({ label: part, absolutePath: current, isRepositoryRoot: false })
  })
  const rootSegment = segments[segments.length - 1]
  if (rootSegment && isGitRepo) rootSegment.isRepositoryRoot = true

  for (const part of selectedPath.split('/').filter(Boolean)) {
    current = current.endsWith(separator) ? `${current}${part}` : `${current}${separator}${part}`
    segments.push({ label: part, absolutePath: current, isRepositoryRoot: false })
  }
  return segments
}

function RepositoryIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" className="shrink-0">
      <circle cx="4.5" cy="3.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="4.5" cy="12.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="11.5" cy="5.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.5 5.1v5.8M11.5 7.1c0 2.4-2.6 2.6-6.2 4" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

interface Props {
  rootPath: string
  isGitRepo: boolean
  selectedPath: string
  selectedPathType: ViewerPathType
  onOpenLocation: (absolutePath: string) => void
}

// Finder's path bar: every folder from the filesystem root to the current item, each one click
// away, whether it is inside the open repository or above it.
export default function PathBar({ rootPath, isGitRepo, selectedPath, selectedPathType, onOpenLocation }: Props) {
  const segments = buildPathSegments(rootPath, selectedPathType === 'none' ? '' : selectedPath, isGitRepo)
  const scrollRef = useRef<HTMLOListElement>(null)

  // Long paths scroll; keep the current item in view.
  useEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollLeft = element.scrollWidth
  }, [rootPath, selectedPath])

  return (
    <nav className="path-bar min-w-0 flex-1" aria-label="Path">
      <ol ref={scrollRef} className="path-bar-list">
        {segments.map((segment, index) => {
          const isCurrent = index === segments.length - 1
          return (
            <li key={segment.absolutePath} className="path-bar-item">
              {index > 0 && segments[index - 1].label !== '/' ? <span className="path-bar-separator" aria-hidden="true">›</span> : null}
              {isCurrent ? (
                <span className="path-bar-current" aria-current="page" title={segment.absolutePath}>
                  {segment.isRepositoryRoot ? <RepositoryIcon /> : null}
                  {segment.label}
                  {segment.isRepositoryRoot ? <span className="sr-only"> (Git repository)</span> : null}
                </span>
              ) : (
                <button
                  type="button"
                  className="path-bar-link"
                  title={segment.isRepositoryRoot ? `${segment.absolutePath} (Git repository)` : segment.absolutePath}
                  onClick={() => onOpenLocation(segment.absolutePath)}
                >
                  {segment.isRepositoryRoot ? <RepositoryIcon /> : null}
                  {segment.label}
                  {segment.isRepositoryRoot ? <span className="sr-only"> (Git repository)</span> : null}
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
