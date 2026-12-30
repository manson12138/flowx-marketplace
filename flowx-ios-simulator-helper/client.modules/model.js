/**
 * 页面状态与请求集中在这里，DOM 只负责渲染。
 * 保存带 revision 做乐观并发控制；切换页面或卸载时中止在途请求。
 */
const BASE = '/api/ios-simulator-helper'

export function validateField(field, value) {
  switch (field.kind) {
    case 'boolean':
      return typeof value === 'boolean'
    case 'number': {
      const min = field.min ?? 1
      const max = Math.min(field.max ?? 2_147_483_647, 2_147_483_647)
      return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    }
    case 'select':
      return typeof value === 'string' && field.options.some(option => option.value === value)
    case 'multiline':
      return typeof value === 'string' && value.length <= 20000
    default:
      return typeof value === 'string' && value.length <= 4096
  }
}

export function fieldError(field, copy, format) {
  if (field.kind === 'number') {
    return format(copy.fieldNumber, {
      min: field.min ?? 1,
      max: Math.min(field.max ?? 2_147_483_647, 2_147_483_647),
    })
  }
  if (field.kind === 'select') return copy.fieldSelect
  if (field.kind === 'boolean') return copy.fieldSelect
  return format(copy.fieldText, { max: field.kind === 'multiline' ? 20000 : 4096 })
}

function suggestionsFrom(inventory) {
  if (!inventory || inventory.supported === false) return { devices: null, runtimes: null }
  const devices = [...new Set((inventory.simulators ?? [])
    .filter(item => item.available !== false && typeof item.name === 'string')
    .map(item => item.name))].sort()
  const runtimes = new Map()
  for (const item of inventory.runtimes ?? []) {
    if (item.available === false || typeof item.identifier !== 'string') continue
    const fragment = item.identifier.split('.').pop() ?? ''
    if (fragment && !runtimes.has(fragment)) runtimes.set(fragment, item.name || fragment)
  }
  return {
    devices: devices.map(name => ({ value: name, label: name })),
    runtimes: [...runtimes].map(([value, label]) => ({ value, label })),
  }
}

export function createModel({ signal }) {
  const controller = new AbortController()
  const onParentAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onParentAbort, { once: true })
  }
  const listeners = new Set()
  const state = {
    loading: true,
    error: '',
    revision: 0,
    groups: [],
    settings: {},
    saved: {},
    host: null,
    inventory: null,
    inventoryStatus: 'idle',
    inventoryError: '',
    diagnostic: null,
    diagnosticStatus: 'idle',
    diagnosticError: '',
    saving: false,
    notice: '',
    noticeKind: 'info',
  }

  function notify() {
    for (const listener of listeners) listener()
  }

  function update(patch) {
    Object.assign(state, patch)
    notify()
  }

  async function request(path, options = {}) {
    const local = new AbortController()
    const onAbort = () => local.abort()
    if (controller.signal.aborted) local.abort()
    else controller.signal.addEventListener('abort', onAbort, { once: true })
    const timeout = setTimeout(() => local.abort(), 120_000)
    try {
      const response = await fetch(BASE + path, {
        method: options.method ?? 'GET',
        headers: options.body === undefined ? undefined : { 'content-type': 'application/json' },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: local.signal,
        credentials: 'same-origin',
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok) {
        const error = new Error(payload?.error?.message || ('HTTP ' + response.status))
        error.status = response.status
        error.code = payload?.error?.code
        throw error
      }
      return payload
    } finally {
      clearTimeout(timeout)
      controller.signal.removeEventListener('abort', onAbort)
    }
  }

  async function load() {
    if (controller.signal.aborted) return
    update({ loading: true, error: '' })
    try {
      const data = await request('/settings')
      if (controller.signal.aborted) return
      update({
        loading: false,
        revision: data.revision,
        groups: data.groups ?? [],
        settings: { ...data.settings },
        saved: { ...data.settings },
        host: data.host ?? null,
        notice: '',
      })
      void refreshInventory()
    } catch {
      if (controller.signal.aborted) return
      update({ loading: false, error: 'load' })
    }
  }

  function findField(key) {
    for (const group of state.groups) {
      const field = group.fields.find(item => item.key === key)
      if (field) return field
    }
    return undefined
  }

  function setValue(key, value) {
    if (!findField(key)) return
    state.settings = { ...state.settings, [key]: value }
    state.notice = ''
    notify()
  }

  function isDirty() {
    return Object.keys(state.settings).some(key => !Object.is(state.settings[key], state.saved[key]))
  }

  function invalidKeys() {
    const invalid = []
    for (const group of state.groups) {
      for (const field of group.fields) {
        if (!validateField(field, state.settings[field.key])) invalid.push(field.key)
      }
    }
    return invalid
  }

  function discard() {
    state.settings = { ...state.saved }
    state.notice = ''
    notify()
  }

  function resetDefaults() {
    const defaults = {}
    for (const group of state.groups) {
      for (const field of group.fields) defaults[field.key] = field.default
    }
    state.settings = defaults
    state.notice = ''
    notify()
  }

  async function save() {
    if (state.saving || !isDirty() || invalidKeys().length > 0) return
    update({ saving: true, notice: '' })
    try {
      const data = await request('/settings', {
        method: 'POST',
        body: { settings: state.settings, revision: state.revision },
      })
      if (controller.signal.aborted) return
      update({
        saving: false,
        revision: data.revision,
        settings: { ...data.settings },
        saved: { ...data.settings },
        notice: 'saved',
        noticeKind: 'success',
      })
    } catch (error) {
      if (controller.signal.aborted) return
      update({
        saving: false,
        notice: error?.status === 409 ? 'conflict' : error?.code === 'INVALID_SETTINGS' ? 'invalid' : 'saveFailed',
        noticeKind: 'error',
      })
    }
  }

  async function refreshInventory() {
    update({ inventoryStatus: 'loading', inventoryError: '' })
    try {
      const data = await request('/inventory')
      if (controller.signal.aborted) return
      update({ inventory: data, inventoryStatus: 'done' })
    } catch {
      if (controller.signal.aborted) return
      update({ inventoryStatus: 'error', inventoryError: 'inventoryFailed' })
    }
  }

  async function runDiagnostic() {
    update({ diagnosticStatus: 'loading', diagnosticError: '' })
    try {
      const data = await request('/status')
      if (controller.signal.aborted) return
      update({ diagnostic: data, diagnosticStatus: 'done' })
    } catch {
      if (controller.signal.aborted) return
      update({ diagnosticStatus: 'error', diagnosticError: 'statusFailed' })
    }
  }

  return {
    state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    load,
    setValue,
    findField,
    isDirty,
    invalidKeys,
    discard,
    resetDefaults,
    save,
    refreshInventory,
    runDiagnostic,
    suggestions: () => suggestionsFrom(state.inventory),
    dispose() {
      listeners.clear()
      if (signal) signal.removeEventListener('abort', onParentAbort)
      controller.abort()
    },
  }
}
