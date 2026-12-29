// Runs in the app's main frame only (never in widget iframes). Gives the app its skills folder and the
// agent tools (chat folder, terminal, web), lets it tell the main process which sites widgets may
// reach, receive a log of widget requests, and check for app updates, and keep running in the menu bar for scheduled tasks.
// Typed in src/host.ts.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('penumbraHost', {
  skills: {
    list: () => ipcRenderer.invoke('skills:list'),
    read: (id) => ipcRenderer.invoke('skills:read', id),
    readFile: (id, rel) => ipcRenderer.invoke('skills:readFile', id, rel),
    save: (id, content) => ipcRenderer.invoke('skills:save', id, content),
    remove: (id) => ipcRenderer.invoke('skills:delete', id),
    import: () => ipcRenderer.invoke('skills:import'),
    reveal: (id) => ipcRenderer.invoke('skills:reveal', id),
  },
  tools: {
    pickFolder: () => ipcRenderer.invoke('tools:pickFolder'),
    list: (root, rel, depth) => ipcRenderer.invoke('tools:list', root, rel, depth),
    read: (root, rel, offset) => ipcRenderer.invoke('tools:read', root, rel, offset),
    write: (root, rel, content) => ipcRenderer.invoke('tools:write', root, rel, content),
    writeMemory: (root, content) => ipcRenderer.invoke('memory:write', root, content),
    run: (root, command, id, timeout) => ipcRenderer.invoke('tools:run', root, command, id, timeout),
    kill: (id) => ipcRenderer.invoke('tools:kill', id),
    fetch: (url) => ipcRenderer.invoke('tools:fetch', url),
    search: (query) => ipcRenderer.invoke('tools:search', query),
    reveal: (root) => ipcRenderer.invoke('tools:reveal', root),
  },
  code: {
    read: (root, rel, offset, limit) => ipcRenderer.invoke('code:read', root, rel, offset, limit),
    grep: (root, pattern, opts) => ipcRenderer.invoke('code:grep', root, pattern, opts),
    glob: (root, pattern, rel) => ipcRenderer.invoke('code:glob', root, pattern, rel),
    edit: (root, rel, oldText, newText, all, session, turn) => ipcRenderer.invoke('code:edit', root, rel, oldText, newText, all, session, turn),
    write: (root, rel, content, session, turn) => ipcRenderer.invoke('code:write', root, rel, content, session, turn),
    changes: (session) => ipcRenderer.invoke('code:changes', session),
    original: (session, rel) => ipcRenderer.invoke('code:original', session, rel),
    revert: (root, session, from) => ipcRenderer.invoke('code:revert', root, session, from),
    tree: (root) => ipcRenderer.invoke('code:tree', root),
    file: (root, rel) => ipcRenderer.invoke('code:file', root, rel),
    forget: (session) => ipcRenderer.invoke('code:forget', session),
  },
  updates: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    cancel: () => ipcRenderer.invoke('update:cancel'),
    install: (file) => ipcRenderer.invoke('update:install', file),
    reveal: () => ipcRenderer.invoke('update:reveal'),
    onProgress: (cb) => {
      const listener = (_e, p) => cb(p);
      ipcRenderer.on('update:progress', listener);
      return () => ipcRenderer.removeListener('update:progress', listener);
    },
  },
  /** Tells the main process whether to stay in the menu bar, and what to show there. */
  mcp: {
    connect: (cfg) => ipcRenderer.invoke('mcp:connect', cfg),
    disconnect: (id) => ipcRenderer.invoke('mcp:disconnect', id),
    call: (id, name, args, timeoutSec, callId) => ipcRenderer.invoke('mcp:call', id, name, args, timeoutSec, callId),
    cancel: (id, callId) => ipcRenderer.invoke('mcp:cancel', id, callId),
    state: () => ipcRenderer.invoke('mcp:state'),
    onClosed: (cb) => {
      const listener = (_e, id, reason) => cb(id, reason);
      ipcRenderer.on('mcp:closed', listener);
      return () => ipcRenderer.removeListener('mcp:closed', listener);
    },
  },
  mcpServer: {
    start: (cfg) => ipcRenderer.invoke('mcpserver:start', cfg),
    update: (cfg) => ipcRenderer.invoke('mcpserver:update', cfg),
    stop: () => ipcRenderer.invoke('mcpserver:stop'),
    status: () => ipcRenderer.invoke('mcpserver:status'),
    focus: () => ipcRenderer.invoke('mcpserver:focus'),
    reply: (id, result) => ipcRenderer.send('mcpserver:reply', id, result),
    onCall: (cb) => {
      const listener = (_e, id, call) => cb(id, call);
      ipcRenderer.on('mcpserver:call', listener);
      return () => ipcRenderer.removeListener('mcpserver:call', listener);
    },
    onCancel: (cb) => {
      const listener = (_e, id) => cb(id);
      ipcRenderer.on('mcpserver:cancel', listener);
      return () => ipcRenderer.removeListener('mcpserver:cancel', listener);
    },
    onAllowed: (cb) => {
      const listener = (_e, tool) => cb(tool);
      ipcRenderer.on('mcpserver:allowed', listener);
      return () => ipcRenderer.removeListener('mcpserver:allowed', listener);
    },
  },
  backup: {
    summary: () => ipcRenderer.invoke('backup:summary'),
    save: (req) => ipcRenderer.invoke('backup:save', req),
    open: () => ipcRenderer.invoke('backup:open'),
    restoreFiles: (req) => ipcRenderer.invoke('backup:restoreFiles', req),
    close: () => ipcRenderer.invoke('backup:close'),
    reveal: (file) => ipcRenderer.invoke('backup:reveal', file),
  },
  images: {
    status: () => ipcRenderer.invoke('images:status'),
    inspect: (repo, file) => ipcRenderer.invoke('images:inspect', repo, file),
    download: (req) => ipcRenderer.invoke('images:download', req),
    cancel: (id) => ipcRenderer.invoke('images:cancel', id),
    remove: (id) => ipcRenderer.invoke('images:delete', id),
    generate: (req) => ipcRenderer.invoke('images:generate', req),
    stop: () => ipcRenderer.invoke('images:stop'),
    gallery: (limit) => ipcRenderer.invoke('images:gallery', limit),
    deleteOutput: (file) => ipcRenderer.invoke('images:deleteOutput', file),
    reveal: (file) => ipcRenderer.invoke('images:reveal', file),
    openModels: () => ipcRenderer.invoke('images:openModels'),
    saveDir: () => ipcRenderer.invoke('images:saveDir'),
    chooseSaveDir: () => ipcRenderer.invoke('images:chooseSaveDir'),
    resetSaveDir: () => ipcRenderer.invoke('images:resetSaveDir'),
    onProgress: (cb) => {
      const l = (_e, p) => cb(p);
      ipcRenderer.on('images:progress', l);
      return () => ipcRenderer.removeListener('images:progress', l);
    },
    onGenerate: (cb) => {
      const l = (_e, p) => cb(p);
      ipcRenderer.on('images:gen', l);
      return () => ipcRenderer.removeListener('images:gen', l);
    },
  },
  transcribe: {
    state: () => ipcRenderer.invoke('transcribe:state'),
    needs: (options, link) => ipcRenderer.invoke('transcribe:needs', options, link),
    add: (req) => ipcRenderer.invoke('transcribe:add', req),
    stop: (id) => ipcRenderer.invoke('transcribe:stop', id),
    pick: () => ipcRenderer.invoke('transcribe:pick'),
    pathOf: (file) => webUtils.getPathForFile(file),
    mic: () => ipcRenderer.invoke('transcribe:mic'),
    openPrivacy: (what) => ipcRenderer.invoke('transcribe:privacy', what),
    recordNeeds: (options) => ipcRenderer.invoke('transcribe:recordNeeds', options),
    recordArm: () => ipcRenderer.invoke('transcribe:recordArm'),
    recordStart: (req) => ipcRenderer.invoke('transcribe:recordStart', req),
    recordStop: () => ipcRenderer.invoke('transcribe:recordStop'),
    sound: (data) => ipcRenderer.send('transcribe:sound', data),
    onLive: (cb) => {
      const l = (_e, p) => cb(p);
      ipcRenderer.on('transcribe:live', l);
      return () => ipcRenderer.removeListener('transcribe:live', l);
    },
    list: () => ipcRenderer.invoke('transcribe:list'),
    get: (id) => ipcRenderer.invoke('transcribe:get', id),
    update: (id, patch) => ipcRenderer.invoke('transcribe:update', id, patch),
    remove: (id) => ipcRenderer.invoke('transcribe:remove', id),
    removeModel: (id) => ipcRenderer.invoke('transcribe:removeModel', id),
    inspect: (repo) => ipcRenderer.invoke('transcribe:inspect', repo),
    download: (req) => ipcRenderer.invoke('transcribe:download', req),
    cancelDownload: (id) => ipcRenderer.invoke('transcribe:cancel', id),
    openModels: () => ipcRenderer.invoke('transcribe:openModels'),
    onDownload: (cb) => {
      const l = (_e, p) => cb(p);
      ipcRenderer.on('transcribe:download', l);
      return () => ipcRenderer.removeListener('transcribe:download', l);
    },
    onEvent: (cb) => {
      const l = (_e, p) => cb(p);
      ipcRenderer.on('transcribe:event', l);
      return () => ipcRenderer.removeListener('transcribe:event', l);
    },
  },
  profiles: {
    current: () => ipcRenderer.invoke('profiles:current'),
    list: () => ipcRenderer.invoke('profiles:list'),
    unlock: (password) => ipcRenderer.invoke('profiles:unlock', password),
    update: (patch) => ipcRenderer.invoke('profiles:update', patch),
    create: (req) => ipcRenderer.invoke('profiles:create', req),
    switchTo: (id) => ipcRenderer.invoke('profiles:switch', id),
    lock: () => ipcRenderer.invoke('profiles:lock'),
    setPassword: (req) => ipcRenderer.invoke('profiles:setPassword', req),
    remove: (req) => ipcRenderer.invoke('profiles:delete', req),
    setDefault: (id) => ipcRenderer.invoke('profiles:setDefault', id),
    moveChat: (req) => ipcRenderer.invoke('profiles:moveChat', req),
    copyItems: (req) => ipcRenderer.invoke('profiles:copyItems', req),
  },
  /** Opens the guided demo in its own window, using this model for every reply. */
  startDemo: (model) => ipcRenderer.invoke('demo:start', model),
  setTrayStatus: (status) => ipcRenderer.send('tray:status', status),
  showWindow: () => ipcRenderer.send('app:show'),
  setWidgetNetwork: (policy) => ipcRenderer.send('widget-net:set', policy),
  onWidgetRequest: (cb) => {
    const listener = (_e, r) => cb(r);
    ipcRenderer.on('widget-net:request', listener);
    return () => ipcRenderer.removeListener('widget-net:request', listener);
  },
});
