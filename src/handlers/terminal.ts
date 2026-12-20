import { dirname } from 'node:path'
import type { Context } from 'hono'
import { classifyLocalPath, resolveSafeRepoPath } from '../git/paths.js'
import { sessionManager } from '../terminal/session-manager.js'
import type { CreateTerminalSessionRequest, TerminalContextType, TerminalUnavailableResponse } from '../terminal/types.js'

type Variables = { repoPath: string; pickerPath: string }

function resolveRepoRootCwd(repoPath: string): string {
  const classification = classifyLocalPath(repoPath)
  /* v8 ignore next 3 -- repoPath is always a validated, existing repository root by the time a request reaches this handler */
  if (!classification.exists || classification.pathType !== 'directory') {
    return repoPath
  }
  return classification.canonicalPath
}

// FR-011: a new tab's cwd defaults to whatever folder/file is currently visible — re-validated
// server-side via resolveSafeRepoPath()/classifyLocalPath() rather than trusting the client's
// contextPath verbatim (same defense-in-depth boundary as resolveRepoRootCwd). Edge Cases: if the
// resolved target has since been deleted/renamed/moved, walk up to the nearest still-existing
// ancestor within the repo, falling all the way back to the repository root if none is found.
function resolveSessionCwd(repoPath: string, contextPath?: string, contextType?: TerminalContextType): string {
  if (!contextPath || !contextType || contextType === 'none') {
    return resolveRepoRootCwd(repoPath)
  }

  const safePath = resolveSafeRepoPath(repoPath, contextPath)
  if (!safePath) {
    return resolveRepoRootCwd(repoPath)
  }

  let candidate = contextType === 'file' ? dirname(safePath) : safePath
  // The `candidate !== repoPath` comparison is a plain string equality check, which only
  // terminates correctly because both sides are canonicalPath values from classifyLocalPath —
  // if either were passed in un-normalized, this loop could walk past repoPath undetected.
  while (candidate !== repoPath) {
    const classification = classifyLocalPath(candidate)
    if (classification.exists && classification.pathType === 'directory') {
      return classification.canonicalPath
    }
    const parent = dirname(candidate)
    /* v8 ignore next -- dirname only reaches a fixed point at the filesystem root, which the repoPath bound above always precedes */
    if (parent === candidate) break
    candidate = parent
  }
  return resolveRepoRootCwd(repoPath)
}

export async function createTerminalSessionHandler(c: Context<{ Variables: Variables }>): Promise<Response> {
  // A web page on another origin can only send this without a CORS preflight (which the server
  // never approves) as text/plain or a form type. Requiring JSON means only GitLocal's own page can
  // start a shell, including pages served by other local servers on another loopback port.
  if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return c.json({ error: 'Content-Type must be application/json.' }, 415)
  }

  let payload: CreateTerminalSessionRequest
  try {
    payload = await c.req.json<CreateTerminalSessionRequest>()
  } catch {
    return c.json({ error: 'Invalid JSON body.' }, 400)
  }

  const cwd = resolveSessionCwd(c.get('repoPath'), payload.contextPath, payload.contextType)
  const result = await sessionManager.createSession({ cwd })

  if (!result.ok) {
    const body: TerminalUnavailableResponse = { error: result.error, message: result.message }
    return c.json(body, 503)
  }

  return c.json(result.session, 201)
}

export function listTerminalSessionsHandler(c: Context<{ Variables: Variables }>): Response {
  return c.json(sessionManager.listSessions(), 200)
}

export function closeTerminalSessionHandler(c: Context<{ Variables: Variables }>): Response {
  const closed = sessionManager.closeSession(c.req.param('id') ?? '')
  if (!closed) {
    return c.json({ error: 'Terminal session not found.' }, 404)
  }
  return c.body(null, 204)
}
