/**
 * Host half of `dsh-workspace-files-actions`.
 *
 * The browser half adds 新建文件 / 新建文件夹 / 删除 to the context menu of the
 * Workspace Files panel. It cannot touch the filesystem itself, so this module
 * owns the one authenticated same-origin route those actions call:
 *
 *   POST /workspace-files-actions/mutate
 *   { "action": "create-file" | "create-directory" | "delete",
 *     "sessionId": "...", "path": "absolute workspace path", "name": "..." }
 *
 * Every request is confined to the Session's workspace: the path is resolved
 * against the Session directory, its real parent is required to resolve inside
 * the real workspace root, and the workspace root itself can never be removed.
 * Only the owner principal may call the route, so a remote peer cannot use it.
 */
import { lstat, mkdir, open, realpath, rm } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** Cordis function-plugin name (diagnostics only). */
export const name = 'workspace-files-actions'

/** The Web carrier and the live Session store; the route is registered under both. */
export const inject = ['webServer', 'sessions']

/** Exact same-origin path the browser half posts to. */
const ROUTE = '/workspace-files-actions/mutate'

/** Largest accepted request body; a name and a path are far smaller. */
const MAX_BODY_BYTES = 64 * 1024

/** Actions the route accepts. */
const ACTIONS = new Set(['create-file', 'create-directory', 'delete'])

/** Windows paths compare case-insensitively. */
const WINDOWS = process.platform === 'win32'

/**
 * One request the route refuses for a business reason rather than an I/O failure.
 * Carries the stable code the browser half translates.
 */
class Refusal extends Error {
  /**
   * @param {number} status - HTTP status to answer.
   * @param {string} code - stable machine code.
   * @param {string} message - diagnostic text for logs and unknown clients.
   */
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** The workspace root itself and paths outside it are refusals, not sentinels. */
const OUTSIDE_WORKSPACE = 'outside-workspace'
const ROOT_FORBIDDEN = 'root-forbidden'
/** A resolved parent stopped naming the same folder between check and mutation. */
const TARGET_CHANGED = 'target-changed'

/**
 * Write one JSON answer, never cached.
 * @param {object} res - node:http response.
 * @param {number} status - HTTP status.
 * @param {unknown} payload - JSON-serializable body.
 */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

/**
 * Write the structured failure shape the browser half reads.
 * @param {object} res - node:http response.
 * @param {number} status - HTTP status.
 * @param {string} code - stable machine code.
 * @param {string} message - diagnostic text.
 */
function sendError(res, status, code, message) {
  sendJson(res, status, { ok: false, error: { code, message } })
}

/**
 * Collect a bounded request body as UTF-8 text.
 * @param {object} req - node:http request.
 * @returns {Promise<string | null>} the body, or null past the ceiling (the body is drained first).
 */
async function readBoundedBody(req) {
  const chunks = []
  let bytes = 0
  let oversized = false
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > MAX_BODY_BYTES) {
      // Keep draining so the refusal can still be answered on this connection.
      oversized = true
      continue
    }
    chunks.push(chunk)
  }
  if (oversized) return null
  return Buffer.concat(chunks, bytes).toString('utf8')
}

/**
 * Resolve a path to its real (symlink-free) canonical form, without a Windows
 * extended-length prefix so later path operations stay absolute and comparable.
 * @param {string} path - existing path.
 * @returns {Promise<string>} the canonical absolute path.
 */
async function canonical(path) {
  const real = await realpath(path)
  if (!WINDOWS) return real
  if (real.startsWith('\\\\?\\UNC\\')) return `\\\\${real.slice(8)}`
  return real.startsWith('\\\\?\\') ? real.slice(4) : real
}

/**
 * Whether two path spellings name the same location.
 * @param {string} left - first path.
 * @param {string} right - second path.
 * @returns {boolean} true when both normalize to the same absolute path.
 */
function samePath(left, right) {
  const a = resolve(left)
  const b = resolve(right)
  return WINDOWS ? a.toLowerCase() === b.toLowerCase() : a === b
}

/**
 * Whether `candidate` equals `root` or lies below it.
 * @param {string} root - canonical-or-lexical parent path.
 * @param {string} candidate - path to test.
 * @returns {boolean} true when the candidate is inside the root.
 */
function within(root, candidate) {
  const rel = relative(root, candidate)
  return rel === ''
    || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`) && !rel.startsWith('../'))
}

/**
 * Whether a candidate lies inside the workspace, accepting either the lexical
 * Session directory or its real canonical form (the Session directory itself may
 * be reached through a symlink).
 * @param {string} rootInput - the Session's workspace directory as the client spells it.
 * @param {string} rootReal - its canonical form.
 * @param {string} candidate - path to test.
 * @returns {boolean} true when the path is inside the workspace.
 */
function insideWorkspace(rootInput, rootReal, candidate) {
  return within(rootInput, candidate) || within(rootReal, candidate)
}

/**
 * Read one path's metadata without following its final component.
 * @param {string} path - path to probe.
 * @returns {Promise<import('node:fs').Stats | undefined>} metadata, or undefined when absent.
 */
async function probe(path) {
  try {
    return await lstat(path)
  } catch (error) {
    if (error && error.code === 'ENOENT') return undefined
    throw error
  }
}

/**
 * Validate one new entry's name: a single path segment the Host can create.
 * The browser half mirrors these rules for immediate feedback; the Host stays
 * authoritative because it knows its own platform.
 * @param {unknown} raw - the requested name.
 * @returns {string | undefined} the trimmed name, or undefined when unusable.
 */
function validatedName(raw) {
  if (typeof raw !== 'string') return undefined
  const name = raw.trim()
  if (name === '' || name.length > 255) return undefined
  if (name === '.' || name === '..') return undefined
  // A name is one segment: separators would place the entry elsewhere.
  if (name.includes('/') || name.includes('\\') || name.includes('\0')) return undefined
  // Control characters are never a usable filename on the platforms DSH runs.
  if (/[\u0000-\u001f]/.test(name)) return undefined
  if (WINDOWS) {
    if (/[<>:"|?*]/.test(name)) return undefined
    // Windows strips trailing dots and spaces, which would make the created
    // name differ from the requested one.
    if (/[. ]$/.test(name)) return undefined
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(name)) return undefined
  }
  return name
}

/**
 * Classify a filesystem failure into the route's stable failure shape.
 * @param {unknown} error - rejection raised by a filesystem call.
 * @returns {{ status: number, code: string, message: string }} the HTTP answer to produce.
 */
function failureOf(error) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  switch (code) {
    case 'ENOENT':
      return { status: 404, code: 'not-found', message: 'The entry no longer exists.' }
    case 'EEXIST':
      return { status: 409, code: 'exists', message: 'An entry with that name already exists.' }
    case 'EACCES':
    case 'EPERM':
      return { status: 403, code: 'permission-denied', message: 'The Host refused to change this entry.' }
    case 'EINVAL':
    case 'ENAMETOOLONG':
      return { status: 400, code: 'invalid-name', message: 'The name is not valid on the Host filesystem.' }
    case 'ENOTDIR':
      return { status: 400, code: 'not-a-directory', message: 'A parent path is not a directory.' }
    case 'EISDIR':
      return { status: 409, code: 'is-directory', message: 'That path is a directory.' }
    case 'ENOTEMPTY':
    case 'EBUSY':
      return { status: 409, code: 'busy', message: 'The entry cannot be removed right now.' }
    case 'ENOSPC':
      return { status: 507, code: 'no-space', message: 'The Host has no space left.' }
    default:
      return { status: 500, code: 'io-error', message: 'The Host could not complete the operation.' }
  }
}

/**
 * Read the workspace directory a live Session works in: the projected working
 * directory when the Host has that service, else the Session header directory.
 * @param {object} ctx - Host context.
 * @param {object} session - live Session record.
 * @returns {string | undefined} an absolute directory, or undefined when unknown.
 */
function sessionRootOf(ctx, session) {
  let cwd
  try {
    const service = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined
    cwd = service && typeof service.get === 'function' ? service.get(session) : undefined
  } catch {
    // A working-directory read is best effort; the header remains authoritative.
  }
  if (typeof cwd !== 'string' || cwd === '') {
    const header = session && typeof session === 'object' ? session.header : undefined
    cwd = header && typeof header === 'object' && typeof header.cwd === 'string' ? header.cwd : undefined
  }
  return typeof cwd === 'string' && isAbsolute(cwd) ? cwd : undefined
}

/**
 * Create one file or directory, or remove one existing entry, inside a Session workspace.
 * @param {object} ctx - Host context.
 * @param {object} req - node:http request.
 * @param {object} res - node:http response.
 * @param {object | undefined} peer - the admitted Peer.
 */
async function handleMutation(ctx, req, res, peer) {
  // Destructive filesystem authority belongs to the local owner only.
  if (peer === undefined || peer === null || !peer.principal || peer.principal.kind !== 'owner') {
    sendError(res, 403, 'forbidden', 'owner access required')
    return
  }
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST')
    res.statusCode = 405
    res.end()
    return
  }
  const essence = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (essence !== 'application/json') {
    sendError(res, 415, 'unsupported-media-type', 'content-type must be application/json')
    return
  }
  let text
  try {
    text = await readBoundedBody(req)
  } catch {
    sendError(res, 400, 'bad-request', 'request body unreadable')
    return
  }
  if (text === null) {
    sendError(res, 413, 'payload-too-large', 'request body is too large')
    return
  }
  let body
  try {
    body = JSON.parse(text)
  } catch {
    sendError(res, 400, 'bad-request', 'request body must be JSON')
    return
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    sendError(res, 400, 'bad-request', 'request body must be a JSON object')
    return
  }
  const { action, sessionId, path, name } = body
  if (typeof action !== 'string' || !ACTIONS.has(action)) {
    sendError(res, 400, 'bad-request', 'action must be create-file, create-directory or delete')
    return
  }
  if (typeof sessionId !== 'string' || sessionId === '') {
    sendError(res, 400, 'bad-request', 'sessionId must be a non-empty string')
    return
  }
  if (typeof path !== 'string' || path === '' || path.includes('\0')) {
    sendError(res, 400, 'bad-request', 'path must be a non-empty string')
    return
  }
  const entryName = action === 'delete' ? undefined : validatedName(name)
  if (action !== 'delete' && entryName === undefined) {
    sendError(res, 400, 'invalid-name', 'name must be one valid path segment')
    return
  }
  const session = ctx.sessions.get(sessionId)
  if (session === undefined) {
    sendError(res, 409, 'session-inactive', 'The Session is not active on this Host.')
    return
  }
  const rootInput = sessionRootOf(ctx, session)
  if (rootInput === undefined) {
    sendError(res, 409, 'session-inactive', 'The Session has no workspace directory.')
    return
  }
  let rootReal
  try {
    rootReal = await canonical(rootInput)
  } catch (error) {
    const failure = error && error.code === 'ENOENT'
      ? { status: 404, code: 'not-found', message: 'The workspace directory no longer exists.' }
      : failureOf(error)
    sendError(res, failure.status, failure.code, failure.message)
    return
  }
  const requested = resolve(rootInput, path)
  try {
    if (action === 'delete') {
      if (samePath(requested, rootInput) || samePath(requested, rootReal)) {
        throw new Refusal(403, ROOT_FORBIDDEN, 'The workspace root cannot be removed.')
      }
      if (!insideWorkspace(rootInput, rootReal, requested)) {
        throw new Refusal(403, OUTSIDE_WORKSPACE, 'The path is outside the workspace.')
      }
      const parent = await canonical(dirname(requested))
      if (!within(rootReal, parent)) {
        throw new Refusal(403, OUTSIDE_WORKSPACE, 'The path is outside the workspace.')
      }
      const entryName = basename(requested)
      const info = await probe(join(parent, entryName))
      if (info === undefined) {
        sendError(res, 404, 'not-found', 'The entry no longer exists.')
        return
      }
      // Narrow the replace-a-parent race: re-resolve the parent immediately
      // before the mutation and refuse when it now points somewhere else.
      const parentNow = await canonical(dirname(requested))
      if (!samePath(parentNow, parent)) {
        throw new Refusal(409, TARGET_CHANGED, 'The target folder changed while the request was in flight.')
      }
      const target = join(parentNow, entryName)
      if (samePath(target, rootInput) || samePath(target, rootReal)) {
        throw new Refusal(403, ROOT_FORBIDDEN, 'The workspace root cannot be removed.')
      }
      // A symlink is removed as a link; a real directory is removed with its contents.
      await rm(target, { recursive: info.isDirectory(), force: false })
      sendJson(res, 200, { ok: true })
      return
    }
    const directory = await canonical(requested)
    if (!within(rootReal, directory)) {
      throw new Refusal(403, OUTSIDE_WORKSPACE, 'The folder is outside the workspace.')
    }
    const info = await probe(directory)
    if (info === undefined) {
      sendError(res, 404, 'not-found', 'The folder no longer exists.')
      return
    }
    if (!info.isDirectory()) {
      sendError(res, 400, 'not-a-directory', 'The target is not a folder.')
      return
    }
    const directoryNow = await canonical(requested)
    if (!samePath(directoryNow, directory)) {
      throw new Refusal(409, TARGET_CHANGED, 'The target folder changed while the request was in flight.')
    }
    const target = join(directoryNow, entryName)
    if (await probe(target) !== undefined) {
      sendError(res, 409, 'exists', 'An entry with that name already exists.')
      return
    }
    if (action === 'create-directory') {
      await mkdir(target)
    } else {
      // 'wx' fails when the entry appeared between the probe and the open.
      const handle = await open(target, 'wx')
      await handle.close()
    }
    sendJson(res, 200, { ok: true })
  } catch (error) {
    if (error instanceof Refusal) {
      sendError(res, error.status, error.code, error.message)
      return
    }
    const failure = failureOf(error)
    console.warn('[workspace-files-actions]', error)
    sendError(res, failure.status, failure.code, failure.message)
  }
}

/**
 * Register the mutation route for this Host's Web server.
 * @param {object} ctx - Host context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: ROUTE,
    handler: (req, res, peer) => handleMutation(ctx, req, res, peer),
  }), 'workspace-files-actions: mutation route')
}
