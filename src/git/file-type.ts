import type {
  FileContentType,
} from '../types.js'

export function detectFileType(filename: string): { type: FileContentType; language: string } {
  /* v8 ignore next */
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'svg') return { type: 'svg', language: 'xml' }
  if (ext === 'csv') return { type: 'csv', language: '' }

  const imageExts = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'tiff'])
  if (imageExts.has(ext)) return { type: 'image', language: '' }

  const markdownExts = new Set(['md', 'markdown', 'mdx', 'mdown'])
  if (markdownExts.has(ext)) return { type: 'markdown', language: '' }

  // json gets its own FileContentType (unlike langMap entries below, which only affect highlighting)
  if (ext === 'json') return { type: 'json', language: 'json' }

  // HTML is previewed as a rendered, sandboxed page and stays editable as text (#117).
  if (ext === 'html' || ext === 'htm') return { type: 'html', language: 'html' }

  const langMap: Record<string, string> = {
    ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
    mjs: 'javascript', cjs: 'javascript', py: 'python', go: 'go',
    rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift',
    c: 'c', cpp: 'cpp', h: 'c', hpp: 'cpp', cs: 'csharp',
    rb: 'ruby', php: 'php', sh: 'bash', bash: 'bash', zsh: 'bash',
    yaml: 'yaml', yml: 'yaml', toml: 'toml',
    xml: 'xml', css: 'css', scss: 'scss',
    sql: 'sql', graphql: 'graphql', proto: 'protobuf', tf: 'hcl',
    r: 'r', lua: 'lua', ex: 'elixir', exs: 'elixir',
    hs: 'haskell', clj: 'clojure', scala: 'scala', dart: 'dart',
    vue: 'html', svelte: 'html', dockerfile: 'dockerfile',
  }
  if (ext in langMap) return { type: 'text', language: langMap[ext] }

  if (ext === 'pdf') return { type: 'pdf', language: '' }
  if (ext === 'xlsx' || ext === 'xls') return { type: 'excel', language: '' }
  if (ext === 'pptx') return { type: 'pptx', language: '' }
  // Word documents and templates share one OOXML format; macro-enabled ones are previewed too,
  // since the preview only reads the document and never runs anything in it.
  if (ext === 'docx' || ext === 'docm' || ext === 'dotx' || ext === 'dotm') return { type: 'docx', language: '' }

  const binaryExts = new Set([
    'exe', 'dll', 'so', 'dylib', 'bin', 'obj', 'o', 'a',
    'zip', 'tar', 'gz', 'bz2', 'xz', '7z', 'rar',
    'doc', 'ppt',
    'mp3', 'mp4', 'wav', 'mov', 'avi', 'mkv',
    'ttf', 'woff', 'woff2', 'eot',
    'pyc', 'class', 'jar', 'war',
  ])
  if (binaryExts.has(ext)) return { type: 'binary', language: '' }

  // Fallback: treat as text with no language hint
  return { type: 'text', language: '' }
}
