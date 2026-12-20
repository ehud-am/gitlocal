// Absolute-path helpers for a sidebar rooted above the open folder. Paths may use / or \.

/** `child` inside `parent` as a /-separated relative path ('' when equal), or null when outside. */
export function pathInside(parent: string, child: string): string | null {
  if (!parent || !child) return null
  if (child === parent) return ''
  const base = parent.replace(/[\\/]+$/, '')
  const boundary = child.charAt(base.length)
  if (!child.startsWith(base) || (boundary !== '/' && boundary !== '\\')) return null
  return child.slice(base.length + 1).split(/[\\/]+/).filter(Boolean).join('/')
}

/** An absolute path for `relative` (a /-separated path) inside `root`. */
export function joinAbsolute(root: string, relative: string): string {
  if (!relative) return root
  const separator = root.includes('\\') && !root.includes('/') ? '\\' : '/'
  return `${root.replace(/[\\/]+$/, '')}${separator}${relative.split('/').join(separator)}`
}

/** The parent folder of an absolute path, or '' at a filesystem root (/ or C:\). */
export function parentFolder(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (cut < 0) return ''
  if (cut === 0) return trimmed.length > 1 ? '/' : ''
  const parent = trimmed.slice(0, cut)
  return /^[A-Za-z]:$/.test(parent) ? `${parent}\\` : parent
}

/** The deepest folder that contains both absolute paths (the paths themselves count). */
export function commonFolder(a: string, b: string): string {
  let candidate = a
  while (candidate && pathInside(candidate, b) === null) candidate = parentFolder(candidate)
  return candidate
}
