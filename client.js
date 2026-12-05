/**
 * Browser half of `dsh-workspace-files-actions`.
 *
 * Contributes 新建文件 / 新建文件夹 / 删除 to the shared context menu of the
 * Workspace Files panel (the `file` and `directory` target families the shipped
 * tree and its root path already bind), and renders the small modal dialogs the
 * actions open. Host work is a single authenticated same-origin POST to
 * `/workspace-files-actions/mutate`, implemented by `index.js` in this bundle.
 *
 * The plugin intentionally never touches the tree component itself: the shipped
 * watchers already refresh the panel when an entry appears or disappears.
 */
window.__ModuleLoader__.load({
  id: 'dsh-workspace-files-actions',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Locale namespace owned by this plugin. */
    const LOCALE_NS = 'workspaceFilesActions';
    /** Document-relative mutation route registered by the Host half. */
    const MUTATE_ROUTE = 'workspace-files-actions/mutate';
    /** Contribution ids within the shared context menu. */
    const MENU_FILE = 'workspace-files-actions.file';
    const MENU_DIRECTORY = 'workspace-files-actions.directory';
    /** Keyed glyphs the menu actions reference. */
    const ICON_NEW = 'workspace-files-actions.new';
    const ICON_NEW_FILE = 'workspace-files-actions.new-file';
    const ICON_NEW_FOLDER = 'workspace-files-actions.new-folder';
    const ICON_DELETE = 'workspace-files-actions.delete';
    /** True for a browser on Windows: only used to mirror Windows rules early. */
    const WINDOWS_UA = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

    /**
     * Copy for every message the plugin shows. Both baseline dictionaries keep
     * the same keys; `{name}`/`{path}`/`{message}` are interpolated by the seat.
     */
    const dictionaries = {
      en: {
        'menu.new': 'New',
        'menu.newFile': 'New file',
        'menu.newFolder': 'New folder',
        'menu.deleteFile': 'Delete file',
        'menu.deleteFolder': 'Delete folder',
        'create.title.file': 'New file',
        'create.title.folder': 'New folder',
        'create.location': 'Location',
        'create.field.file': 'File name',
        'create.field.folder': 'Folder name',
        'create.placeholder.file': 'e.g. notes.md',
        'create.placeholder.folder': 'e.g. docs',
        'create.confirm': 'Create',
        'create.busy': 'Creating…',
        'delete.title.file': 'Delete file',
        'delete.title.folder': 'Delete folder',
        'delete.description.file': 'Permanently delete “{name}”? This cannot be undone.',
        'delete.description.folder': 'Permanently delete the folder “{name}” and everything inside it? This cannot be undone.',
        'delete.busy': 'Deleting…',
        'action.delete': 'Delete',
        'common.cancel': 'Cancel',
        'common.close': 'Close',
        'notify.created': 'Created {name}',
        'notify.deleted': 'Deleted {name}',
        'error.separator': 'A name cannot contain “/” or “\\”.',        'error.chars': 'The name contains characters this system does not allow.',
        'error.reserved': 'That name is reserved by the system.',
        'error.tooLong': 'The name is too long.',
        'error.trailing': 'A name cannot end with a dot or a space.',
        'error.exists': 'An entry with that name already exists.',
        'error.notFound': 'The entry no longer exists. Reload the file list.',
        'error.outsideWorkspace': 'The target is outside this Session’s workspace.',
        'error.rootForbidden': 'The workspace root cannot be deleted.',
        'error.sessionInactive': 'The Session is not active on this Host.',
        'error.permissionDenied': 'The Host refused to change this entry.',
        'error.busy': 'The entry is busy and cannot be removed right now.',
        'error.notDirectory': 'The target is not a folder.',
        'error.noSpace': 'The Host has no disk space left.',
        'error.forbidden': 'This page is not allowed to perform that action.',
        'error.changed': 'The folder changed while the request was in flight. Try again.',
        'error.network': 'Could not reach the Host. Reload the page and try again.',
        'error.failed': 'The operation failed.',
        'error.failedWith': 'The operation failed: {message}',
      },
      zh: {
        'menu.new': '新建',
        'menu.newFile': '新建文件',
        'menu.newFolder': '新建文件夹',
        'menu.deleteFile': '删除文件',
        'menu.deleteFolder': '删除文件夹',
        'create.title.file': '新建文件',
        'create.title.folder': '新建文件夹',
        'create.location': '位置',
        'create.field.file': '文件名',
        'create.field.folder': '文件夹名',
        'create.placeholder.file': '例如 notes.md',
        'create.placeholder.folder': '例如 docs',
        'create.confirm': '创建',
        'create.busy': '正在创建…',
        'delete.title.file': '删除文件',
        'delete.title.folder': '删除文件夹',
        'delete.description.file': '确定要永久删除「{name}」吗？此操作无法撤销。',
        'delete.description.folder': '确定要永久删除文件夹「{name}」及其全部内容吗？此操作无法撤销。',
        'delete.busy': '正在删除…',
        'action.delete': '删除',
        'common.cancel': '取消',
        'common.close': '关闭',
        'notify.created': '已创建 {name}',
        'notify.deleted': '已删除 {name}',
        'error.separator': '名称不能包含「/」或「\\」。',
        'error.chars': '名称包含当前系统不允许的字符。',
        'error.reserved': '该名称是系统保留名称。',
        'error.tooLong': '名称过长。',
        'error.trailing': '名称不能以点或空格结尾。',
        'error.exists': '同名文件或文件夹已存在。',
        'error.notFound': '目标已不存在，请刷新文件列表。',
        'error.outsideWorkspace': '目标不在当前会话的工作区内。',
        'error.rootForbidden': '不能删除工作区根目录。',
        'error.sessionInactive': '当前会话未在此 Host 上激活。',
        'error.permissionDenied': '系统拒绝修改该条目。',
        'error.busy': '文件被占用，暂时无法删除。',
        'error.notDirectory': '目标不是文件夹。',
        'error.noSpace': 'Host 磁盘空间不足。',
        'error.forbidden': '当前页面没有执行该操作的权限。',
        'error.changed': '目标文件夹在操作过程中发生变化，请重试。',
        'error.network': '无法连接到 Host，请刷新页面后重试。',
        'error.failed': '操作失败。',
        'error.failedWith': '操作失败：{message}',
      },
    };

    /** Dialog and button chrome, using only theme tokens the host provides. */
    const CSS = `
.wfa-overlay-host { display: contents; }
.wfa-modal-root {
  pointer-events: auto;
  z-index: 1000;
  padding: max(24px, var(--dsh-frame-overlay-top, 24px)) 24px;
  justify-content: center;
  align-items: center;
  display: flex;
  position: fixed;
  inset: 0;
}
.wfa-modal-mask { inset: var(--dsh-frame-chrome-top, 0px) 0 0; backdrop-filter: var(--dsw-mask-blur); position: absolute; }
.wfa-modal-mask:after {
  content: "";
  background: var(--dsw-alias-bg-mask-1);
  animation: wfa-modal-enter var(--ds-transition-duration, 0.16s) var(--ds-ease-in-out, ease);
  position: absolute;
  inset: 0;
}
.wfa-modal-dialog {
  box-sizing: border-box;
  z-index: 1;
  border-radius: var(--dsw-radius-panel, 28px);
  background: var(--dsw-alias-bg-layer-2);
  width: min(400px, 100%);
  max-height: calc(100vh - 96px);
  box-shadow: var(--dsw-elevation-prominent);
  animation: wfa-modal-enter var(--ds-transition-duration, 0.16s) var(--ds-ease-in-out, ease);
  border: 0;
  flex-direction: column;
  gap: 18px;
  padding: 0 0 20px;
  display: flex;
  position: relative;
  overflow: hidden;
}
@keyframes wfa-modal-enter { 0% { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .wfa-modal-mask:after,
  .wfa-modal-dialog { animation: none; }
}
.wfa-modal-dialog:focus { outline: none; }
.wfa-modal-content { flex-direction: column; width: 100%; display: flex; }
.wfa-modal-header { justify-content: space-between; align-items: center; gap: 8px; padding: 20px 20px 10px; display: flex; }
.wfa-modal-title { color: var(--dsw-alias-label-primary); margin: 0; font-size: 16px; font-weight: 500; line-height: 24px; }
.wfa-modal-close {
  border-radius: var(--dsw-radius-sm, 8px);
  cursor: pointer;
  width: 28px;
  height: 28px;
  color: var(--dsw-alias-label-secondary);
  background: 0 0;
  border: none;
  flex: none;
  justify-content: center;
  align-items: center;
  padding: 0;
  display: inline-flex;
}
.wfa-modal-close:disabled { cursor: not-allowed; opacity: 0.4; }
@media (hover: hover) {
  .wfa-modal-close:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.wfa-modal-body { flex-direction: column; min-width: 0; padding: 0 20px; gap: 10px; display: flex; }
.wfa-modal-text { color: var(--dsw-alias-label-secondary); margin: 0; font-size: 13px; line-height: 20px; word-break: break-word; }
.wfa-modal-path {
  box-sizing: border-box;
  margin: 0;
  padding: 6px 10px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
  font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
  direction: rtl;
}
.wfa-modal-path > bdi { direction: ltr; }
.wfa-modal-root[data-busy='true'] .wfa-modal-mask { cursor: default; }
.wfa-field {
  box-sizing: border-box;
  width: 100%;
  height: 40px;
  padding: 7px 12px;
  border: 0.5px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2));
  border-radius: var(--dsw-radius-lg, 16px);
  outline: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  line-height: 22px;
}
.wfa-field::placeholder { color: var(--dsw-alias-label-tertiary); }
.wfa-field:disabled { color: var(--dsw-alias-label-dimmed, var(--dsw-alias-label-tertiary)); }
.wfa-field:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary));
  outline-offset: 1px;
}
.wfa-error { color: var(--dsw-alias-state-error-primary); margin: 0; font-size: 12px; line-height: 18px; }
.wfa-status { color: var(--dsw-alias-label-secondary); margin: 0; font-size: 12px; line-height: 18px; }
.wfa-modal-footer { justify-content: flex-end; align-items: center; gap: 8px; padding: 4px 20px 0; display: flex; }
.wfa-btn {
  box-sizing: border-box;
  border-radius: var(--dsw-radius-md, 12px);
  cursor: pointer;
  color: var(--dsw-alias-label-primary);
  background: 0 0;
  border: none;
  justify-content: center;
  align-items: center;
  gap: 4px;
  padding: 0 14px;
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  display: inline-flex;
  height: 36px;
}
.wfa-btn:disabled { cursor: not-allowed; opacity: 0.4; }
.wfa-btn--primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
@media (hover: hover) {
  .wfa-btn--primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
}
.wfa-btn--outline {
  box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsh-button-outline-color, var(--dsw-alias-border-l3));
  background: 0 0;
  border: 0.5px solid transparent;
}
@media (hover: hover) {
  .wfa-btn--outline:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
}
.wfa-btn--danger:not(:disabled) { color: var(--dsw-alias-state-error-primary); }
`;

    // ---------------------------------------------------------------- services

    /**
     * Read one client service without failing when the composition lacks it.
     * @param {object} ctx - plugin context.
     * @param {string} name - service key.
     * @returns {object | undefined} the service, when present.
     */
    function serviceOf(ctx, name) {
      try {
        if (typeof ctx.get === 'function') {
          const found = ctx.get(name);
          if (found !== undefined) return found;
        }
      } catch (_error) {
        /* fall through to the direct property */
      }
      try {
        return ctx[name];
      } catch (_error) {
        return undefined;
      }
    }

    // ------------------------------------------------------------------ stores

    /**
     * One synchronous observable value with the shape the slot inject face and
     * simple React subscriptions use.
     * @param {unknown} initial - first value.
     */
    function createStore(initial) {
      let value = initial;
      const listeners = new Set();
      return {
        read: () => value,
        set(next) {
          value = next;
          for (const listener of [...listeners]) {
            try {
              listener();
            } catch (_error) {
              /* one broken subscriber must not stop the others */
            }
          }
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    }

    /** Subscribe a component to one store. */
    function useStoreValue(store) {
      const [value, setValue] = React.useState(store.read);
      React.useEffect(() => store.subscribe(() => setValue(store.read())), [store]);
      return value;
    }

    /** Re-render on locale revisions so translated labels follow a language switch. */
    function useLocaleRevision(locale) {
      const [, setRevision] = React.useState(0);
      React.useEffect(() => locale.subscribe(() => setRevision(value => value + 1)), [locale]);
    }

    // ----------------------------------------------------------------- helpers

    /**
     * The directory a Session works in: the live working-directory projection
     * when the connected Session exposes it, else the Client Session list (the
     * projected working directory, then the row's header directory). Mirrors the
     * shipped file viewers so a directory changed by `cd`/worktree entry is
     * followed before the list snapshot refreshes.
     * @param {object | undefined} sessions - the Client `sessions` service.
     * @param {string} sessionId - the Session to read.
     * @returns {string | undefined} the directory, when known.
     */
    function sessionDirectoryOf(sessions, sessionId) {
      if (!sessions || typeof sessions !== 'object') return undefined;
      try {
        const binding = typeof sessions.binding === 'function' ? sessions.binding(sessionId) : undefined;
        const face = binding && binding.session && binding.session.projections
          && typeof binding.session.projections.faceOf === 'function'
          ? binding.session.projections.faceOf('workingDirectory')
          : undefined;
        const live = face && typeof face.getSnapshot === 'function' ? face.getSnapshot() : undefined;
        if (typeof live === 'string' && live !== '') return live;
      } catch (_error) {
        /* a missing or replaced projection falls back to the list snapshot */
      }
      if (!sessions.list || typeof sessions.list.getSnapshot !== 'function') return undefined;
      let state;
      try {
        state = sessions.list.getSnapshot();
      } catch (_error) {
        return undefined;
      }
      if (!state || typeof state !== 'object') return undefined;
      const workingDirectory = values =>
        values && typeof values === 'object' && typeof values.workingDirectory === 'string' ? values.workingDirectory : undefined;
      const bySession = state.projectionsBySession;
      if (bySession && typeof bySession === 'object') {
        const entry = bySession[sessionId];
        const fromProjection = entry && typeof entry === 'object' ? workingDirectory(entry.values) : undefined;
        if (fromProjection !== undefined) return fromProjection;
      }
      const byId = state.byId;
      if (byId && typeof byId === 'object') {
        const row = byId[sessionId];
        if (row && typeof row === 'object') {
          const fromRow = workingDirectory(row.projectionValues);
          if (fromRow !== undefined) return fromRow;
          if (typeof row.cwd === 'string') return row.cwd;
        }
      }
      return undefined;
    }

    /**
     * Find the Session whose workspace directory is one known absolute path.
     * Used by the blank-area menu: the shipped tree exposes the panel's root in
     * its DOM but not the Session id, so the Client Session list supplies it.
     * When several Sessions share one directory (forks), any of them names the
     * same workspace root, so the operation target stays the same.
     * @param {object | undefined} sessions - the Client `sessions` service.
     * @param {string} directory - the absolute workspace directory.
     * @returns {string | undefined} the matching Session id.
     */
    function sessionForDirectory(sessions, directory) {
      if (!sessions || !sessions.list || typeof sessions.list.getSnapshot !== 'function') return undefined;
      let state;
      try {
        state = sessions.list.getSnapshot();
      } catch (_error) {
        return undefined;
      }
      const byId = state && typeof state === 'object' ? state.byId : undefined;
      if (!byId || typeof byId !== 'object') return undefined;
      const fold = value => String(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      const expected = fold(directory);
      for (const [id, row] of Object.entries(byId)) {
        if (!row || typeof row !== 'object') continue;
        const values = row.projectionValues;
        const projected = values && typeof values === 'object' && typeof values.workingDirectory === 'string'
          ? values.workingDirectory
          : undefined;
        const cwd = projected ?? (typeof row.cwd === 'string' ? row.cwd : undefined);
        if (typeof cwd === 'string' && fold(cwd) === expected) return id;
      }
      return undefined;
    }

    /** Compare spelling-insensitive path forms, folding case only on a Windows browser. */
    function normalizedPath(path) {
      const unified = String(path).replace(/\\/g, '/').replace(/\/+$/, '');
      const trimmed = unified === '' ? '/' : unified;
      return WINDOWS_UA ? trimmed.toLowerCase() : trimmed;
    }

    /**
     * Whether a path is the given workspace root or below it.
     * @param {string} root - workspace directory.
     * @param {string} path - candidate path.
     */
    function isInside(root, path) {
      const base = normalizedPath(root);
      const target = normalizedPath(path);
      if (base === '/') return target.startsWith('/');
      return target === base || target.startsWith(base + '/');
    }

    /** The final segment of one path. */
    function basenameOf(path) {
      const trimmed = String(path).replace(/[\\/]+$/, '');
      const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
      return at === -1 ? trimmed : trimmed.slice(at + 1);
    }

    /** The directory one path is direct child of. */
    function parentPathOf(path) {
      const trimmed = String(path).replace(/[\\/]+$/, '');
      const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
      if (at < 0) return trimmed;
      const parent = trimmed.slice(0, at);
      if (parent === '') return trimmed.slice(0, 1);
      // A drive root keeps its trailing separator.
      if (/^[A-Za-z]:$/.test(parent)) return parent + trimmed[at];
      return parent;
    }

    /**
     * Render a workspace path for a dialog: workspace-relative when the Session
     * directory is known, so the meaningful trailing segment stays short.
     * @param {string | undefined} root - the Session workspace directory.
     * @param {string} path - the absolute path to display.
     * @returns {string} the path to show, using forward slashes below the root.
     */
    function displayPathOf(root, path) {
      const target = String(path).replace(/\\/g, '/').replace(/\/+$/, '');
      if (root === undefined) return target === '' ? '/' : target;
      const base = String(root).replace(/\\/g, '/').replace(/\/+$/, '');
      const fold = WINDOWS_UA ? value => value.toLowerCase() : value => value;
      if (fold(target) === fold(base)) return '.';
      if (fold(target).startsWith(fold(base) + '/')) {
        const relative = target.slice(base.length + 1);
        return relative === '' ? '.' : relative;
      }
      return target === '' ? '/' : target;
    }

    /**
     * Resolve the directory a right-click on an empty part of the shipped file
     * tree should act on. The shipped tree binds the shared context menu only on
     * row buttons, so this map the panel's own stable data attributes back to the
     * nearest directory: a blank area below the rows acts on the workspace root,
     * and blank space inside an expanded folder (including its "empty" line) acts
     * on that folder.
     * @param {unknown} target - the event target.
     * @returns {{ root: string, directoryPath: string } | undefined} the panel root and the directory to act on.
     */
    function blankDirectoryOf(target) {
      if (!target || typeof target !== 'object' || typeof target.closest !== 'function') return undefined;
      const body = target.closest('[data-files-body]');
      if (!body) return undefined;
      // Controls inside the tree keep their own behavior (row buttons have real triggers).
      if (target.closest('button, a, input, select, textarea, [role="button"]')) return undefined;
      const navigator = typeof body.closest === 'function' ? body.closest('[data-files-navigator]') : undefined;
      const root = navigator && typeof navigator.getAttribute === 'function'
        ? navigator.getAttribute('data-files-root')
        : undefined;
      if (typeof root !== 'string' || root === '') return undefined;
      const entry = target.closest('[data-files-entry]');
      if (!entry) return { root, directoryPath: root };
      if (entry.getAttribute('data-files-entry') !== 'directory') return undefined;
      const path = typeof entry.getAttribute === 'function' ? entry.getAttribute('data-files-path') : undefined;
      return { root, directoryPath: typeof path === 'string' && path !== '' ? path : root };
    }

    /**
     * Validate a proposed entry name for immediate feedback. The Host repeats
     * these rules against its own platform and remains authoritative.
     * @param {string} raw - the field's text.
     * @param {Function} t - namespace-bound translate.
     * @returns {string | null} a localized reason, or null when the name may work.
     */
    function nameProblem(raw, t) {
      const name = raw.trim();
      if (name === '') return null;
      if (name === '.' || name === '..') return t('error.reserved');
      if (name.length > 255) return t('error.tooLong');
      if (name.includes('/') || name.includes('\\')) return t('error.separator');
      if (/[\u0000-\u001f]/.test(name)) return t('error.chars');
      if (WINDOWS_UA) {
        if (/[<>:"|?*]/.test(name)) return t('error.chars');
        if (/[. ]$/.test(name)) return t('error.trailing');
        if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(name)) return t('error.reserved');
      }
      return null;
    }

    /**
     * Translate a rejected mutation into the copy the dialog shows.
     * @param {unknown} error - rejection carrying an optional `code`.
     * @param {Function} t - namespace-bound translate.
     */
    function localizedFailure(error, t) {
      const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : '';
      switch (code) {
        case 'invalid-name': return t('error.chars');
        case 'exists': return t('error.exists');
        case 'not-found': return t('error.notFound');
        case 'outside-workspace': return t('error.outsideWorkspace');
        case 'root-forbidden': return t('error.rootForbidden');
        case 'session-inactive': return t('error.sessionInactive');
        case 'permission-denied': return t('error.permissionDenied');
        case 'busy': case 'is-directory': return t('error.busy');
        case 'not-a-directory': return t('error.notDirectory');
        case 'no-space': return t('error.noSpace');
        case 'forbidden': return t('error.forbidden');
        case 'target-changed': return t('error.changed');
        case 'network': return t('error.network');
        default: {
          const message = error && typeof error === 'object' && typeof error.message === 'string' ? error.message : '';
          return message !== '' && message !== code ? t('error.failedWith', { message }) : t('error.failed');
        }
      }
    }

    /**
     * Post one mutation to the Host route and resolve with its acknowledgement.
     * @param {object} payload - action, Session, path, and optional name.
     * @returns {Promise<void>} resolves on success and rejects with a coded error.
     */
    async function callMutation(payload) {
      let response;
      try {
        response = await fetch(MUTATE_ROUTE, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch (_error) {
        const failure = new Error('network');
        failure.code = 'network';
        throw failure;
      }
      let data = null;
      try {
        data = await response.json();
      } catch (_error) {
        /* a non-JSON answer is a failure below */
      }
      if (response.ok && data && data.ok === true) return;
      const failure = new Error(
        data && data.error && typeof data.error.message === 'string'
          ? data.error.message
          : 'http ' + String(response.status),
      );
      failure.code = data && data.error && typeof data.error.code === 'string'
        ? data.error.code
        : response.status === 403 ? 'forbidden' : 'io-error';
      throw failure;
    }

    // ------------------------------------------------------------------- glyphs

    /** Shared inline glyph wrapper. */
    function glyph(children) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 16,
        height: 16,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }, children);
    }

    /** Plus: the parent "New" group. */
    function IconNew() {
      return glyph([h('path', { key: 'v', d: 'M8 3.2v9.6' }), h('path', { key: 'h', d: 'M3.2 8h9.6' })]);
    }

    /** Document with a plus: new file. */
    function IconNewFile() {
      return glyph([
        h('path', { key: 'sheet', d: 'M3.6 2.2h5.1l3 3v8.6H3.6Z' }),
        h('path', { key: 'fold', d: 'M8.7 2.2v3h3' }),
        h('path', { key: 'plusV', d: 'M6.8 8.7v3.8' }),
        h('path', { key: 'plusH', d: 'M4.9 10.6h3.8' }),
      ]);
    }

    /** Folder with a plus: new folder. */
    function IconNewFolder() {
      return glyph([
        h('path', { key: 'folder', d: 'M1.8 4.4a1 1 0 0 1 1-1h3l1.3 1.6h6.1a1 1 0 0 1 1 1v5.6a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1Z' }),
        h('path', { key: 'plus', d: 'M8 7.4v3.4' }),
        h('path', { key: 'plus2', d: 'M6.3 9.1h3.4' }),
      ]);
    }

    /** Trash can: delete. */
    function IconDelete() {
      return glyph([
        h('path', { key: 'lid', d: 'M2.6 4.3h10.8' }),
        h('path', { key: 'handle', d: 'M6.2 4.3V3a.9.9 0 0 1 .9-.9h1.8a.9.9 0 0 1 .9.9v1.3' }),
        h('path', { key: 'body', d: 'M4.2 4.3l.6 8.6a1 1 0 0 0 1 .9h4.4a1 1 0 0 0 1-.9l.6-8.6' }),
        h('path', { key: 'line1', d: 'M6.7 6.8v4.4' }),
        h('path', { key: 'line2', d: 'M9.3 6.8v4.4' }),
      ]);
    }

    /** Small close cross used by the dialog header. */
    function IconClose() {
      return glyph([h('path', { key: 'a', d: 'M4.2 4.2l7.6 7.6' }), h('path', { key: 'b', d: 'M11.8 4.2l-7.6 7.6' })]);
    }

    // ------------------------------------------------------------------- modal

    /**
     * Shared modal behavior: remember the opener, focus the first control, close
     * on Escape, keep Tab inside the dialog, and return focus when it unmounts.
     * @param {object} dialogRef - ref of the dialog element.
     * @param {Function} onClose - dismissal callback.
     * @param {Function} focusFirst - focuses the initial control.
     * @param {Element | null} opener - the element that opened the dialog, when known.
     * @returns {Function} the Tab handler to spread on the overlay root.
     */
    function useModalBehavior(dialogRef, onClose, focusFirst, opener) {
      const openerRef = React.useRef(null);
      React.useEffect(() => {
        openerRef.current = opener instanceof HTMLElement
          ? opener
          : document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const timer = setTimeout(() => {
          try {
            focusFirst();
          } catch (_error) {
            /* focus is best effort */
          }
        }, 0);
        const onKeyDown = event => {
          // Escape that dismisses an IME candidate window must not close the dialog.
          if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          onClose();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
          clearTimeout(timer);
          window.removeEventListener('keydown', onKeyDown, true);
          const target = openerRef.current;
          if (target && target.isConnected && typeof target.focus === 'function') {
            try {
              target.focus({ preventScroll: true });
            } catch (_error) {
              /* the opener may be gone */
            }
          }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return event => {
        if (event.key !== 'Tab') return;
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusables = dialog.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (!dialog.contains(active)) {
          event.preventDefault();
          first.focus();
          return;
        }
        if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        }
      };
    }

    /**
     * Modal chrome: mask, dialog, header with Close, body, and a footer row.
     * @param {object} props - labels, dialog ref, focus callback, body, and footer.
     */
    function DialogFrame(props) {
      const trapTab = useModalBehavior(props.dialogRef, props.onClose, props.focusFirst, props.opener);
      const busy = props.busy === true;
      return h(
        'div',
        {
          className: 'wfa-modal-root',
          role: 'presentation',
          'data-busy': busy ? 'true' : undefined,
          onKeyDown: trapTab,
        },
        h('div', { className: 'wfa-modal-mask', 'aria-hidden': 'true', onClick: props.onClose }),
        h(
          'div',
          {
            ref: props.dialogRef,
            className: 'wfa-modal-dialog',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': 'wfa-dialog-title',
            ...(props.describedBy ? { 'aria-describedby': props.describedBy } : {}),
            tabIndex: -1,
          },
          h(
            'div',
            { className: 'wfa-modal-content' },
            h(
              'div',
              { className: 'wfa-modal-header' },
              h('h2', { className: 'wfa-modal-title', id: 'wfa-dialog-title' }, props.title),
              h('button', {
                type: 'button',
                className: 'wfa-modal-close',
                disabled: busy,
                'aria-label': props.closeLabel,
                onClick: props.onClose,
              }, IconClose()),
            ),
            props.body,
          ),
          props.footer,
        ),
      );
    }

    /**
     * Name-entry dialog used by both New file and New folder.
     * @param {object} props - labels, target path, validation, submission, and dismissal.
     */
    function CreateEntryDialog(props) {
      const [draft, setDraft] = React.useState('');
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const composing = React.useRef(false);
      const inputRef = React.useRef(null);
      const dialogRef = React.useRef(null);
      const trimmed = draft.trim();
      const problem = props.validateName(draft);
      const shownProblem = problem !== null && trimmed !== '' ? problem : null;
      const blocked = busy || trimmed === '' || problem !== null;
      const describedBy = ['wfa-dialog-path', shownProblem !== null ? 'wfa-dialog-problem' : '', error !== null ? 'wfa-dialog-error' : '']
        .filter(Boolean).join(' ');
      const close = () => {
        if (busy) return;
        props.onClose();
      };
      const confirm = () => {
        if (blocked) return;
        setBusy(true);
        setError(null);
        Promise.resolve(props.onSubmit(trimmed)).then(
          () => { setBusy(false); },
          reason => {
            setBusy(false);
            setError(localizedFailure(reason, props.t));
          },
        );
      };
      const body = h(
        'div',
        { className: 'wfa-modal-body' },
        h('div', {
          className: 'wfa-modal-path',
          id: 'wfa-dialog-path',
          title: props.path,
          'aria-label': props.locationLabel,
          dir: 'rtl',
        }, h('bdi', { dir: 'ltr' }, props.path)),
        h('input', {
          ref: inputRef,
          className: 'wfa-field',
          type: 'text',
          value: draft,
          disabled: busy,
          maxLength: 255,
          spellCheck: false,
          autoComplete: 'off',
          'aria-label': props.fieldLabel,
          placeholder: props.placeholder,
          onChange: event => {
            setDraft(event.target.value);
            setError(null);
          },
          onCompositionStart: () => { composing.current = true; },
          onCompositionEnd: () => { composing.current = false; },
          onKeyDown: event => {
            if (event.key !== 'Enter' || composing.current) return;
            event.preventDefault();
            confirm();
          },
        }),
        shownProblem !== null ? h('p', { className: 'wfa-error', id: 'wfa-dialog-problem', role: 'alert' }, shownProblem) : null,
        error !== null ? h('p', { className: 'wfa-error', id: 'wfa-dialog-error', role: 'alert' }, error) : null,
        busy ? h('p', { className: 'wfa-status', role: 'status' }, props.busyLabel) : null,
      );
      const footer = h(
        'div',
        { className: 'wfa-modal-footer' },
        h('button', { type: 'button', className: 'wfa-btn wfa-btn--outline', disabled: busy, onClick: close }, props.cancelLabel),
        h('button', { type: 'button', className: 'wfa-btn wfa-btn--primary', disabled: blocked, onClick: confirm }, props.confirmLabel),
      );
      return h(DialogFrame, {
        dialogRef,
        title: props.title,
        closeLabel: props.closeLabel,
        onClose: close,
        busy,
        opener: props.opener,
        describedBy,
        focusFirst: () => {
          const element = inputRef.current;
          if (element) element.focus({ preventScroll: true });
        },
        body,
        footer,
      });
    }

    /**
     * Confirmation dialog for deleting one file or folder.
     * @param {object} props - labels, target path, submission, and dismissal.
     */
    function DeleteEntryDialog(props) {
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const dialogRef = React.useRef(null);
      const close = () => {
        if (busy) return;
        props.onClose();
      };
      const confirm = () => {
        if (busy) return;
        setBusy(true);
        setError(null);
        Promise.resolve(props.onSubmit()).then(
          () => { setBusy(false); },
          reason => {
            setBusy(false);
            setError(localizedFailure(reason, props.t));
          },
        );
      };
      const body = h(
        'div',
        { className: 'wfa-modal-body' },
        h('p', { className: 'wfa-modal-text', id: 'wfa-dialog-description' }, props.description),
        h('div', {
          className: 'wfa-modal-path',
          id: 'wfa-dialog-path',
          title: props.path,
          'aria-label': props.locationLabel,
          dir: 'rtl',
        }, h('bdi', { dir: 'ltr' }, props.path)),
        error !== null ? h('p', { className: 'wfa-error', id: 'wfa-dialog-error', role: 'alert' }, error) : null,
        busy ? h('p', { className: 'wfa-status', role: 'status' }, props.busyLabel) : null,
      );
      const footer = h(
        'div',
        { className: 'wfa-modal-footer' },
        h('button', { type: 'button', className: 'wfa-btn wfa-btn--outline', disabled: busy, onClick: close }, props.cancelLabel),
        h('button', {
          type: 'button',
          className: 'wfa-btn wfa-btn--outline wfa-btn--danger',
          disabled: busy,
          onClick: confirm,
        }, props.confirmLabel),
      );
      return h(DialogFrame, {
        dialogRef,
        title: props.title,
        closeLabel: props.closeLabel,
        onClose: close,
        busy,
        opener: props.opener,
        describedBy: ['wfa-dialog-description', 'wfa-dialog-path', error !== null ? 'wfa-dialog-error' : ''].filter(Boolean).join(' '),
        focusFirst: () => {
          const dialog = dialogRef.current;
          if (dialog) dialog.focus({ preventScroll: true });
        },
        body,
        footer,
      });
    }

    // ------------------------------------------------------------------- plugin

    return {
      inject: ['slots', 'locale', 'contextMenus'],
      apply(ctx) {
        const locale = ctx.locale;
        if (!locale || typeof locale.register !== 'function') return;
        ctx.effect(() => locale.register(LOCALE_NS, dictionaries), 'workspace files actions: locale');
        const t = locale.bind(LOCALE_NS);
        const menus = ctx.contextMenus;
        /** One pending dialog request, read by the frame-level overlay. */
        const dialogs = createStore(null);
        /** True while one mutation is on the wire, so a double submit posts once. */
        let mutationInFlight = false;
        /** Notify through the shared popup feedback. */
        const notify = (text, success) => {
          if (menus && typeof menus.notify === 'function') {
            try {
              menus.notify(text, success);
            } catch (_error) {
              /* feedback is best effort */
            }
          }
        };
        /** The element the gesture came from, when one is focused. */
        const openerOf = () => document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const openCreate = (sessionId, directoryPath, entryKind, displayPath) => {
          dialogs.set({
            mode: entryKind === 'folder' ? 'create-folder' : 'create-file',
            sessionId,
            directoryPath,
            displayPath,
            opener: openerOf(),
          });
        };
        const openDelete = (sessionId, targetPath, entryKind, displayPath) => {
          dialogs.set({
            mode: 'delete',
            sessionId,
            targetPath,
            entryKind,
            name: basenameOf(targetPath),
            displayPath,
            opener: openerOf(),
          });
        };
        const submitCreate = async (request, name) => {
          if (mutationInFlight) return;
          mutationInFlight = true;
          try {
            await callMutation({
              action: request.mode === 'create-folder' ? 'create-directory' : 'create-file',
              sessionId: request.sessionId,
              path: request.directoryPath,
              name,
            });
            // A dialog replaced while the request ran is not this submission's to close.
            if (dialogs.read() === request) dialogs.set(null);
            notify(t('notify.created', { name }), true);
          } finally {
            mutationInFlight = false;
          }
        };
        const submitDelete = async request => {
          if (mutationInFlight) return;
          mutationInFlight = true;
          try {
            await callMutation({
              action: 'delete',
              sessionId: request.sessionId,
              path: request.targetPath,
            });
            if (dialogs.read() === request) dialogs.set(null);
            notify(t('notify.deleted', { name: request.name }), true);
          } finally {
            mutationInFlight = false;
          }
        };

        /** The shared "New file / New folder" submenu for one directory. */
        const newSubmenu = (sessionId, directoryPath, displayPath) => ({
          id: 'new',
          label: t('menu.new'),
          icon: { key: ICON_NEW },
          children: [
            {
              id: 'new-file',
              label: t('menu.newFile'),
              icon: { key: ICON_NEW_FILE },
              run: () => { openCreate(sessionId, directoryPath, 'file', displayPath); },
            },
            {
              id: 'new-folder',
              label: t('menu.newFolder'),
              icon: { key: ICON_NEW_FOLDER },
              run: () => { openCreate(sessionId, directoryPath, 'folder', displayPath); },
            },
          ],
        });

        /** Actions for one clicked workspace file: create beside it, or delete it. */
        const fileActions = target => {
          const sessionId = target && typeof target.sessionId === 'string' ? target.sessionId : '';
          const path = target && typeof target.path === 'string' ? target.path : '';
          if (sessionId === '' || path === '') return [];
          // File rows bind a pane id; conversation, tool, and delivery chips do
          // not, so this menu stays inside the Workspace Files surfaces.
          if (typeof target.paneId !== 'string') return [];
          const cwd = sessionDirectoryOf(serviceOf(ctx, 'sessions'), sessionId);
          // A file from another surface outside this workspace is not ours to manage.
          if (cwd !== undefined && !isInside(cwd, path)) return [];
          const parent = parentPathOf(path);
          return [
            newSubmenu(sessionId, parent, displayPathOf(cwd, parent)),
            {
              id: 'delete',
              label: t('menu.deleteFile'),
              icon: { key: ICON_DELETE },
              danger: true,
              separatorBefore: true,
              failureLabel: t('error.failed'),
              run: () => { openDelete(sessionId, path, 'file', displayPathOf(cwd, path)); },
            },
          ];
        };

        /** Actions for one clicked workspace directory (rows and the root path). */
        const directoryActions = target => {
          const sessionId = target && typeof target.sessionId === 'string' ? target.sessionId : '';
          const path = target && typeof target.path === 'string' ? target.path : '';
          if (sessionId === '' || path === '') return [];
          const cwd = sessionDirectoryOf(serviceOf(ctx, 'sessions'), sessionId);
          if (cwd !== undefined && !isInside(cwd, path)) return [];
          const isRoot = cwd !== undefined && normalizedPath(cwd) === normalizedPath(path);
          const display = displayPathOf(cwd, path);
          const actions = [newSubmenu(sessionId, path, display)];
          // Without a resolvable workspace directory the root cannot be told
          // apart, so no folder deletion is offered until it is known.
          if (!isRoot && cwd !== undefined) {
            actions.push({
              id: 'delete',
              label: t('menu.deleteFolder'),
              icon: { key: ICON_DELETE },
              danger: true,
              separatorBefore: true,
              failureLabel: t('error.failed'),
              run: () => { openDelete(sessionId, path, 'folder', display); },
            });
          }
          return actions;
        };

        ctx.effect(() => menus.register({
          id: MENU_FILE,
          target: 'file',
          order: 300,
          resolve: target => fileActions(target),
        }), 'workspace files actions: file menu');
        ctx.effect(() => menus.register({
          id: MENU_DIRECTORY,
          target: 'directory',
          order: 300,
          resolve: target => directoryActions(target),
        }), 'workspace files actions: directory menu');

        /**
         * Right-click on the file tree's blank space opens the same directory
         * menu the row buttons get: the workspace root below the rows, or the
         * enclosing folder for blank space inside an expanded folder. The
         * shipped tree exposes this state through its `data-files-*` attributes
         * because it binds the shared context menu only on row buttons.
         */
        const openBlankAreaMenu = event => {
          try {
            if (typeof Element === 'undefined' || !(event.target instanceof Element)) return;
            const blank = blankDirectoryOf(event.target);
            if (!blank) return;
            const sessionId = sessionForDirectory(serviceOf(ctx, 'sessions'), blank.root);
            if (sessionId === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            menus.open(
              { kind: 'directory', value: { sessionId, path: blank.directoryPath } },
              { x: event.clientX, y: event.clientY },
            );
          } catch (_error) {
            /* an unfamiliar DOM shape leaves the event to the app */
          }
        };
        ctx.effect(() => {
          document.addEventListener('contextmenu', openBlankAreaMenu, true);
          return () => document.removeEventListener('contextmenu', openBlankAreaMenu, true);
        }, 'workspace files actions: blank-area menu');

        ctx.slots.inject('contextMenu.icon', function* () {
          yield ctx.slots.register({ name: 'contextMenu.icon', key: ICON_NEW }, IconNew);
          yield ctx.slots.register({ name: 'contextMenu.icon', key: ICON_NEW_FILE }, IconNewFile);
          yield ctx.slots.register({ name: 'contextMenu.icon', key: ICON_NEW_FOLDER }, IconNewFolder);
          yield ctx.slots.register({ name: 'contextMenu.icon', key: ICON_DELETE }, IconDelete);
        });

        /**
         * The frame-level dialog host: one centered modal for the pending request.
         * Defined inside `apply` so it closes over the dialog store and translate seat.
         */
        const DialogOverlay = () => {
          const request = useStoreValue(dialogs);
          useLocaleRevision(locale);
          if (!request) return null;
          const style = h('style', { key: 'wfa-style' }, CSS);
          if (request.mode === 'delete') {
            return h(
              'div',
              { key: 'delete:' + request.targetPath, className: 'wfa-overlay-host' },
              style,
              h(DeleteEntryDialog, {
                title: t(request.entryKind === 'folder' ? 'delete.title.folder' : 'delete.title.file'),
                description: t(
                  request.entryKind === 'folder' ? 'delete.description.folder' : 'delete.description.file',
                  { name: request.name },
                ),
                path: request.displayPath,
                locationLabel: t('create.location'),
                opener: request.opener,
                cancelLabel: t('common.cancel'),
                closeLabel: t('common.close'),
                confirmLabel: t('action.delete'),
                busyLabel: t('delete.busy'),
                t,
                onSubmit: () => submitDelete(request),
                onClose: () => dialogs.set(null),
              }),
            );
          }
          const isFolder = request.mode === 'create-folder';
          return h(
            'div',
            { key: 'create:' + request.directoryPath + ':' + request.mode, className: 'wfa-overlay-host' },
            style,
            h(CreateEntryDialog, {
              title: t(isFolder ? 'create.title.folder' : 'create.title.file'),
              path: request.displayPath,
              locationLabel: t('create.location'),
              opener: request.opener,
              fieldLabel: t(isFolder ? 'create.field.folder' : 'create.field.file'),
              placeholder: t(isFolder ? 'create.placeholder.folder' : 'create.placeholder.file'),
              cancelLabel: t('common.cancel'),
              closeLabel: t('common.close'),
              confirmLabel: t('create.confirm'),
              busyLabel: t('create.busy'),
              validateName: draft => nameProblem(draft, t),
              t,
              onSubmit: name => submitCreate(request, name),
              onClose: () => dialogs.set(null),
            }),
          );
        };
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'workspace-files-actions.dialog',
          locale: LOCALE_NS,
        }, DialogOverlay));
      },
    };
  },
});
