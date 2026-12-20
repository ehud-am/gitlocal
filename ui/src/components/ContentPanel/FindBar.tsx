import { useCallback, useEffect, useRef, useState } from 'react'
import { clearFindHighlights, findTextRanges, showFindHighlights } from './dom-find'

interface Props {
  /** The element whose text is searched (the preview, or the HTML preview frame's body). */
  getRoot: () => HTMLElement | null
  /** Watched for changes (lazy previews, PDF pages, the HTML frame loading). */
  container: HTMLElement | null
  query: string
  caseSensitive: boolean
  /** Changes when the shown content changes (another file, raw/rendered). */
  contentKey: string
  focusToken: number
  onQueryChange: (query: string) => void
  onCaseSensitiveChange: (caseSensitive: boolean) => void
  onClose: () => void
}

function ArrowIcon({ up }: { up: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d={up ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// One line, like a browser's or an editor's find bar: matches are highlighted in the preview,
// the current one is scrolled into view, Enter / Shift+Enter step through them, Esc closes.
export default function FindBar({ getRoot, container, query, caseSensitive, contentKey, focusToken, onQueryChange, onCaseSensitiveChange, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [ranges, setRanges] = useState<Range[]>([])
  const [current, setCurrent] = useState(0)
  const [revision, setRevision] = useState(0)
  const docRef = useRef<Document | null>(null)
  const scrolledKeyRef = useRef('')

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusToken])

  // Re-run the search when the preview's DOM changes, coalesced to one pass per frame burst.
  useEffect(() => {
    if (!container || typeof MutationObserver === 'undefined') return
    let timer = 0
    const bump = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setRevision((value) => value + 1), 120)
    }
    const observer = new MutationObserver(bump)
    observer.observe(container, { childList: true, subtree: true, characterData: true })
    container.addEventListener('load', bump, true)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      container.removeEventListener('load', bump, true)
    }
  }, [container])

  useEffect(() => {
    const root = getRoot()
    const found = findTextRanges(root, query, caseSensitive)
    if (docRef.current && docRef.current !== root?.ownerDocument) clearFindHighlights(docRef.current)
    docRef.current = root?.ownerDocument ?? null
    setRanges(found)
    setCurrent((index) => (index < found.length ? index : 0))
  }, [getRoot, query, caseSensitive, contentKey, revision])

  useEffect(() => {
    setCurrent(0)
  }, [query, caseSensitive, contentKey])

  useEffect(() => {
    const doc = docRef.current
    if (!doc) return
    if (ranges.length === 0) {
      clearFindHighlights(doc)
      return
    }
    // Scroll only when the match you are on changes, not when the preview re-renders around it.
    const scrollKey = `${query}\n${caseSensitive}\n${contentKey}\n${current}`
    showFindHighlights(doc, ranges, current, scrollKey !== scrolledKeyRef.current)
    scrolledKeyRef.current = scrollKey
  }, [ranges, current])

  useEffect(() => () => clearFindHighlights(docRef.current), [])

  const count = ranges.length
  const step = useCallback((direction: 1 | -1) => {
    if (count === 0) return
    setCurrent((index) => (index + direction + count) % count)
  }, [count])

  const status = !query.trim() ? '' : count === 0 ? 'No matches' : `${current + 1} of ${count}`

  return (
    <div className="find-bar" role="search" aria-label="Find in file">
      <input
        ref={inputRef}
        type="search"
        className="find-bar-input"
        placeholder="Find in file"
        aria-label="Find in file"
        aria-describedby="find-bar-status"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            step(event.shiftKey ? -1 : 1)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      />
      <span id="find-bar-status" className="find-bar-status" aria-live="polite">{status}</span>
      <button
        type="button"
        className={`find-bar-button find-bar-case${caseSensitive ? ' is-on' : ''}`}
        aria-pressed={caseSensitive}
        aria-label="Match case"
        title="Match case"
        onClick={() => onCaseSensitiveChange(!caseSensitive)}
      >
        Aa
      </button>
      <button type="button" className="find-bar-button" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={count === 0} onClick={() => step(-1)}>
        <ArrowIcon up />
      </button>
      <button type="button" className="find-bar-button" aria-label="Next match" title="Next match (Enter)" disabled={count === 0} onClick={() => step(1)}>
        <ArrowIcon up={false} />
      </button>
      <button type="button" className="find-bar-button" aria-label="Close find" title="Close (Esc)" onClick={onClose}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  )
}
