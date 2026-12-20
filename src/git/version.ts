import { readFileSync } from 'node:fs'

let cachedAppVersion = ''

function resolvePackageVersionFromCandidates(): string | null {
  const candidatePaths = [
    new URL('../../package.json', import.meta.url),
    new URL('../package.json', import.meta.url),
  ]

  for (const packageJsonPath of candidatePaths) {
    try {
      const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8')) as { version?: string }
      if (packageJson.version) {
        return packageJson.version
      }
    } catch {
      continue
    }
  }

  return null
}

export function getAppVersion(): string {
  if (cachedAppVersion) return cachedAppVersion

  cachedAppVersion = resolvePackageVersionFromCandidates() ?? '0.0.0'

  return cachedAppVersion
}
