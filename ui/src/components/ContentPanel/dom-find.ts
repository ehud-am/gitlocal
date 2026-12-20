// Find in file works on what the preview shows (rendered Markdown, code, tables, Word, slides,
// the PDF text layer), so matches are the words on screen and every preview type behaves alike.

const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'DD', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE', 'FOOTER',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE',
  'TD', 'TH', 'TR', 'UL',
])

function blockOf(node: Node): Node | null {
  let element = node.parentElement
  while (element && !BLOCK_TAGS.has(element.tagName)) element = element.parentElement
  return element
}

function isSkipped(node: Node): boolean {
  return Boolean(node.parentElement?.closest('script, style, noscript, [aria-hidden="true"], [data-find-skip]'))
}

/** Every occurrence of `query` in the text under `root`. A match may cross inline elements but not blocks. */
export function findTextRanges(root: Node | null, query: string, caseSensitive: boolean): Range[] {
  const needle = caseSensitive ? query : query.toLowerCase()
  const doc = root?.ownerDocument
  if (!root || !doc || !needle.trim()) return []

  const pieces: Array<{ node: Text; start: number }> = []
  let text = ''
  let lastBlock: Node | null = null
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.data || isSkipped(node)) continue
    const block = blockOf(node)
    // A query is one line, so a line break keeps matches from joining two paragraphs or cells.
    if (pieces.length > 0 && block !== lastBlock) text += '\n'
    lastBlock = block
    pieces.push({ node, start: text.length })
    text += node.data
  }

  const haystack = caseSensitive ? text : text.toLowerCase()
  const ranges: Range[] = []
  let piece = 0
  const locate = (offset: number, isEnd: boolean): { node: Text; offset: number } => {
    // Ends are placed at the end of the previous piece rather than the start of the next one.
    while (piece + 1 < pieces.length && (isEnd ? pieces[piece + 1].start < offset : pieces[piece + 1].start <= offset)) piece += 1
    return { node: pieces[piece].node, offset: offset - pieces[piece].start }
  }
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length)) {
    const start = locate(at, false)
    const end = locate(at + needle.length, true)
    const range = doc.createRange()
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    ranges.push(range)
  }
  return ranges
}

interface HighlightRegistry {
  set(name: string, highlight: unknown): void
  delete(name: string): void
}
type HighlightConstructor = new (...ranges: Range[]) => unknown
type HighlightWindow = Window & { Highlight?: HighlightConstructor; CSS?: { highlights?: HighlightRegistry } }

const STYLE_ID = 'gitlocal-find-highlight-style'
const STYLE = '::highlight(find-match){background-color:#fff3a3;color:inherit}::highlight(find-current){background-color:#ff9632;color:#000}'

/**
 * Paints all matches and the current one with the CSS Custom Highlight API (no DOM changes, so
 * the preview and any text selection are left alone). Where the API is missing, the current
 * match is selected instead, which the browser draws.
 */
export function showFindHighlights(doc: Document, ranges: Range[], current: number, scroll = true): void {
  const view = doc.defaultView as HighlightWindow | null
  const registry = view?.CSS?.highlights
  const Highlight = view?.Highlight
  const active = ranges[current]
  if (registry && Highlight) {
    // The sandboxed HTML preview frame has no GitLocal stylesheet.
    if (doc !== document && !doc.getElementById(STYLE_ID) && doc.head) {
      const style = doc.createElement('style')
      style.id = STYLE_ID
      style.textContent = STYLE
      doc.head.appendChild(style)
    }
    registry.set('find-match', new Highlight(...ranges))
    if (active) registry.set('find-current', new Highlight(active))
    else registry.delete('find-current')
  } else if (active) {
    const selection = view?.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(active)
  }
  if (active && scroll) {
    const element = active.startContainer.parentElement
    if (typeof element?.scrollIntoView === 'function') element.scrollIntoView({ block: 'center', inline: 'nearest' })
  }
}

export function clearFindHighlights(doc: Document | null | undefined): void {
  const registry = (doc?.defaultView as HighlightWindow | null)?.CSS?.highlights
  registry?.delete('find-match')
  registry?.delete('find-current')
}
