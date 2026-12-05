/**
 * Tests for the Host half: route registration, owner admission, and the
 * workspace-confined create/delete behavior. These run against a fake Cordis
 * context, so they exercise the same handler the running Host registers.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { test } from 'node:test'
import { apply } from '../index.js'

const ROUTE = '/workspace-files-actions/mutate'
const OWNER = { principal: { kind: 'owner' } }
const REMOTE = { principal: { kind: 'remote' } }

/**
 * Build one Host harness around a temporary workspace.
 * @param {string} cwd - workspace directory absolute path.
 * @param {{ workingDirectory?: boolean, workingDirectoryPath?: string, session?: boolean }} [options] - extra service controls.
 */
function harness(cwd, options = {}) {
  const session = { id: 'session-1', header: { cwd } }
  const routes = new Map()
  const disposers = []
  const ctx = {
    effect(callback) {
      const disposer = callback()
      if (typeof disposer === 'function') disposers.push(disposer)
      return typeof disposer === 'function' ? disposer : () => {}
    },
    get(name) {
      if (name !== 'workingDirectory' || options.workingDirectory === false) return undefined
      return { get: value => options.workingDirectoryPath ?? value.header.cwd }
    },
    sessions: {
      get(id) {
        return options.session === false || id !== session.id ? undefined : session
      },
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
  }
  apply(ctx)
  return {
    route: routes.get(ROUTE),
    routes,
    dispose() {
      for (const disposer of disposers.splice(0)) disposer()
    },
  }
}

/** One node:http-shaped request carrying a JSON body. */
function request(body, overrides = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const payload = overrides.text ?? text
  const req = {
    method: overrides.method ?? 'POST',
    headers: overrides.headers ?? { 'content-type': 'application/json' },
    resume() {},
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(payload, 'utf8')
    },
  }
  return req
}

/** One node:http-shaped response capturing status, headers, and body. */
function response() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    ended: false,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
    end(chunk) {
      if (chunk !== undefined) this.body += chunk
      this.ended = true
    },
  }
}

/**
 * Invoke the registered route.
 * @returns {Promise<{ status: number, json: any, headers: Record<string, string> }>}
 */
async function invoke(route, body, options = {}) {
  const res = response()
  const peer = Object.prototype.hasOwnProperty.call(options, 'peer') ? options.peer : OWNER
  const overrides = { ...options }
  delete overrides.peer
  await route.handler(request(body, overrides), res, peer)
  return {
    status: res.statusCode,
    headers: res.headers,
    json: res.body === '' ? null : JSON.parse(res.body),
  }
}

/** One workspace with a temporary root directory. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wfa-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('registers exactly one owner-only exact route', t => {
  const root = workspace(t)
  const { route, routes } = harness(root)
  assert.equal(routes.size, 1)
  assert.equal(route.kind, 'exact')
  assert.equal(route.auth, 'required')
})

test('rejects a non-owner peer', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const result = await invoke(route, { action: 'delete', sessionId: 'session-1', path: join(root, 'x') }, { peer: REMOTE })
  assert.equal(result.status, 403)
  assert.equal(result.json.error.code, 'forbidden')
})

test('rejects unsupported methods and media types', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const wrongMethod = await invoke(route, { action: 'delete', sessionId: 'session-1', path: root }, { method: 'GET' })
  assert.equal(wrongMethod.status, 405)
  assert.equal(wrongMethod.headers.allow, 'POST')
  const wrongType = await invoke(route, {}, { headers: { 'content-type': 'text/plain' } })
  assert.equal(wrongType.status, 415)
})

test('creates a file with an empty body', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const result = await invoke(route, { action: 'create-file', sessionId: 'session-1', path: root, name: 'notes.md' })
  assert.equal(result.status, 200)
  assert.deepEqual(result.json, { ok: true })
  assert.equal(readFileSync(join(root, 'notes.md'), 'utf8'), '')
})

test('creates a folder and then an entry inside it', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const folder = await invoke(route, { action: 'create-directory', sessionId: 'session-1', path: root, name: 'docs' })
  assert.equal(folder.status, 200)
  const nested = join(root, 'docs', 'readme.md')
  const file = await invoke(route, { action: 'create-file', sessionId: 'session-1', path: join(root, 'docs'), name: 'readme.md' })
  assert.equal(file.status, 200)
  assert.equal(readFileSync(nested, 'utf8'), '')
})

test('refuses a duplicate name', async t => {
  const root = workspace(t)
  writeFileSync(join(root, 'exists.txt'), 'x')
  const { route } = harness(root)
  const result = await invoke(route, { action: 'create-file', sessionId: 'session-1', path: root, name: 'exists.txt' })
  assert.equal(result.status, 409)
  assert.equal(result.json.error.code, 'exists')
})

test('refuses unusable names', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  for (const name of ['', '   ', '.', '..', 'a/b', 'a\\b', '../escape']) {
    const result = await invoke(route, { action: 'create-file', sessionId: 'session-1', path: root, name })
    assert.equal(result.status, 400, `name ${JSON.stringify(name)}`)
    assert.equal(result.json.error.code, 'invalid-name')
  }
})

test('deletes a workspace file', async t => {
  const root = workspace(t)
  writeFileSync(join(root, 'gone.txt'), 'x')
  const { route } = harness(root)
  const result = await invoke(route, { action: 'delete', sessionId: 'session-1', path: join(root, 'gone.txt') })
  assert.equal(result.status, 200)
  await assert.rejects(stat(join(root, 'gone.txt')))
})

test('deletes a folder with everything inside it', async t => {
  const root = workspace(t)
  mkdirSync(join(root, 'dir', 'nested'), { recursive: true })
  writeFileSync(join(root, 'dir', 'nested', 'a.txt'), 'x')
  const { route } = harness(root)
  const result = await invoke(route, { action: 'delete', sessionId: 'session-1', path: join(root, 'dir') })
  assert.equal(result.status, 200)
  await assert.rejects(stat(join(root, 'dir')))
})

test('refuses to delete the workspace root', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const result = await invoke(route, { action: 'delete', sessionId: 'session-1', path: root })
  assert.equal(result.status, 403)
  assert.equal(result.json.error.code, 'root-forbidden')
})

test('refuses paths outside the workspace', async t => {
  const root = workspace(t)
  const outside = workspace(t)
  writeFileSync(join(outside, 'keep.txt'), 'x')
  const { route } = harness(root)
  const absolute = await invoke(route, { action: 'delete', sessionId: 'session-1', path: join(outside, 'keep.txt') })
  assert.equal(absolute.status, 403)
  assert.equal(absolute.json.error.code, 'outside-workspace')
  const traversal = await invoke(route, { action: 'create-file', sessionId: 'session-1', path: root, name: '..' })
  assert.equal(traversal.status, 400)
})

test('refuses a missing session and a missing target', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const missingSession = await invoke(route, { action: 'create-file', sessionId: 'session-9', path: root, name: 'a.txt' })
  assert.equal(missingSession.status, 409)
  assert.equal(missingSession.json.error.code, 'session-inactive')
  const missingTarget = await invoke(route, { action: 'delete', sessionId: 'session-1', path: join(root, 'never.txt') })
  assert.equal(missingTarget.status, 404)
  assert.equal(missingTarget.json.error.code, 'not-found')
})

test('falls back to the Session header directory', async t => {
  const root = workspace(t)
  const { route } = harness(root, { workingDirectory: false })
  const result = await invoke(route, { action: 'create-directory', sessionId: 'session-1', path: root, name: 'from-header' })
  assert.equal(result.status, 200)
})

test('refuses an inactive session with no directory', async t => {
  const root = workspace(t)
  const { route } = harness(root, { session: false })
  const result = await invoke(route, { action: 'create-file', sessionId: 'session-1', path: root, name: 'a.txt' })
  assert.equal(result.status, 409)
  assert.equal(result.json.error.code, 'session-inactive')
})

test('rejects malformed and oversized bodies', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const malformed = await invoke(route, '{not json')
  assert.equal(malformed.status, 400)
  const huge = await invoke(route, { action: 'create-file', sessionId: 'session-1', path: root, name: 'a'.repeat(70 * 1024) })
  assert.equal(huge.status, 413)
})

test('a symlinked directory escaping the workspace cannot be entered', async t => {
  const root = workspace(t)
  const outside = workspace(t)
  writeFileSync(join(outside, 'keep.txt'), 'x')
  const link = join(root, 'escape')
  try {
    symlinkSync(outside, link, 'junction')
  } catch (_error) {
    t.skip('links are not available on this Host')
    return
  }
  const { route } = harness(root)
  const created = await invoke(route, { action: 'create-file', sessionId: 'session-1', path: link, name: 'escaped.txt' })
  assert.equal(created.status, 403)
  assert.equal(created.json.error.code, 'outside-workspace')
  const deleted = await invoke(route, { action: 'delete', sessionId: 'session-1', path: join(link, 'keep.txt') })
  assert.equal(deleted.status, 403)
  assert.equal(deleted.json.error.code, 'outside-workspace')
  assert.equal(readFileSync(join(outside, 'keep.txt'), 'utf8'), 'x')
})

test('deleting a directory link removes the link, not its target', async t => {
  const root = workspace(t)
  const outside = workspace(t)
  writeFileSync(join(outside, 'keep.txt'), 'x')
  const link = join(root, 'link')
  try {
    symlinkSync(outside, link, 'junction')
  } catch (_error) {
    t.skip('links are not available on this Host')
    return
  }
  const { route } = harness(root)
  const result = await invoke(route, { action: 'delete', sessionId: 'session-1', path: link })
  assert.equal(result.status, 200)
  assert.equal(readFileSync(join(outside, 'keep.txt'), 'utf8'), 'x')
  await assert.rejects(stat(link))
})

test('refuses to delete the workspace root in any spelling', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const spellings = [root, root + sep, join(root, '.'), join(root, 'nested', '..')]
  if (process.platform === 'win32') spellings.push(root.toUpperCase())
  for (const spelling of spellings) {
    const result = await invoke(route, { action: 'delete', sessionId: 'session-1', path: spelling })
    assert.equal(result.status, 403, spelling)
    assert.equal(result.json.error.code, 'root-forbidden', spelling)
  }
  assert.ok((await stat(root)).isDirectory())
})

test('refuses to delete the real root when the Session directory is a link', async t => {
  const root = workspace(t)
  const link = join(workspace(t), 'workspace-link')
  try {
    symlinkSync(root, link, 'junction')
  } catch (_error) {
    t.skip('links are not available on this Host')
    return
  }
  const { route } = harness(link)
  const throughLink = await invoke(route, { action: 'delete', sessionId: 'session-1', path: link })
  assert.equal(throughLink.status, 403)
  assert.equal(throughLink.json.error.code, 'root-forbidden')
  const real = await invoke(route, { action: 'delete', sessionId: 'session-1', path: root })
  assert.equal(real.status, 403)
  assert.equal(real.json.error.code, 'root-forbidden')
  assert.ok((await stat(root)).isDirectory())
})

test('refuses a request without an admitted peer', async t => {
  const root = workspace(t)
  const { route } = harness(root)
  const result = await invoke(route, { action: 'delete', sessionId: 'session-1', path: root }, { peer: undefined })
  assert.equal(result.status, 403)
  assert.equal(result.json.error.code, 'forbidden')
})

test('the working-directory service outranks the Session header directory', async t => {
  const header = workspace(t)
  const other = workspace(t)
  const { route } = harness(header, { workingDirectoryPath: other })
  const created = await invoke(route, { action: 'create-directory', sessionId: 'session-1', path: other, name: 'here' })
  assert.equal(created.status, 200)
  assert.ok((await stat(join(other, 'here'))).isDirectory())
  const refused = await invoke(route, { action: 'create-directory', sessionId: 'session-1', path: header, name: 'there' })
  assert.equal(refused.status, 403)
  assert.equal(refused.json.error.code, 'outside-workspace')
})

test('unloading the plugin unregisters the route', t => {
  const root = workspace(t)
  const host = harness(root)
  assert.ok(host.routes.has(ROUTE))
  host.dispose()
  assert.equal(host.routes.size, 0)
})
