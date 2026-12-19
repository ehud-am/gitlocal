// Finder-style "Kind", "Size" and "Date Modified" values for the folder view.

const KINDS: Record<string, string> = {
  md: 'Markdown document', markdown: 'Markdown document', mdx: 'Markdown document',
  txt: 'Plain text', rtf: 'Rich text document', log: 'Log file',
  doc: 'Word document', docx: 'Word document', docm: 'Word document', dotx: 'Word template',
  xls: 'Excel spreadsheet', xlsx: 'Excel spreadsheet', csv: 'CSV spreadsheet',
  ppt: 'PowerPoint presentation', pptx: 'PowerPoint presentation',
  pdf: 'PDF document', html: 'HTML document', htm: 'HTML document',
  png: 'PNG image', jpg: 'JPEG image', jpeg: 'JPEG image', gif: 'GIF image', svg: 'SVG image', webp: 'WebP image',
  json: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML',
  js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript',
  py: 'Python script', sh: 'Shell script', zsh: 'Shell script', css: 'CSS', sql: 'SQL',
  zip: 'ZIP archive', gz: 'Gzip archive', tar: 'Tar archive',
  mp3: 'MP3 audio', wav: 'WAV audio', mp4: 'MPEG-4 movie', mov: 'QuickTime movie',
}

export function describeKind(name: string, type: 'file' | 'dir', gitRepository = false): string {
  if (type === 'dir') return gitRepository ? 'Git repository' : 'Folder'
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  if (!ext) return 'Document'
  return KINDS[ext] ?? `${ext.toUpperCase()} file`
}

// Decimal units, as Finder shows them.
export function formatSize(bytes: number | undefined): string {
  if (bytes === undefined) return '--'
  if (bytes < 1000) return `${bytes} bytes`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1000
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit += 1
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function formatModified(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return '--'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '--'
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(date, now)) return `Today at ${time}`
  if (sameDay(date, yesterday)) return `Yesterday at ${time}`
  return `${date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })} at ${time}`
}
