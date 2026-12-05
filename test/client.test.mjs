/**
 * Tests for the browser half: the bundle registers as the expected module,
 * contributes both context-menu families with workspace-scoped actions, opens
 * the dialogs, and posts the mutation envelope the Host route expects.
 *
 * The DSH browser runtime is unavailable in Node, so this harness evaluates
 * `client.js` against small fakes for the module loader, React, the locale and
 * slot services, and fetch. Registration and dialog wiring are exercised for
 * real; only React rendering itself is faked.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const CLIENT_SOURCE = readFileSync(join(HERE, '..', 'client.js'), 'utf8')
const CWD = 'C:\\Users\\tester\\project'

/** Minimal React surface the overlay component uses during one render. */
function createFakeReact() {
  let hookCursor = 0
  const states = []
  const refs = []
  const effects = []
  function createElement(type, props, ...children) {
    const next = { ...(props ?? {}) }
    if (children.length === 1) next.children = children[0]
    else if (children.length > 1) next.children = children
    return { type, props: next }
  }
  function useState(initial) {
    const index = hookCursor++
    if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
    const setValue = value => {
      states[index] = typeof value === 'function' ? value(states[index]) : value
    }
    return [states[index], setValue]
  }
  function useEffect(callback) {
    const cleanup = callback()
    if (typeof cleanup === 'function') effects.push(cleanup)
  }
  function useRef(initial) {
    const index = hookCursor++
    if (!(index in refs)) refs[index] = { current: initial }
    return refs[index]
  }
  return {
    createElement,
    useState,
    useEffect,
    useRef,
    /** Reset the hook cursor before one component invocation. */
    beginRender() {
      hookCursor = 0
      states.length = 0
      refs.length = 0
      for (const cleanup of effects.splice(0)) {
        try {
          cleanup()
        } catch (_error) {
          /* cleanup is best effort */
        }
      }
    },
  }
}

/** Depth-first search of a fake element tree. */
function findElement(node, predicate) {
  if (node === null || node === undefined || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate)
      if (found) return found
    }
    return null
  }
  if (predicate(node)) return node
  return findElement(node.props?.children, predicate)
}

/** Minimal HTMLElement stand-in for the browser global the dialogs reference. */
class FakeHTMLElement {}

/** Minimal Element stand-in plus a tiny selector matcher for the blank-area probe. */
class FakeElement {
  constructor(tag, attrs = {}, parent = null) {
    this.tag = tag
    this.attrs = attrs
    this.parent = parent
    this.children = []
  }

  append(child) {
    child.parent = this
    this.children.push(child)
    return child
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null
  }

  closest(selector) {
    const selectors = selector.split(',').map(part => part.trim()).filter(Boolean)
    for (let node = this; node; node = node.parent) {
      if (selectors.some(part => matchesSelector(node, part))) return node
    }
    return null
  }
}

/** Match the handful of simple selectors the blank-area probe uses. */
function matchesSelector(node, selector) {
  if (selector.startsWith('[')) {
    const match = /^\[([^\]="]+)(?:="([^"]*)")?\]$/.exec(selector)
    if (!match) return false
    const [, name, value] = match
    if (!Object.prototype.hasOwnProperty.call(node.attrs, name)) return false
    return value === undefined || String(node.attrs[name]) === value
  }
  return node.tag === selector
}

/** Build the shipped panel's DOM shape: navigator > body > list of rows. */
function blankTree(root = CWD) {
  const navigator = new FakeElement('aside', { 'data-files-navigator': 'pane-1', 'data-files-root': root })
  const body = navigator.append(new FakeElement('div', { 'data-files-body': '' }))
  const level = body.append(new FakeElement('ul'))
  return { navigator, body, level }
}

/** Dispatch one captured contextmenu event. */
function dispatchContextMenu(harness, target, point = { x: 12, y: 34 }) {
  const listeners = harness.state.documentListeners.contextmenu ?? []
  assert.ok(listeners.length > 0, 'a blank-area contextmenu listener is installed')
  const event = {
    target,
    clientX: point.x,
    clientY: point.y,
    defaultPrevented: false,
    stopped: false,
    preventDefault() { this.defaultPrevented = true },
    stopPropagation() { this.stopped = true },
  }
  for (const listener of listeners) listener(event)
  return event
}

/** Build the service fakes, evaluate the bundle, and apply it. */
function loadPlugin() {
  let moduleId
  let factory
  const windowFake = {
    __ModuleLoader__: {
      load(definition) {
        moduleId = definition.id
        factory = definition.factory
      },
    },
    addEventListener() {},
    removeEventListener() {},
  }
  const state = {
    localeNs: undefined,
    dictionaries: undefined,
    menus: [],
    slots: [],
    slotInjects: [],
    notifications: [],
    fetches: [],
    opened: [],
    documentListeners: {},
    liveCwd: undefined,
    response: { ok: true, status: 200, json: async () => ({ ok: true }) },
  }
  const documentFake = {
    activeElement: null,
    addEventListener(type, listener) {
      if (!state.documentListeners[type]) state.documentListeners[type] = []
      state.documentListeners[type].push(listener)
    },
    removeEventListener(type, listener) {
      const list = state.documentListeners[type]
      if (!list) return
      const at = list.indexOf(listener)
      if (at !== -1) list.splice(at, 1)
    },
  }
  const fetchFake = async (url, init) => {
    state.fetches.push({ url, init })
    return await state.response
  }
  const navigatorFake = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
  const react = createFakeReact()
  // Evaluate the bundle as the page would: it registers its factory, then the
  // boot shell calls that factory with the platform module table.
  // eslint-disable-next-line no-new-func
  new Function(
    'window', 'navigator', 'document', 'fetch', 'setTimeout', 'clearTimeout', 'HTMLElement', 'Element', CLIENT_SOURCE,
  )(
    windowFake,
    navigatorFake,
    documentFake,
    fetchFake,
    setTimeout,
    clearTimeout,
    FakeHTMLElement,
    FakeElement,
  )
  assert.equal(moduleId, 'dsh-workspace-files-actions', 'the bundle registers under the package name')
  const plugin = factory(name => {
    if (name === 'react') return react
    throw new Error(`unexpected module request: ${name}`)
  })
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'contextMenus'])

  const localeService = {
    active: 'zh',
    dicts: {},
    translate(key, params) {
      const dict = this.dicts[this.active] ?? {}
      const fallback = this.dicts.en ?? {}
      const template = dict[key] ?? fallback[key] ?? key
      if (!params) return template
      return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
    },
    register(ns, dicts) {
      state.localeNs = ns
      state.dictionaries = dicts
      this.dicts = dicts
      return () => {}
    },
    bind() {
      return (key, params) => localeService.translate(key, params)
    },
    subscribe() {
      return () => {}
    },
  }
  const slotsService = {
    inject(key, callback) {
      state.slotInjects.push(key)
      const result = callback()
      if (result && typeof result.next === 'function') {
        let step = result.next()
        while (!step.done) step = result.next()
      }
      return () => {}
    },
    register(options, component) {
      state.slots.push({ options, component })
      return () => {}
    },
  }
  const contextMenusService = {
    register(contribution) {
      state.menus.push(contribution)
      return () => {}
    },
    notify(text, success) {
      state.notifications.push({ text, success })
    },
    open(target, point) {
      state.opened.push({ target, point })
    },
  }
  const sessionsService = {
    binding(sessionId) {
      if (sessionId !== 'session-1' || state.liveCwd === undefined) return undefined
      return {
        session: {
          projections: {
            faceOf: key => (key === 'workingDirectory' ? { getSnapshot: () => state.liveCwd } : undefined),
          },
        },
      }
    },
    list: {
      getSnapshot: () => ({
        projectionsBySession: {},
        byId: { 'session-1': { cwd: CWD } },
      }),
    },
  }
  const services = {
    locale: localeService,
    slots: slotsService,
    contextMenus: contextMenusService,
    sessions: sessionsService,
  }
  const ctx = {
    ...services,
    effect(callback) {
      const disposer = callback()
      return typeof disposer === 'function' ? disposer : () => {}
    },
    get(name) {
      return services[name]
    },
  }
  plugin.apply(ctx)
  return { state, react }
}

/** Render the registered overlay component and return the pending dialog element. */
function renderOverlay(harness) {
  const overlay = harness.state.slots.find(entry => entry.options.name === 'shell.overlay')
  assert.ok(overlay, 'the dialog host is registered into shell.overlay')
  harness.react.beginRender()
  const tree = overlay.component()
  if (tree === null) return { tree, dialog: null }
  const dialog = findElement(tree, element => typeof element.props?.onClose === 'function' && element.props?.title !== undefined)
  return { tree, dialog }
}

/** Resolve the captured action of one menu. */
function findAction(harness, target, id, predicate) {
  const menu = harness.state.menus.find(entry => entry.target === target)
  const actions = menu.resolve(predicate)
  return actions.find(action => action.id === id)
}

test('registers its locale, menus, icons, and the dialog host', () => {
  const harness = loadPlugin()
  const { state } = harness
  assert.equal(state.localeNs, 'workspaceFilesActions')
  assert.deepEqual(Object.keys(state.dictionaries).sort(), ['en', 'zh'])
  assert.deepEqual(Object.keys(state.dictionaries.en).sort(), Object.keys(state.dictionaries.zh).sort())
  assert.deepEqual(state.slotInjects.sort(), ['contextMenu.icon', 'shell.overlay'])
  const iconKeys = state.slots
    .filter(entry => entry.options.name === 'contextMenu.icon')
    .map(entry => entry.options.key)
    .sort()
  assert.deepEqual(iconKeys, [
    'workspace-files-actions.delete',
    'workspace-files-actions.new',
    'workspace-files-actions.new-file',
    'workspace-files-actions.new-folder',
  ])
  const overlay = state.slots.find(entry => entry.options.name === 'shell.overlay')
  assert.equal(overlay.options.id, 'workspace-files-actions.dialog')
  assert.deepEqual(state.menus.map(menu => menu.target).sort(), ['directory', 'file'])
  assert.deepEqual(state.menus.map(menu => menu.order), [300, 300])
  assert.equal((state.documentListeners.contextmenu ?? []).length, 1)
})

test('the file menu stays on pane-bound tree rows inside the workspace', () => {
  const harness = loadPlugin()
  const { state } = harness
  const menu = state.menus.find(entry => entry.target === 'file')
  const inside = menu.resolve({ sessionId: 'session-1', path: CWD + '\\notes.md', paneId: 'pane-1' })
  assert.deepEqual(inside.map(action => action.id), ['new', 'delete'])
  assert.equal(inside[1].label, '删除文件')
  assert.equal(inside[1].danger, true)
  assert.equal(inside[1].separatorBefore, true)
  // Conversation, tool, and delivery chips bind the same target family without a pane id.
  assert.deepEqual(menu.resolve({ sessionId: 'session-1', path: CWD + '\\notes.md' }), [])
  assert.deepEqual(menu.resolve({ sessionId: 'session-1', path: 'C:\\Windows\\win.ini', paneId: 'pane-1' }), [])
  assert.deepEqual(menu.resolve({ sessionId: '', path: CWD, paneId: 'pane-1' }), [])
})

test('directory menu offers New with two entries, plus deletion off the root', () => {
  const harness = loadPlugin()
  const menu = harness.state.menus.find(entry => entry.target === 'directory')
  const inside = menu.resolve({ sessionId: 'session-1', path: CWD + '\\docs' })
  assert.equal(inside.length, 2)
  assert.equal(inside[0].id, 'new')
  assert.equal(inside[0].label, '新建')
  assert.deepEqual(inside[0].children.map(child => child.id), ['new-file', 'new-folder'])
  assert.deepEqual(inside[0].children.map(child => child.label), ['新建文件', '新建文件夹'])
  assert.equal(inside[1].id, 'delete')
  assert.equal(inside[1].label, '删除文件夹')
  const root = menu.resolve({ sessionId: 'session-1', path: CWD })
  assert.deepEqual(root.map(action => action.id), ['new'])
  assert.deepEqual(menu.resolve({ sessionId: 'session-1', path: 'D:\\elsewhere' }), [])
})

test('the live working directory outranks the list snapshot', () => {
  const harness = loadPlugin()
  const live = 'C:\\Users\\tester\\live'
  harness.state.liveCwd = live
  const menu = harness.state.menus.find(entry => entry.target === 'file')
  assert.deepEqual(
    menu.resolve({ sessionId: 'session-1', path: live + '\\a.txt', paneId: 'pane-1' }).map(action => action.id),
    ['new', 'delete'],
  )
  assert.deepEqual(menu.resolve({ sessionId: 'session-1', path: CWD + '\\a.txt', paneId: 'pane-1' }), [])
  const directory = harness.state.menus.find(entry => entry.target === 'directory')
  assert.deepEqual(directory.resolve({ sessionId: 'session-1', path: live }).map(action => action.id), ['new'])
})

test('creating a file posts the Host envelope, then closes and reports success', async () => {
  const harness = loadPlugin()
  const { state } = harness
  const action = findAction(harness, 'directory', 'new', { sessionId: 'session-1', path: CWD + '\\docs' })
  action.children[0].run()
  const rendered = renderOverlay(harness)
  assert.ok(rendered.dialog, 'a dialog is pending')
  assert.equal(rendered.dialog.props.title, '新建文件')
  assert.equal(rendered.dialog.props.path, 'docs')
  assert.equal(rendered.dialog.props.validateName('ok.txt'), null)
  assert.equal(rendered.dialog.props.validateName('a/b'), '名称不能包含「/」或「\\」。')
  await rendered.dialog.props.onSubmit('notes.md')
  assert.equal(state.fetches.length, 1)
  const { url, init } = state.fetches[0]
  assert.equal(url, 'workspace-files-actions/mutate')
  assert.equal(init.method, 'POST')
  assert.equal(init.credentials, 'same-origin')
  assert.equal(init.headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(init.body), {
    action: 'create-file',
    sessionId: 'session-1',
    path: CWD + '\\docs',
    name: 'notes.md',
  })
  assert.deepEqual(state.notifications, [{ text: '已创建 notes.md', success: true }])
  assert.equal(renderOverlay(harness).tree, null, 'the dialog closes after success')
})

test('creating in the workspace root shows the root as the location', () => {
  const harness = loadPlugin()
  findAction(harness, 'directory', 'new', { sessionId: 'session-1', path: CWD }).children[1].run()
  const rendered = renderOverlay(harness)
  assert.equal(rendered.dialog.props.title, '新建文件夹')
  assert.equal(rendered.dialog.props.path, '.')
})

test('creating a folder posts create-directory', async () => {
  const harness = loadPlugin()
  const { state } = harness
  findAction(harness, 'directory', 'new', { sessionId: 'session-1', path: CWD }).children[1].run()
  const rendered = renderOverlay(harness)
  await rendered.dialog.props.onSubmit('assets')
  assert.equal(JSON.parse(state.fetches[0].init.body).action, 'create-directory')
})

test('deleting a folder posts the target path and reports success', async () => {
  const harness = loadPlugin()
  const { state } = harness
  findAction(harness, 'directory', 'delete', { sessionId: 'session-1', path: CWD + '\\docs' }).run()
  const rendered = renderOverlay(harness)
  assert.equal(rendered.dialog.props.title, '删除文件夹')
  assert.equal(rendered.dialog.props.path, 'docs')
  assert.match(rendered.dialog.props.description, /docs/)
  await rendered.dialog.props.onSubmit()
  assert.deepEqual(JSON.parse(state.fetches[0].init.body), {
    action: 'delete',
    sessionId: 'session-1',
    path: CWD + '\\docs',
  })
  assert.deepEqual(state.notifications, [{ text: '已删除 docs', success: true }])
})

test('deleting a file posts the file path', async () => {
  const harness = loadPlugin()
  const { state } = harness
  findAction(harness, 'file', 'delete', { sessionId: 'session-1', path: CWD + '\\notes.md', paneId: 'pane-1' }).run()
  const rendered = renderOverlay(harness)
  assert.equal(rendered.dialog.props.title, '删除文件')
  assert.equal(rendered.dialog.props.path, 'notes.md')
  await rendered.dialog.props.onSubmit()
  assert.deepEqual(JSON.parse(state.fetches[0].init.body), {
    action: 'delete',
    sessionId: 'session-1',
    path: CWD + '\\notes.md',
  })
})

test('creating from a file row targets that file’s folder', async () => {
  const harness = loadPlugin()
  const { state } = harness
  const action = findAction(harness, 'file', 'new', {
    sessionId: 'session-1',
    path: CWD + '\\docs\\notes.md',
    paneId: 'pane-1',
  })
  action.children.find(child => child.id === 'new-file').run()
  const rendered = renderOverlay(harness)
  assert.equal(rendered.dialog.props.path, 'docs')
  await rendered.dialog.props.onSubmit('readme.md')
  assert.equal(JSON.parse(state.fetches[0].init.body).path, CWD + '\\docs')
})

test('a double submit posts exactly once', async () => {
  const harness = loadPlugin()
  const { state } = harness
  let release
  state.response = new Promise(resolve => { release = resolve })
  findAction(harness, 'directory', 'new', { sessionId: 'session-1', path: CWD }).children[0].run()
  const rendered = renderOverlay(harness)
  const first = rendered.dialog.props.onSubmit('notes.md')
  const second = rendered.dialog.props.onSubmit('notes.md')
  await second
  assert.equal(state.fetches.length, 1, 'the second submit never reaches the Host')
  release({ ok: true, status: 200, json: async () => ({ ok: true }) })
  await first
  assert.equal(state.fetches.length, 1)
  assert.equal(state.notifications.length, 1)
})

test('a rejected mutation rejects instead of reporting success', async () => {
  const harness = loadPlugin()
  const { state } = harness
  state.response = {
    ok: false,
    status: 409,
    json: async () => ({ ok: false, error: { code: 'exists', message: 'An entry with that name already exists.' } }),
  }
  findAction(harness, 'directory', 'new', { sessionId: 'session-1', path: CWD }).children[0].run()
  const rendered = renderOverlay(harness)
  await assert.rejects(rendered.dialog.props.onSubmit('notes.md'), error => {
    assert.equal(error.code, 'exists')
    return true
  })
  assert.equal(state.notifications.length, 0, 'a failure is not announced as success')
  assert.ok(renderOverlay(harness).dialog, 'the dialog stays open for the error')
})

test('an unreachable Host surfaces as a network failure', async () => {
  const harness = loadPlugin()
  const { state } = harness
  state.response = Promise.reject(new TypeError('fetch failed'))
  findAction(harness, 'file', 'delete', { sessionId: 'session-1', path: CWD + '\\notes.md', paneId: 'pane-1' }).run()
  const rendered = renderOverlay(harness)
  await assert.rejects(rendered.dialog.props.onSubmit(), error => {
    assert.equal(error.code, 'network')
    return true
  })
})

test('right-click on the blank area below the rows opens the root folder menu', () => {
  const harness = loadPlugin()
  const { level } = blankTree()
  const event = dispatchContextMenu(harness, level)
  assert.equal(event.defaultPrevented, true)
  assert.equal(event.stopped, true)
  assert.equal(harness.state.opened.length, 1)
  assert.deepEqual(harness.state.opened[0], {
    target: { kind: 'directory', value: { sessionId: 'session-1', path: CWD } },
    point: { x: 12, y: 34 },
  })
})

test('blank space inside an expanded folder opens that folder’s menu', () => {
  const harness = loadPlugin()
  const { level } = blankTree()
  const docs = level.append(new FakeElement('li', { 'data-files-entry': 'directory', 'data-files-path': CWD + '\\docs' }))
  const children = docs.append(new FakeElement('ul'))
  const emptyNote = children.append(new FakeElement('li', { 'data-files-row': 'empty' }))
  const event = dispatchContextMenu(harness, emptyNote)
  assert.equal(event.defaultPrevented, true)
  assert.equal(harness.state.opened.length, 1)
  assert.deepEqual(harness.state.opened[0].target, {
    kind: 'directory',
    value: { sessionId: 'session-1', path: CWD + '\\docs' },
  })
})

test('row buttons and unrelated elements keep their own behavior', () => {
  const harness = loadPlugin()
  const { level } = blankTree()
  const rowButton = level.append(new FakeElement('button'))
  const rowEvent = dispatchContextMenu(harness, rowButton)
  assert.equal(rowEvent.defaultPrevented, false)
  const outsideEvent = dispatchContextMenu(harness, new FakeElement('div'))
  assert.equal(outsideEvent.defaultPrevented, false)
  assert.equal(harness.state.opened.length, 0)
})

test('a blank area whose workspace root matches no Session opens nothing', () => {
  const harness = loadPlugin()
  const { level } = blankTree('D:\\other-workspace')
  const event = dispatchContextMenu(harness, level)
  assert.equal(event.defaultPrevented, false)
  assert.equal(harness.state.opened.length, 0)
})
