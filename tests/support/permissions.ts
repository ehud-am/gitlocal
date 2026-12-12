import { chmodSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Tests that make a folder unreadable with chmod only work where file permissions are enforced.
// They are not when the tests run as root (common in containers), so those tests skip there.
function permissionsAreEnforced(): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'gitlocal-permission-probe-'))
  try {
    chmodSync(dir, 0o000)
    readdirSync(dir)
    return false
  } catch {
    return true
  } finally {
    chmodSync(dir, 0o755)
    rmSync(dir, { recursive: true, force: true })
  }
}

export const permissionsIgnored = !permissionsAreEnforced()
