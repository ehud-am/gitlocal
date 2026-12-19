import { describe, expect, it } from 'vitest'
import { describeKind, formatModified, formatSize } from './file-kind'

describe('describeKind', () => {
  it('names folders, known types, unknown extensions and extensionless files', () => {
    expect(describeKind('docs', 'dir')).toBe('Folder')
    expect(describeKind('app', 'dir', true)).toBe('Git repository')
    expect(describeKind('Plan.DOCX', 'file')).toBe('Word document')
    expect(describeKind('notes.md', 'file')).toBe('Markdown document')
    expect(describeKind('data.parquet', 'file')).toBe('PARQUET file')
    expect(describeKind('Makefile', 'file')).toBe('Document')
    expect(describeKind('.env', 'file')).toBe('Document')
  })
})

describe('formatSize', () => {
  it('uses decimal units like Finder', () => {
    expect(formatSize(undefined)).toBe('--')
    expect(formatSize(512)).toBe('512 bytes')
    expect(formatSize(1500)).toBe('1.5 KB')
    expect(formatSize(25_000)).toBe('25 KB')
    expect(formatSize(3_200_000)).toBe('3.2 MB')
    expect(formatSize(5e15)).toBe('5000 TB')
  })
})

describe('formatModified', () => {
  const now = new Date(2026, 11, 19, 15, 0)

  it('says Today and Yesterday, and a date otherwise', () => {
    expect(formatModified(new Date(2026, 11, 19, 9, 5).toISOString(), now)).toMatch(/^Today at /)
    expect(formatModified(new Date(2026, 11, 18, 9, 5).toISOString(), now)).toMatch(/^Yesterday at /)
    expect(formatModified(new Date(2026, 10, 2, 9, 5).toISOString(), now)).toMatch(/2026 at /)
  })

  it('shows -- for missing or invalid dates', () => {
    expect(formatModified(undefined)).toBe('--')
    expect(formatModified('not a date')).toBe('--')
    expect(formatModified(new Date().toISOString())).toMatch(/^Today at /)
  })
})
