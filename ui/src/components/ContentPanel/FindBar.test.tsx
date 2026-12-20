import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import FindBar from './FindBar'

describe('FindBar', () => {
  it('searches again when the preview changes, and clears when the root goes away', async () => {
    vi.useFakeTimers()
    try {
      const container = document.createElement('div')
      container.innerHTML = '<p>one</p>'
      document.body.appendChild(container)
      let root: HTMLElement | null = container
      const props = {
        getRoot: () => root,
        container,
        query: 'one',
        caseSensitive: false,
        contentKey: 'a',
        focusToken: 0,
        onQueryChange: vi.fn(),
        onCaseSensitiveChange: vi.fn(),
        onClose: vi.fn(),
      }
      const { rerender, unmount } = render(<FindBar {...props} />)
      expect(screen.getByText('1 of 1')).toBeInTheDocument()

      container.insertAdjacentHTML('beforeend', '<p>one more</p>')
      await act(async () => { await vi.advanceTimersByTimeAsync(200) })
      expect(screen.getByText('1 of 2')).toBeInTheDocument()

      container.dispatchEvent(new Event('load'))
      await act(async () => { await vi.advanceTimersByTimeAsync(200) })
      fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' })
      expect(screen.getByText('2 of 2')).toBeInTheDocument()
      fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'a' })
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'x' } })
      expect(props.onQueryChange).toHaveBeenCalledWith('x')

      root = null
      rerender(<FindBar {...props} contentKey="b" />)
      expect(screen.getByText('No matches')).toBeInTheDocument()
      rerender(<FindBar {...props} query="" contentKey="c" />)
      expect(document.getElementById('find-bar-status')).toHaveTextContent(/^$/)
      unmount()
    } finally {
      vi.useRealTimers()
      document.body.innerHTML = ''
    }
  })
})
