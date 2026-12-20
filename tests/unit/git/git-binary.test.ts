import { describe, expect, it } from 'vitest'
import { NO_GIT, gitExecutable, resolveGitExecutable } from '../../../src/git/git-binary.js'

const has = (...paths: string[]) => (path: string) => paths.includes(path)
const noTools = () => ''

describe('resolveGitExecutable', () => {
  it('uses plain git outside macOS, or GITLOCAL_GIT when it exists', () => {
    expect(resolveGitExecutable({ platform: 'linux', env: {}, exists: has() })).toBe('git')
    expect(resolveGitExecutable({ platform: 'linux', env: { GITLOCAL_GIT: '/opt/git' }, exists: has('/opt/git') })).toBe('/opt/git')
    expect(resolveGitExecutable({ platform: 'linux', env: { GITLOCAL_GIT: '/missing' }, exists: has() })).toBe('git')
  })

  it('on macOS prefers a git on PATH or from Homebrew over the /usr/bin stub', () => {
    const env = { PATH: '/usr/bin:/custom/bin' }
    expect(resolveGitExecutable({ platform: 'darwin', env, exists: has('/usr/bin/git', '/custom/bin/git'), developerDirectory: noTools })).toBe('/custom/bin/git')
    expect(resolveGitExecutable({ platform: 'darwin', env, exists: has('/usr/bin/git', '/opt/homebrew/bin/git'), developerDirectory: noTools })).toBe('/opt/homebrew/bin/git')
    expect(resolveGitExecutable({ platform: 'darwin', env: {}, exists: has('/usr/local/bin/git'), developerDirectory: noTools })).toBe('/usr/local/bin/git')
  })

  it('on macOS uses the /usr/bin stub only when the developer tools behind it are installed', () => {
    const tools = '/Library/Developer/CommandLineTools'
    expect(resolveGitExecutable({ platform: 'darwin', env: { PATH: '/usr/bin' }, exists: has('/usr/bin/git', `${tools}/usr/bin/git`), developerDirectory: () => tools })).toBe('/usr/bin/git')
    expect(resolveGitExecutable({ platform: 'darwin', env: { PATH: '/usr/bin' }, exists: has('/usr/bin/git'), developerDirectory: () => tools })).toBe(NO_GIT)
    expect(resolveGitExecutable({ platform: 'darwin', env: { PATH: '/usr/bin' }, exists: has('/usr/bin/git'), developerDirectory: noTools })).toBe(NO_GIT)
    // The real lookup asks xcode-select, which is missing here, so no developer tools are found.
    expect(resolveGitExecutable({ platform: 'darwin', env: {}, exists: has('/usr/bin/git') })).toBe(NO_GIT)
  })

  it('resolves once per process', () => {
    expect(gitExecutable()).toBe(gitExecutable())
  })
})
