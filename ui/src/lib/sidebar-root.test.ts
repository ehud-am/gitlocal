import { describe, expect, it } from 'vitest'
import { joinAbsolute, pathInside } from './sidebar-root'

describe('sidebar root paths', () => {
  it('finds a path inside a folder', () => {
    expect(pathInside('/tmp/demo', '/tmp/demo')).toBe('')
    expect(pathInside('/tmp/demo', '/tmp/demo/repo/docs')).toBe('repo/docs')
    expect(pathInside('/', '/tmp/demo')).toBe('tmp/demo')
    expect(pathInside('C:\\work', 'C:\\work\\repo\\docs')).toBe('repo/docs')
    expect(pathInside('/tmp/demo', '/tmp/demolition')).toBeNull()
    expect(pathInside('/tmp/demo', '/tmp')).toBeNull()
    expect(pathInside('', '/tmp')).toBeNull()
  })

  it('joins a relative path onto a folder', () => {
    expect(joinAbsolute('/tmp/demo', '')).toBe('/tmp/demo')
    expect(joinAbsolute('/tmp/demo', 'repo/docs')).toBe('/tmp/demo/repo/docs')
    expect(joinAbsolute('/', 'tmp')).toBe('/tmp')
    expect(joinAbsolute('C:\\work', 'repo/docs')).toBe('C:\\work\\repo\\docs')
  })
})
