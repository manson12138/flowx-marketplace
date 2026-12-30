import { COPY, format, language } from './copy.js'
import { createModel, fieldError, validateField } from './model.js'
import { styles } from './style.js'

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const WIDE_FIELDS = new Set(['workspaceDir', 'extraBuildArgs', 'derivedDataDir', 'dataDir', 'screenshotDir'])

export function settingsPage({ signal } = {}) {
  const copy = COPY[language()] ?? COPY.en
  const t = key => copy[key] ?? key
  const model = createModel({ signal })
  const node = element('section', 'ios-page')
  const wrap = element('div', 'ios-wrap')
  const head = element('header', 'ios-head')
  head.append(element('h1', '', t('title')), element('p', '', t('subtitle')))
  const notice = element('div', 'ios-notice ios-notice-error')
  notice.hidden = true
  const body = element('div')
  const actions = element('div', 'ios-actions')
  const actionStatus = element('div', 'ios-action-status')
  actionStatus.setAttribute('role', 'status')
  const discardButton = element('button', 'fx-btn', t('discard'))
  discardButton.type = 'button'
  const resetButton = element('button', 'fx-btn', t('resetDefaults'))
  resetButton.type = 'button'
  const saveButton = element('button', 'fx-btn fx-btn-primary', t('save'))
  saveButton.type = 'submit'
  actions.append(actionStatus, resetButton, discardButton, saveButton)
  wrap.append(head, notice, body, actions)
  const style = element('style', '', styles)
  node.append(style, wrap)

  const fields = new Map()
  let toolsSignature = ''
  let destroyed = false

  function applyNotice() {
    const host = model.state.host
    if (!host || host.supported !== false) {
      notice.hidden = true
      notice.replaceChildren()
      return
    }
    notice.hidden = false
    notice.replaceChildren(
      element('strong', '', t('hostUnsupportedTitle')),
      element('small', '', format(t('hostUnsupported'), { platform: `${host.label ?? host.platform} (${host.platform}/${host.arch})` })),
    )
  }

  function setControlValue(field, control) {
    const value = model.state.settings[field.key]
    if (field.kind === 'boolean') control.checked = value === true
    else control.value = value === undefined || value === null ? '' : String(value)
  }

  function fillSelect(field, control) {
    const current = model.state.settings[field.key]
    let options = []
    if (field.kind === 'select') {
      options = field.options.map(option => ({ value: option.value, label: option.label?.[language()] ?? option.value }))
    } else {
      const base = field.suggest === 'devices'
        ? [{ value: '', label: t('notSetDevice') }]
        : [{ value: '', label: t('notSetRuntime') }]
      const list = model.suggestions()[field.suggest] ?? null
      options = [...base, ...(list ?? [])]
      if (typeof current === 'string' && current.length > 0 && !options.some(option => option.value === current)) {
        options.push({ value: current, label: current + t('notFound') })
      }
    }
    const previous = control.value
    control.replaceChildren(...options.map(option => {
      const node = document.createElement('option')
      node.value = option.value
      node.textContent = option.label
      return node
    }))
    const next = current === undefined || current === null ? '' : String(current)
    control.value = options.some(option => option.value === next) ? next : (options[0]?.value ?? '')
    if (!options.some(option => option.value === previous)) control.value = next
  }

  function refreshField(field) {
    const entry = fields.get(field.key)
    if (!entry) return
    const valid = validateField(field, model.state.settings[field.key])
    entry.control.setAttribute('aria-invalid', String(!valid))
    entry.error.textContent = valid ? '' : fieldError(field, copy, format)
    entry.error.hidden = valid
  }

  function onChange(field, control) {
    let value
    if (field.kind === 'boolean') value = control.checked
    else if (field.kind === 'number') {
      const raw = control.value.trim()
      value = raw === '' ? '' : Number(raw)
    } else value = control.value
    model.setValue(field.key, value)
    refreshField(field)
  }

  function buildField(field) {
    const id = `ios-simulator-field-${field.key}`
    const wide = field.kind === 'multiline' || WIDE_FIELDS.has(field.key)
    const wrapper = element('div', 'ios-field' + (wide ? ' ios-wide' : ''))
    const label = element('label', '', field.label?.[language()] ?? field.key)
    label.htmlFor = id
    const hintText = field.hint?.[language()] ?? ''
    const error = element('p', 'ios-field-error')
    error.hidden = true
    let control
    if (field.kind === 'boolean') {
      const switchRow = element('div', 'ios-switch')
      const hint = element('p', 'ios-hint', hintText)
      hint.id = `${id}-hint`
      control = document.createElement('input')
      control.type = 'checkbox'
      control.setAttribute('aria-describedby', hint.id)
      switchRow.append(hint, control)
      wrapper.append(label, switchRow, error)
    } else if (field.kind === 'select' || field.kind === 'discovery') {
      control = document.createElement('select')
      control.className = 'fx-input'
      fillSelect(field, control)
      wrapper.append(label, control)
      if (hintText) wrapper.append(element('p', 'ios-hint', hintText))
      wrapper.append(error)
    } else if (field.kind === 'multiline') {
      control = document.createElement('textarea')
      control.className = 'fx-textarea'
      control.rows = 4
      if (field.placeholder) control.placeholder = field.placeholder[language()] ?? ''
      wrapper.append(label, control)
      if (hintText) wrapper.append(element('p', 'ios-hint', hintText))
      wrapper.append(error)
    } else {
      control = document.createElement('input')
      control.className = 'fx-input'
      control.type = field.kind === 'number' ? 'number' : 'text'
      if (field.kind === 'number') {
        control.inputMode = 'numeric'
        control.step = '1'
        if (field.min !== undefined) control.min = String(field.min)
        if (field.max !== undefined) control.max = String(field.max)
      }
      if (field.placeholder) control.placeholder = field.placeholder[language()] ?? ''
      wrapper.append(label, control)
      if (hintText) wrapper.append(element('p', 'ios-hint', hintText))
      wrapper.append(error)
    }
    control.id = id
    setControlValue(field, control)
    const event = field.kind === 'select' || field.kind === 'discovery' || field.kind === 'boolean' ? 'change' : 'input'
    control.addEventListener(event, () => onChange(field, control))
    fields.set(field.key, { field, control, error })
    refreshField(field)
    return wrapper
  }

  function toolsCard() {
    const card = element('section', 'ios-card')
    const header = element('header')
    header.append(element('h2', '', t('toolsTitle')), element('p', '', t('toolsHint')))
    const row = element('div', 'ios-tools-row')
    const state = model.state
    const diagnosticButton = element('button', 'fx-btn', state.diagnosticStatus === 'loading' ? t('checking') : t('runDiagnostic'))
    diagnosticButton.type = 'button'
    diagnosticButton.disabled = state.diagnosticStatus === 'loading'
    diagnosticButton.addEventListener('click', () => { void model.runDiagnostic() })
    const refreshButton = element('button', 'fx-btn', state.inventoryStatus === 'loading' ? t('refreshing') : t('refreshInventory'))
    refreshButton.type = 'button'
    refreshButton.disabled = state.inventoryStatus === 'loading'
    refreshButton.addEventListener('click', () => { void model.refreshInventory() })
    row.append(diagnosticButton, refreshButton)
    card.append(header, row)

    if (state.inventoryStatus === 'loading' || state.inventoryStatus === 'idle') {
      card.append(element('p', 'ios-empty', t('inventoryLoading')))
    } else if (state.inventoryStatus === 'error') {
      card.append(element('p', 'ios-field-error', t(state.inventoryError || 'inventoryFailed')))
    } else if (state.inventory?.supported === false) {
      card.append(element('p', 'ios-empty', t('inventoryUnsupported')))
    } else if (state.inventory) {
      const inventory = state.inventory
      const summary = element('dl', 'ios-summary')
      const item = (label, value, title) => {
        const box = element('div')
        box.append(element('dt', '', label), element('dd', '', value))
        if (title) box.title = title
        summary.append(box)
      }
      item(t('hostLabel'), inventory.platformLabel || inventory.host?.label || '—')
      item(t('xcode'), inventory.xcodeVersion || t('none'), inventory.xcodePath || '')
      item(t('macOSVersion'), inventory.macOSVersion || t('none'))
      item(t('defaultTarget'), inventory.defaultTarget
        ? `${inventory.defaultTarget.name} (${inventory.defaultTarget.udid})`
        : (inventory.defaultTargetError || t('none')))
      item(t('simulators'), String(inventory.simulators?.length ?? 0))
      item(t('runtimes'), String(inventory.runtimes?.length ?? 0))
      card.append(summary)
      for (const errorKey of ['simulatorsError', 'runtimesError']) {
        if (inventory[errorKey]) card.append(element('p', 'ios-check-detail', inventory[errorKey]))
      }
    }

    if (state.diagnosticStatus === 'loading') {
      card.append(element('p', 'ios-empty', t('checking')))
    } else if (state.diagnosticStatus === 'error') {
      card.append(element('p', 'ios-field-error', t(state.diagnosticError || 'statusFailed')))
    } else if (state.diagnostic) {
      const diagnostic = state.diagnostic
      const verdict = element('div', 'ios-check-head')
      verdict.style.marginTop = '14px'
      verdict.append(
        element('b', '', diagnostic.ok ? t('ready') : t('notReady')),
        element('span', 'ios-badge ' + (diagnostic.ok ? 'ios-badge-ok' : 'ios-badge-fail'), diagnostic.ok ? t('checkOk') : t('checkFailed')),
      )
      card.append(verdict)
      if (diagnostic.note) card.append(element('p', 'ios-check-detail', diagnostic.note))
      const list = element('ul', 'ios-checks')
      for (const check of diagnostic.checks ?? []) {
        const li = element('li')
        const checkHead = element('div', 'ios-check-head')
        checkHead.append(
          element('b', '', check.name),
          element('span', 'ios-badge ' + (check.ok ? 'ios-badge-ok' : 'ios-badge-fail'), check.ok ? t('checkOk') : t('checkFailed')),
        )
        li.append(checkHead)
        if (check.detail) li.append(element('p', 'ios-check-detail', check.detail))
        if (!check.ok && check.fix) li.append(element('p', 'ios-check-fix', `${t('fix')}: ${check.fix}`))
        list.append(li)
      }
      card.append(list)
    }
    return card
  }

  function renderTools() {
    const signature = JSON.stringify([
      model.state.inventoryStatus, model.state.inventoryError, model.state.inventory,
      model.state.diagnosticStatus, model.state.diagnosticError, model.state.diagnostic,
    ])
    if (signature === toolsSignature) return
    toolsSignature = signature
    const old = body.querySelector('.ios-tools-card')
    const next = toolsCard()
    next.classList.add('ios-tools-card')
    if (old) old.replaceWith(next)
    else body.append(next)
  }

  function refreshInventoryControls() {
    for (const entry of fields.values()) {
      if (entry.field.kind === 'discovery') fillSelect(entry.field, entry.control)
    }
  }

  function syncControls() {
    for (const entry of fields.values()) {
      setControlValue(entry.field, entry.control)
      if (entry.field.kind === 'discovery') fillSelect(entry.field, entry.control)
      refreshField(entry.field)
    }
  }

  function sync() {
    if (destroyed) return
    applyNotice()
    const state = model.state
    if (state.loading) return
    const dirty = model.isDirty()
    const invalid = model.invalidKeys().length > 0
    saveButton.disabled = state.saving || !dirty || invalid
    discardButton.disabled = state.saving || !dirty
    resetButton.disabled = state.saving
    let text = t('clean')
    let kind = 'info'
    if (state.saving) text = t('saving')
    else if (state.notice === 'saved') { text = t('saved'); kind = 'success' }
    else if (state.notice === 'conflict') { text = t('conflict'); kind = 'error' }
    else if (state.notice === 'invalid') { text = t('invalid'); kind = 'error' }
    else if (state.notice === 'saveFailed') { text = t('saveFailed'); kind = 'error' }
    else if (invalid) { text = t('invalid'); kind = 'error' }
    else if (dirty) text = t('dirty')
    actionStatus.textContent = text
    actionStatus.dataset.kind = kind
    if (state.inventoryStatus === 'done' || state.inventoryStatus === 'error') refreshInventoryControls()
    renderTools()
  }

  function buildForm() {
    fields.clear()
    body.replaceChildren()
    toolsSignature = ''
    for (const group of model.state.groups) {
      const card = element('section', 'ios-card')
      const header = element('header')
      header.append(element('h2', '', group.title?.[language()] ?? group.id))
      if (group.hint?.[language()]) header.append(element('p', '', group.hint[language()]))
      const grid = element('div', 'ios-grid')
      for (const field of group.fields) grid.append(buildField(field))
      card.append(header, grid)
      body.append(card)
    }
    const note = element('p', 'ios-empty', t('workspaceNote'))
    body.append(note)
    renderTools()
    syncControls()
  }

  function renderLoadError() {
    body.replaceChildren()
    const box = element('div', 'ios-card')
    box.append(element('p', '', t('loadFailed')))
    const retry = element('button', 'fx-btn ios-retry', t('retry'))
    retry.type = 'button'
    retry.addEventListener('click', () => { void model.load() })
    box.append(retry)
    body.append(box)
    actions.hidden = true
  }

  async function start() {
    sync()
    await model.load()
    if (destroyed) return
    if (model.state.error) {
      renderLoadError()
      return
    }
    actions.hidden = false
    body.replaceChildren()
    buildForm()
    sync()
  }

  const unsubscribe = model.subscribe(sync)
  const onSubmit = event => {
    event.preventDefault()
    void model.save().then(() => {
      if (destroyed) return
      if (model.state.notice === 'saved') syncControls()
      sync()
    })
  }
  const form = element('form')
  form.addEventListener('submit', onSubmit)
  wrap.append(form)
  // 表单包裹设置卡片和保存栏，使 Enter 和主按钮共用同一次保存。
  form.append(body, actions)
  discardButton.addEventListener('click', () => {
    model.discard()
    syncControls()
    sync()
  })
  resetButton.addEventListener('click', () => {
    model.resetDefaults()
    syncControls()
    sync()
  })
  actions.hidden = true
  void start()

  return {
    node,
    dispose() {
      destroyed = true
      unsubscribe()
      form.removeEventListener('submit', onSubmit)
      model.dispose()
    },
  }
}
