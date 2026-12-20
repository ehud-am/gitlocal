import type { ReactNode } from 'react'

export function flattenRenderableText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenRenderableText).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return flattenRenderableText((node as { props?: { children?: ReactNode } }).props?.children ?? '')
  }
  return ''
}
