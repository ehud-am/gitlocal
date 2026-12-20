import { describe, expect, it } from 'vitest'
import { commonFolder, joinAbsolute, parentFolder, pathInside } from './sidebar-root'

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

  it('finds the parent folder', () => {
    expect(parentFolder('/tmp/demo/repo')).toBe('/tmp/demo')
    expect(parentFolder('/tmp/demo/')).toBe('/tmp')
    expect(parentFolder('/tmp')).toBe('/')
    expect(parentFolder('/')).toBe('')
    expect(parentFolder('C:\\work\\repo')).toBe('C:\\work')
    expect(parentFolder('C:\\work')).toBe('C:\\')
    expect(parentFolder('C:\\')).toBe('')
    expect(parentFolder('relative')).toBe('')
  })

  it('finds the deepest folder holding both paths', () => {
    expect(commonFolder('/tmp/demo/repo/docs', '/tmp/demo/repo/src')).toBe('/tmp/demo/repo')
    expect(commonFolder('/tmp/demo', '/tmp/demo/repo')).toBe('/tmp/demo')
    expect(commonFolder('/tmp/demo/repo', '/tmp/demo')).toBe('/tmp/demo')
    expect(commonFolder('/a/b', '/c/d')).toBe('/')
  })
})
