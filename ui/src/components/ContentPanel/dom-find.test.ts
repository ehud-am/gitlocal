import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearFindHighlights, findTextRanges, showFindHighlights } from './dom-find'

function mount(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'Highlight')
  Reflect.deleteProperty(CSS, 'highlights')
})

describe('findTextRanges', () => {
  it('matches across inline elements, not across blocks, and honors case', () => {
    const root = mount('<p>Hello <b>wor</b>ld</p><p>World</p><p>ld wo</p><script>world</script><span aria-hidden="true">world</span><span data-find-skip>world</span>')
    const ranges = findTextRanges(root, 'world', false)
    expect(ranges.map((range) => range.toString())).toEqual(['world', 'World'])
    expect(findTextRanges(root, 'World', true).map((range) => range.toString())).toEqual(['World'])
    expect(findTextRanges(root, 'ldwo', false)).toEqual([])
  })

  it('returns nothing for an empty query or a missing root', () => {
    const root = mount('<p>text</p>')
    expect(findTextRanges(root, '  ', false)).toEqual([])
    expect(findTextRanges(null, 'text', false)).toEqual([])
  })

  it('finds repeated matches in one text node', () => {
    const root = mount('<pre>aa aa aa</pre>')
    expect(findTextRanges(root, 'aa', false)).toHaveLength(3)
  })
})

describe('showFindHighlights', () => {
  it('selects the current match when the Highlight API is missing and scrolls to it', () => {
    const root = mount('<p>one two one</p>')
    const scroll = vi.fn()
    ;(root.firstChild as HTMLElement).scrollIntoView = scroll
    const ranges = findTextRanges(root, 'one', false)
    showFindHighlights(document, ranges, 1)
    expect(document.getSelection()?.toString()).toBe('one')
    expect(scroll).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' })
    scroll.mockClear()
    showFindHighlights(document, ranges, 0, false)
    expect(scroll).not.toHaveBeenCalled()
  })

  it('paints matches with the Highlight API and adds its style to another document', () => {
    const registry = new Map<string, unknown>()
    class FakeHighlight { ranges: Range[]; constructor(...ranges: Range[]) { this.ranges = ranges } }
    const frame = document.createElement('iframe')
    document.body.appendChild(frame)
    const frameDoc = frame.contentDocument as Document
    const frameWindow = frame.contentWindow as unknown as Record<string, unknown>
    frameWindow.Highlight = FakeHighlight
    frameWindow.CSS = { highlights: { set: (name: string, value: unknown) => registry.set(name, value), delete: (name: string) => registry.delete(name) } }
    frameDoc.body.innerHTML = '<p>alpha beta alpha</p>'

    const ranges = findTextRanges(frameDoc.body, 'alpha', false)
    showFindHighlights(frameDoc, ranges, 0, false)
    expect((registry.get('find-match') as FakeHighlight).ranges).toHaveLength(2)
    expect((registry.get('find-current') as FakeHighlight).ranges).toHaveLength(1)
    expect(frameDoc.getElementById('gitlocal-find-highlight-style')).not.toBeNull()

    showFindHighlights(frameDoc, ranges, 5, false)
    expect(registry.has('find-current')).toBe(false)
    expect(frameDoc.querySelectorAll('#gitlocal-find-highlight-style')).toHaveLength(1)

    clearFindHighlights(frameDoc)
    expect(registry.size).toBe(0)
    clearFindHighlights(null)
  })
})
