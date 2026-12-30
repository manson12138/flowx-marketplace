import { t } from './client.modules/locale.js'
import { apiRequest, el, h } from '@flowx/client-modules/ui'
import { confirmModal } from '@flowx/client-modules/modal'
import { windowRows } from './client.modules/window.js'
import { styles } from './client.modules/style.js'

export { t as translate }
export const inject = ['slots', 'shell']

export function apply(ctx) {
  ctx.shell.registerPage({
    id: 'package-viewer', label: t.label('软件包'), order: 32, sidebar: true,
    iconPath: 'M12 2 3 7v10l9 5 9-5V7L12 2Zm-9 5 9 5 9-5m-9 5v10M7.5 4.5l9 5v4',
  }, page)
}

const badges = { brew: 'HB', cargo: 'Cr', npm: 'npm', pnpm: 'pn', uv: 'uv' }
const labels = { get all() { return t('全部软件包') }, get updates() { return t('可用更新') } }
const icons = {
  all: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  updates: 'M12 20V4m-7 7 7-7 7 7',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  refresh: 'M20 11a8 8 0 1 0-2 7M20 4v7h-7',
  close: 'M6 6l12 12M6 18 18 6',
  link: 'M7 17 17 7M7 7h10v10',
}
function icon(name) {
  return h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
  h('path', { d: icons[name] }))
}
function badge(id) {
  return h('span', { class: 'pv-badge pv-' + id, 'aria-hidden': 'true' }, badges[id] || icon(id))
}
function button(label, click, cls = 'fx-btn') {
  return h('button', { class: cls, type: 'button', onClick: click }, label)
}
function text(node, value) {
  if (node.textContent !== value) node.textContent = value
}
const when = ms => new Date(ms).toLocaleTimeString(t.tag, { hour: '2-digit', minute: '2-digit' })
const changes = items => items.filter(i => i.latest)
const updateCounts = (packages, managers) =>
  [packages && packages + t(' 个包'), managers && managers + t(' 个管理器')].filter(Boolean).join('、')
const titleOf = (m, item) => m.name + ' · ' + item.name + '  ' + item.version + (item.latest ? ' → ' + item.latest : '')

function page({ sidebar, closeSidebar }) {
  const lifetime = new AbortController()
  const { signal } = lifetime
  let data = { managers: [], results: [] }, scope = 'all', selection, visible = [], details = []
  let pending = false, timer, first = true, detailKey, requestId = 0
  let progress = '', problem = '', count = 0
  const nav = h('nav', { 'aria-label': t('软件包筛选') })
  const foot = el('footer')
  const side = h('div', { class: 'pv-side' }, el('div', 'fx-side-heading', t('包管理器')), nav, foot)
  sidebar.append(side)

  const heading = el('h1', '', t('全部软件包'))
  const summary = el('span', 'pv-clip')
  const notice = button('', showReport, 'pv-report')
  const search = h('input', { type: 'search', placeholder: t('搜索软件包'), 'aria-label': t('搜索软件包') })
  const refresh = button(icon('refresh'), () => send('refresh', {}), 'fx-btn pv-refresh')
  refresh.setAttribute('aria-label', t('刷新本机清单'))
  refresh.title = t('刷新本机清单')
  const check = button(t('检查更新'), checkOnline)
  const bulk = button(t('一键更新'), () => confirmPackages('update', changes(visible)), 'fx-btn fx-btn-primary')
  bulk.title = t('一键更新当前列表中的软件包')
  const list = el('div', 'pv-list')
  const empty = el('p', 'pv-empty')
  const panel = h('aside', { class: 'pv-detail', 'aria-label': t('软件包详情'), hidden: true })
  const header = h('header', {},
    h('div', { class: 'pv-title' }, heading, h('div', { class: 'pv-meta' }, summary, h('span', { role: 'status' }, notice))),
    h('div', { class: 'pv-tools' },
      h('div', { class: 'pv-search' }, icon('search'), search), refresh, check, bulk))
  const body = h('div', { class: 'pv-body' }, list, panel)
  const node = h('section', { class: 'pv-page' }, h('style', { text: styles }), header, body)
  list.append(empty)

  const filters = new Map(), groups = new Map(), searchable = new WeakMap()
  const rows = windowRows(list, groups, row, signal)
  const manager = id => data.managers.find(m => m.id === id)
  const busy = () => pending || Boolean(progress)

  function selectScope(id) {
    closeSidebar()
    if (scope === id) return
    scope = id
    selection = null
    search.value = ''
    list.scrollTop = 0
    delete body.dataset.open
    render()
  }

  function renderSidebar(all) {
    const managers = data.managers.filter(m => m.self).length
    const options = [{ id: 'all', name: labels.all, items: all },
      { id: 'updates', name: labels.updates, items: changes(all) }, ...data.managers]
    for (const m of options) {
      if (!filters.has(m.id)) {
        const control = button([badge(m.id), el('b', '', m.name), el('small'), el('strong'), el('span', 'pv-count')],
          () => selectScope(m.id), 'fx-side-row')
        filters.set(m.id, control)
        nav.append(control)
      }
      const control = filters.get(m.id)
      text(control.querySelector('b'), m.name)
      if (scope === m.id) control.setAttribute('aria-current', 'page')
      else control.removeAttribute('aria-current')
      control.classList.toggle('pv-dim', Boolean(m.missing))
      const version = control.querySelector('small')
      version.classList.toggle('pv-new', Boolean(m.self))
      text(version, m.self ? m.version + ' ↑' : m.version || (m.missing ? t('未安装') : ''))
      const count = !labels[m.id] && changes(m.items).length
      text(control.querySelector('strong'), count ? String(count) : '')
      text(control.querySelector('.pv-count'), m.id === 'updates' && managers ? updateCounts(m.items.length, managers)
        : m.error ? '!' : m.missing ? '—' : String(m.items.length))
    }
    const num = data.managers.filter(m => m.version).length
    foot.replaceChildren(h('div', {}, el('i'), data.scanned ? t('清单刷新于 ') + when(data.scanned) : t('正在读取清单')),
      el('div', '', all.length + t(' 个软件包 · 已检测到 ') + num + t(' 个管理器')),
      el('div', '', data.checked ? t('上次检查更新 ') + when(data.checked) : t('尚未联网检查更新')))
  }

  function group(m) {
    if (groups.has(m.id)) return groups.get(m.id)
    const label = el('span'), versions = el('code')
    const update = button([icon('updates'), label, versions], () => updateManager(manager(m.id)), 'pv-self')
    const count = el('span'), updates = el('strong')
    const title = h('h2', {}, el('i', 'pv-' + m.id), m.name, count, updates, el('span', 'pv-rule'), update)
    const items = h('ul', { role: 'list' })
    const element = h('section', {}, title, items)
    const entry = { element, items, count, updates, update, label, versions }
    groups.set(m.id, entry)
    list.append(element)
    return entry
  }

  function selectPackage(id) {
    selection = id
    body.dataset.open = 'true'
    renderSelection()
    if (getComputedStyle(list).visibility === 'hidden') panel.querySelector('button').focus({ preventScroll: true })
  }

  function row(item) {
    const name = el('b', 'pv-clip', item.name)
    const version = el('code', 'pv-clip'), latest = el('code', 'pv-clip pv-latest'), description = el('span', 'pv-clip pv-desc')
    const copy = h('span', { class: 'pv-copy' }, h('span', { class: 'pv-line' }, name, version, latest), description)
    const control = button([badge(item.manager), copy, el('small', 'pv-kind', item.kind)], () => selectPackage(item.id), 'pv-row')
    return {
      element: h('li', {}, control), control,
      update(value) {
        text(version, value.version)
        text(latest, value.latest ? '↑ ' + value.latest : '')
        text(description, value.description || value.source || value.kind)
      },
    }
  }

  function matches(item, query, name) {
    if (!query) return true
    if (!searchable.has(item)) {
      searchable.set(item, [item.name, item.description, item.version, item.latest, name, item.kind].join(' ').toLowerCase())
    }
    return searchable.get(item).includes(query)
  }

  function renderList() {
    const query = search.value.trim().toLowerCase()
    visible = []
    let managerUpdates = 0
    for (const m of data.managers) {
      const g = group(m)
      const included = scope === 'all' || scope === 'updates' || scope === m.id
      const items = !included ? [] : m.items.filter(i => (scope !== 'updates' || i.latest) && matches(i, query, m.name))
      visible = visible.concat(items)
      const showSelf = included && m.self && (!query || m.name.toLowerCase().includes(query))
      g.element.hidden = !items.length && scope !== m.id && !showSelf
      g.update.hidden = !showSelf
      if (showSelf) {
        managerUpdates++
        text(g.label, t('更新 ') + m.self.label)
        text(g.versions, m.self.current + ' → ' + m.self.latest)
      }
      text(g.count, String(items.length))
      const count = changes(items).length
      text(g.updates, count ? count + t(' 个包可更新') : '')
      rows.setItems(g, items)
    }
    if (list.lastChild !== empty) list.append(empty)
    const current = manager(scope)
    empty.hidden = Boolean(visible.length || managerUpdates)
    text(empty, current?.error || (current?.missing ? t('未在本机找到 ') + current.name : query ? t('未找到匹配的软件包')
      : busy() ? progress || t('正在读取清单…') : scope === 'updates'
        ? data.checked ? t('未发现可用更新') : t('点击「检查更新」查询各软件源。') : t('没有已安装的软件包')))
    count = changes(visible).length
    const updates = updateCounts(count, managerUpdates)
    text(summary, visible.length + t(' 个软件包') + (updates ? ' · ' + updates + t('可更新') : ''))
  }

  function renderSelection() {
    const item = visible.find(i => i.id === selection)
    rows.select(item?.id)
    panel.hidden = !item
    if (!item) {
      delete body.dataset.open
      selection = detailKey = null
      return
    }
    const m = manager(item.manager)
    const key = JSON.stringify([item, m.version, m.warning, m.self, m.selfWarning, data.finder])
    if (detailKey !== key) {
      const top = detailKey && panel.dataset.id === item.id ? panel.scrollTop : 0
      const focus = panel.contains(document.activeElement) && document.activeElement.dataset.control
      detailKey = key
      panel.dataset.id = item.id
      const close = button(icon('close'), closeDetails, 'pv-close')
      close.dataset.control = 'close'
      close.setAttribute('aria-label', t('关闭详情'))
      const info = h('div', { class: 'pv-info' }, badge(m.id),
        h('div', {}, el('h2', '', item.name), el('span', '', m.name + ' · ' + item.kind)), close)
      const self = item.protected && m.self
      const update = button(self ? t('更新 ') + self.label : t('立即更新'),
        () => self ? updateManager(m) : confirmPackages('update', [item]), 'fx-btn fx-btn-primary')
      update.dataset.control = 'update'
      const status = self || item.latest ? h('div', { class: 'pv-upgrade' }, el('strong', '', self ? t('管理器有可用更新') : t('有可用更新')),
        h('div', {}, el('code', '', self ? self.current : item.version), ' → ', h('b', {}, self ? self.latest : item.latest)), update)
        : el('div', 'pv-note', item.note || (item.protected && m.selfWarning) || m.warning || (item.checked ? t('未发现更高版本') : t('尚未联网检查更新')))
      const dl = el('dl')
      const field = (key, value) => { if (value) dl.append(el('dt', '', key), h('dd', {}, value)) }
      field(t('当前版本'), el('code', '', item.version))
      const jump = button(m.name + '  ' + m.version + '  ›', () => {
        if (scope === m.id) closeDetails()
        else selectScope(m.id)
      }, 'pv-jump')
      jump.dataset.control = 'manager'
      field(t('包管理器'), jump)
      if (item.installed) field(t('安装日期'), new Date(item.installed).toLocaleDateString(t.tag, { dateStyle: 'long' }))
      if (item.location) {
        field(t('安装位置'), el('code', '', item.location))
        if (data.finder) {
          const revealButton = button(t('在访达中显示'), () => reveal(item), 'fx-btn fx-btn-sm')
          revealButton.dataset.control = 'reveal'
          dl.lastChild.append(revealButton)
        }
      }
      field(t('来源'), item.source)
      const actions = el('div', 'pv-actions')
      if (/^https?:\/\//i.test(item.homepage)) actions.append(h('a', {
        class: 'fx-btn', href: item.homepage, target: '_blank', rel: 'noopener noreferrer', 'data-control': 'home',
      }, t('打开主页'), icon('link')))
      if (!item.protected) {
        const remove = button(t('卸载软件包'), () => confirmPackages('remove', [item]), 'fx-btn fx-btn-danger')
        remove.dataset.control = 'remove'
        actions.append(remove)
      }
      panel.replaceChildren(info, status, el('p', '', item.description || ''), dl, actions)
      panel.scrollTop = top
      if (focus) panel.querySelector('[data-control="' + focus + '"]')?.focus({ preventScroll: true })
    }
    updateButtons()
  }

  function closeDetails() {
    const previous = selection
    selection = null
    renderSelection()
    rows.focus(previous)
  }

  function showReport() {
    if (!details.length) return
    void confirmModal(node, { title: t('操作详情'), message: details.join('\n\n') })
  }

  function render() {
    const all = data.managers.flatMap(m => m.items)
    const current = manager(scope)
    renderSidebar(all)
    renderList()
    if (first && data.scanned && !progress) {
      first = false
      selection ??= (changes(visible)[0] || visible[0])?.id
    }
    rows.render()
    renderSelection()
    text(heading, labels[scope] || current?.name || t('软件包'))
    renderStatus()
  }

  function updateButtons() {
    refresh.disabled = check.disabled = busy()
    bulk.disabled = busy() || !count
    for (const g of groups.values()) g.update.disabled = busy()
    for (const btn of panel.querySelectorAll('[data-control=update],[data-control=remove]')) btn.disabled = busy()
  }

  let report = ''
  function prepareReport() {
    const issues = data.managers.filter(m => m.error || m.warning || m.selfWarning)
      .map(m => m.name + ' · ' + [m.error, m.warning, m.selfWarning].filter(Boolean).join(' '))
    if (problem) issues.unshift(problem)
    details = [...data.results.map(r => r.name + '  ' + (r.error || t('已完成'))), ...issues]
    const failures = data.results.filter(r => r.error).length
    report = failures ? failures + t(' 项失败') : issues.length ? issues.length + t(' 个管理器异常')
      : data.results.length ? t('已完成 ') + data.results.length + t(' 项') : ''
    notice.disabled = !details.length
    notice.classList.toggle('pv-problem', Boolean(failures || issues.length))
  }

  function renderStatus() {
    updateButtons()
    const message = t(progress)?.replace(/正在(?:卸载|更新) /, verb => t(verb))
    text(notice, message || (problem ? t('请求失败 ›') : report ? report + ' ›' : ''))
  }

  async function confirmPackages(action, items) {
    if (busy() || !items.length) return
    const revision = data.revision
    const remove = action === 'remove'
    const lines = items.map(item => titleOf(manager(item.manager), remove ? { ...item, latest: null } : item))
    const accepted = await confirmModal(node, {
      title: remove ? t('卸载 ') + items[0].name + '？' : t('更新 ') + items.length + t(' 个软件包？'),
      message: remove ? t('将从本机移除此软件包，依赖它的工具可能无法继续工作。')
        : t('将依次更新以下软件包。管理器可能同时更新依赖或执行安装脚本。'),
      content: el('div', 'pv-confirm', lines.join('\n')),
      action: remove ? t('确认卸载') : t('确认更新'), danger: remove,
    })
    if (accepted) await send('action', { revision, action, ids: items.map(i => i.id) })
  }

  async function updateManager(m) {
    if (busy() || !m.self) return
    const revision = data.revision
    const { label, current, latest, command } = m.self
    const hint = command[0] === 'rustup' ? t('将更新当前 Rust 工具链，包括 Cargo 和 rustc。')
      : m.id === 'brew' ? t('将更新 Homebrew 自身和软件包索引。') : t('将通过以下命令更新本机管理器。')
    if (await confirmModal(node, {
      title: t('更新 ') + label + '？', message: current + ' → ' + latest + '\n' + hint,
      content: el('code', 'pv-confirm', command.join(' ')), action: t('确认更新'),
    })) await send('action', { revision, action: 'self', manager: m.id })
  }

  async function checkOnline() {
    if (busy()) return
    if (await confirmModal(node, {
      title: t('检查软件包和管理器更新？'),
      message: t('将通过软件源、GitHub 发布页和 rustup 查询新版。软件源可能收到包名和版本，Cargo 仅向 crates.io 查询已确认来自该站的包名。检查不会安装更新。'),
      content: el('div', 'pv-confirm', data.managers.filter(m => m.version).map(m => m.name).join(' · ')),
      action: t('检查更新'),
    })) await send('refresh', { online: true })
  }

  const post = (path, body) => apiRequest('/package-viewer/' + path, {
    method: 'POST', headers: { 'x-flowx-package-viewer': '1' }, body, signal,
  })
  async function reveal(item) {
    try { await post('reveal', { revision: data.revision, id: item.id }) }
    catch (error) { if (!signal.aborted) void confirmModal(node, { title: t('无法打开位置'), message: error.message }) }
  }

  async function send(path, body) {
    if (pending || signal.aborted) return
    const id = ++requestId
    const previousProblem = problem
    clearTimeout(timer)
    let changed = false
    if (path) {
      pending = true
      updateButtons()
    }
    try {
      let status = path ? await post(path, body) : await apiRequest('/package-viewer/status', { signal })
      if (!path && !status.revision && !status.progress && !status.error && id === requestId) {
        status = await post('refresh', {})
      }
      if (id !== requestId || signal.aborted) return
      if (status.revision && status.revision !== data.revision) {
        const snapshot = await apiRequest('/package-viewer', { signal })
        if (id !== requestId || signal.aborted) return
        data = snapshot
        changed = true
      }
      // The worker can finish between the status read and the snapshot request.
      progress = changed && data.revision !== status.revision ? data.progress : status.progress
      problem = status.error || ''
    } catch (error) {
      if (id !== requestId || signal.aborted) return
      progress = ''
      problem = error.message
      if (path) void confirmModal(node, { title: t('操作失败'), message: error.message })
    } finally {
      if (id === requestId && !signal.aborted) {
        pending = false
        if (changed || previousProblem !== problem) prepareReport()
        if (changed) render()
        else renderStatus()
        if (progress && !document.hidden) timer = setTimeout(() => send(), 650)
      }
    }
  }

  search.oninput = () => { list.scrollTop = 0; render() }
  node.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !panel.hidden && e.target !== search) closeDetails()
  })
  const resume = () => { if (!document.hidden) void send() }
  window.addEventListener('focus', resume, { signal })
  document.addEventListener('visibilitychange', resume, { signal })
  void send()
  const offLocale = t.subscribe(() => {
    nav.setAttribute('aria-label', t('软件包筛选'))
    side.firstChild.textContent = t('包管理器')
    search.placeholder = t('搜索软件包')
    search.setAttribute('aria-label', search.placeholder)
    refresh.title = t('刷新本机清单')
    refresh.setAttribute('aria-label', refresh.title)
    check.textContent = t('检查更新')
    bulk.textContent = t('一键更新')
    bulk.title = t('一键更新当前列表中的软件包')
    panel.setAttribute('aria-label', t('软件包详情'))
    detailKey = undefined
    prepareReport()
    render()
  })
  return { node, dispose() { offLocale(); lifetime.abort(); clearTimeout(timer); side.remove() } }
}
