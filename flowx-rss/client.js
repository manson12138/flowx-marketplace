import { t } from './client.modules/locale.js'
import { apiRequest, themePalette } from '@flowx/client-modules/ui'
import { confirmModal } from '@flowx/client-modules/modal'

export { t as translate }
export const inject = ['slots', 'shell']

function unreadBadge(count) {
  if (!count) return null
  const badge = el('span', count > 99 ? '99+' : String(count), 'rss-badge')
  badge.title = count + t(' 篇未读')
  badge.setAttribute('role', 'status')
  badge.setAttribute('aria-label', badge.title)
  badge.style.cssText = `
    position:absolute; top:${count > 9 ? -3 : 1}px; right:0; pointer-events:none; border-radius:99px;
    min-width:14px; padding:0 3px; line-height:14px; font-size:10px; font-weight:600;
    font-variant-numeric:tabular-nums; background:var(--fx-red); color:var(--fx-inverse)`
  return badge
}

export function apply(ctx) {
  const lifetime = new AbortController()
  const changes = new BroadcastChannel('flowx-rss')
  let view, timer, reading, count
  let writing = false, syncPending = false

  function show(data) {
    if (count !== data.unread) {
      count = data.unread
      ctx.shell.setPageBadge('rss', unreadBadge(count))
    }
    clearTimeout(timer)
    if (data.checkAfterMs) timer = setTimeout(sync, data.checkAfterMs)
  }

  // Read the host cache only. Even a window that never mounts RSS gets a badge.
  async function sync() {
    if (writing) {
      syncPending = true
      return
    }
    reading?.abort()
    reading = new AbortController()
    const { signal } = reading
    try {
      const data = await apiRequest(view ? '/rss' : '/rss/status', { signal, cache: 'no-store' })
      if (signal.aborted) return
      show(data)
      if (data.feeds) view?.receive(data)
    } catch (error) {
      if (signal.aborted) return
      view?.error(error)
      clearTimeout(timer)
      timer = setTimeout(sync, 60_000)
    }
  }

  async function save(path, body, method = 'POST') {
    if (writing) return
    reading?.abort()
    writing = true
    const target = view
    const { signal } = lifetime
    try {
      const data = await apiRequest('/rss/' + path, { signal, method, body })
      if (signal.aborted) return
      show(data)
      view?.receive(data, view === target && path === 'feeds')
      changes.postMessage('changed')
    } catch (error) {
      if (!signal.aborted) view?.error(error)
    } finally {
      writing = false
      if (syncPending && !signal.aborted) {
        syncPending = false
        void sync()
      }
    }
  }

  ctx.shell.registerPage({
    id: 'rss', label: 'RSS', order: 31, sidebar: true,
    iconPath: 'M4 5a15 15 0 0 1 15 15M4 11a9 9 0 0 1 9 9M6 18a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  }, props => {
    const current = page(props, save)
    view = current
    void sync()
    return {
      node: current.node,
      dispose() {
        current.dispose()
        if (view === current) view = undefined
      },
    }
  })
  ctx.on('locale/change', () => view?.translate())
  ctx.on('invalidate', key => { if (!key) void sync() })
  ctx.effect(() => {
    changes.onmessage = sync
    const resume = () => { if (!document.hidden) void sync() }
    document.addEventListener('visibilitychange', resume)
    if (!view) void sync()
    return () => {
      document.removeEventListener('visibilitychange', resume)
      changes.close()
      clearTimeout(timer)
      reading?.abort()
      lifetime.abort()
      ctx.shell.setPageBadge('rss', null)
    }
  })
}

function el(tag, text, cls) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (cls) node.className = cls
  return node
}

function page({ sidebar, closeSidebar }, save) {
  const node = el('section', '', 'fx-settings rss-page')
  const side = el('div', '', 'rss-side')
  side.innerHTML = `
    <form><label for="rss-new">${t('订阅地址')}</label><input id="rss-new" type="url" required placeholder="https://…/feed.xml">
      <button class="fx-btn fx-btn-primary">${t('添加订阅')}</button></form>
    <div role="alert"></div>
    <button type="button" class="fx-trigger-switch rss-auto" role="switch" aria-checked="true" aria-disabled="false" disabled>
      ${t('每天零点自动刷新')}<span class="fx-switch-track" aria-hidden="true"></span>
    </button>
    <div class="fx-side-heading">${t('我的订阅')}</div><nav></nav>`
  sidebar.append(side)
  node.innerHTML = `
    <style>
      ${themePalette({
        'rss-highlight': ['#b64a12', '#ffa673'],
      })}
      .rss-side { padding: 8px 4px; display:flex; flex-direction:column; max-height:100%; font-size:13px }
      .rss-side form { display:grid; gap:9px; margin:0 4px 8px }
      .rss-side form button { justify-content:center }
      .rss-side .rss-auto { position:static; align-items:center; justify-content:space-between; font-size:13px; color:var(--fx-label) }
      .rss-side nav { overflow:auto; min-height:0; scrollbar-gutter:stable }
      .rss-side nav button span:first-child { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
      .rss-side nav button span+span { margin-left:auto; color:var(--fx-muted); font-size:12px }
      .rss-page input,.rss-side input { min-width:0; padding:9px 12px; border-radius:9px; border:1px solid var(--fx-border); background:var(--fx-panel-2); color:var(--fx-ink) }
      .rss-page header,.rss-tools,.rss-page article div { display:flex; align-items:center; gap:9px; flex-wrap:wrap }
      .rss-page h1 { flex:1; min-width:140px; overflow-wrap:anywhere }
      .rss-page [role=alert],.rss-side [role=alert] { color:var(--fx-red); line-height:1.65; overflow-wrap:anywhere; font-size:13px }
      .rss-page [role=alert]:not(:empty) { margin:14px 0 }
      .rss-tools { margin:22px 0 10px }
      .rss-tools input { flex:1; min-width:120px }
      .rss-page .fx-btn[aria-pressed=true] { color:var(--fx-inverse); background:var(--fx-ink) }
      .rss-page [aria-disabled=true] { cursor:default; opacity:.55 }
      .rss-page article { padding:19px 0; border-top:1px solid var(--fx-border); overflow-wrap:anywhere }
      .rss-page article div { font-size:12px; color:var(--fx-muted); margin-bottom:6px }
      .rss-page article h2 { font-size:17px; margin:0; line-height:1.55 }
      .rss-page article a { color:inherit; text-decoration:none }
      .rss-page article a:hover { text-decoration:underline }
      .rss-page article button { margin-left:auto; cursor:pointer; background:none; border:0; color:inherit; padding:5px }
      .rss-page article b { color:var(--fx-rss-highlight); font-weight:550 }
      .rss-read h2 { color:var(--fx-muted) }
      .rss-page article p { font-size:13px; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden }
      .rss-empty { padding:44px 10px; text-align:center }
      .rss-page [hidden] { display:none }
    </style>
    <div class="fx-settings-inner">
      <header><h1>${t('全部文章')}</h1><button class="fx-btn" data-remove hidden>${t('取消订阅')}</button><button class="fx-btn" data-refresh disabled>${t('刷新订阅')}</button></header>
      <p data-info role="status"></p><div role="alert"></div>
      <div class="rss-tools"><button class="fx-btn" aria-pressed="false">${t('只看未读')}</button>
        <input type="search" aria-label="${t('搜索文章')}" placeholder="${t('搜索标题或摘要')}"><button class="fx-btn" data-read disabled>${t('全部标为已读')}</button></div>
      <div data-list></div><button class="fx-btn" data-more hidden>${t('显示更多')}</button>
    </div>`
  const get = selector => node.querySelector(selector)
  const automatic = side.querySelector('.rss-auto')
  const nav = side.querySelector('nav')
  const input = side.querySelector('input')
  const search = get('input')
  const unread = get('[aria-pressed]')
  const list = get('[data-list]')
  let feeds = [], selected = '', busy = false, limit = 30, visible = []

  function select(id) {
    closeSidebar()
    if (selected === id) return
    selected = id
    search.value = ''
    limit = 30
    node.scrollTop = 0
    render()
  }
  function render() {
    const rows = new Map([...nav.children].map(row => [row.dataset.id, row]))
    const buttons = []
    for (const feed of [{ id: '', title: t('全部文章'), items: feeds.flatMap(f => f.items) }, ...feeds]) {
      let button = rows.get(feed.id)
      if (!button) {
        button = el('button', '', 'fx-side-row')
        button.dataset.id = feed.id
        button.append(el('span'), el('span'))
        button.onclick = () => select(feed.id)
      }
      button.firstChild.textContent = feed.title
      button.lastChild.textContent = String(feed.items.filter(item => !item.read).length)
      button.title = feed.url || feed.title
      if (selected === feed.id) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
      buttons.push(button)
    }
    reconcile(nav, buttons)
    const sources = feeds.filter(feed => !selected || feed.id === selected)
    get('h1').textContent = selected ? sources[0]?.title || t('订阅') : t('全部文章')
    get('[data-remove]').hidden = !selected
    get('[role=alert]').textContent = sources.filter(f => f.error).map(f => f.title + t(' 刷新失败，保留上次结果。') + f.error).join(' · ')
    const text = search.value.trim().toLowerCase()
    const items = sources.flatMap(f => f.items)
    visible = items.filter(item => (!item.read || unread.getAttribute('aria-pressed') === 'false') &&
      (item.title + ' ' + item.summary).toLowerCase().includes(text)).sort((a,b) => b.publishedAt.localeCompare(a.publishedAt))
    get('[data-info]').textContent = sources.length + t(' 个来源 · ') + visible.length + t(' 篇文章 · ') +
      visible.filter(item => !item.read).length + t(' 篇未读')
    const articles = new Map([...list.children].map(row => [row.dataset.id, row]))
    const next = []
    if (!visible.length) next.push(el('p', feeds.length ? t('没有符合条件的文章') : t('在侧栏粘贴 RSS 或 Atom 地址，开始阅读。'), 'rss-empty'))
    for (const item of visible.slice(0, limit)) {
      let article = articles.get(item.id)
      if (!article || article.querySelector('h2 a')?.getAttribute('href') !== (item.url || undefined)) {
        article = el('article')
        article.dataset.id = item.id
        const meta = el('div')
        meta.append(el('b'), el('span'), el('span'), el('button'))
        const heading = el('h2')
        const link = el(item.url ? 'a' : 'span')
        if (item.url) {
          link.href = item.url
          link.target = '_blank'
          link.rel = 'noopener noreferrer'
        }
        heading.append(link)
        article.append(meta, heading, el('p'))
      }
      article.classList.toggle('rss-read', item.read)
      const [meta, heading, summary] = article.children
      const [source, author, date, action] = meta.children
      source.textContent = item.source
      author.textContent = item.author
      date.textContent = item.publishedAt && new Date(item.publishedAt).toLocaleString(t.tag)
      action.textContent = item.read ? t('标为未读') : t('标为已读')
      action.onclick = () => mark([item.id], !item.read)
      heading.firstChild.textContent = item.title
      if (item.url) heading.firstChild.onclick = () => { if (!item.read) void mark([item.id], true) }
      summary.textContent = item.summary
      next.push(article)
    }
    reconcile(list, next)
    get('[data-more]').hidden = visible.length <= limit
    get('[data-read]').disabled = !visible.some(item => !item.read)
    get('[data-refresh]').disabled = !feeds.length
  }

  function receive(data, added) {
    feeds = data.feeds
    automatic.disabled = false
    automatic.setAttribute('aria-checked', String(data.autoRefresh))
    side.querySelector('[role=alert]').textContent = ''
    if (added) {
      input.value = ''
      return select(feeds.at(-1).id)
    }
    if (!feeds.some(f => f.id === selected)) selected = ''
    render()
  }

  function setBusy(value) {
    busy = value
    node.setAttribute('aria-busy', String(value))
    automatic.setAttribute('aria-disabled', String(value))
    for (const button of node.querySelectorAll('[data-remove], [data-refresh], [data-read], article button')) {
      if (value) button.setAttribute('aria-disabled', 'true')
      else button.removeAttribute('aria-disabled')
    }
    side.querySelector('form button').disabled = input.disabled = value
  }
  async function update(path, body, method) {
    if (busy) return
    setBusy(true)
    if (path === 'refresh') get('[data-refresh]').textContent = t('正在刷新')
    side.querySelector('[role=alert]').textContent = ''
    try {
      await save(path, body, method)
    } finally {
      setBusy(false)
      get('[data-refresh]').textContent = t('刷新订阅')
    }
  }
  automatic.onclick = () => update('settings', { autoRefresh: automatic.getAttribute('aria-checked') !== 'true' })
  const mark = (ids, read) => update('read', { ids, read })
  side.querySelector('form').onsubmit = event => { event.preventDefault(); void update('feeds', { url: input.value.trim() }) }
  get('[data-remove]').onclick = async () => {
    if (busy) return
    const id = selected
    if (await confirmModal(node, { title: t('取消订阅'), message: t('移除这个订阅源及其文章？'), action: t('确认移除'), danger: true })) {
      void update('feeds/' + id, undefined, 'DELETE')
    }
  }
  get('[data-refresh]').onclick = () => update('refresh')
  get('[data-read]').onclick = () => mark(visible.map(item => item.id), true)
  get('[data-more]').onclick = () => { limit += 30; render() }
  unread.onclick = () => { unread.setAttribute('aria-pressed', String(unread.getAttribute('aria-pressed') !== 'true')); render() }
  search.oninput = () => { limit = 30; render() }
  return {
    node, receive,
    translate() {
      const top = node.scrollTop
      const sideTop = nav.scrollTop
      side.querySelector('label').textContent = t('订阅地址')
      side.querySelector('form button').textContent = t('添加订阅')
      automatic.firstChild.data = t('每天零点自动刷新')
      side.querySelector('.fx-side-heading').textContent = t('我的订阅')
      search.setAttribute('aria-label', t('搜索文章'))
      search.placeholder = t('搜索标题或摘要')
      unread.textContent = t('只看未读')
      get('[data-remove]').textContent = t('取消订阅')
      get('[data-refresh]').textContent = t('刷新订阅')
      get('[data-read]').textContent = t('全部标为已读')
      get('[data-more]').textContent = t('显示更多')
      render()
      nav.scrollTop = sideTop
      node.scrollTop = top
    },
    error(error) { side.querySelector('[role=alert]').textContent = error.message },
    dispose() { side.remove() },
  }
}

// Keep existing controls mounted while a background snapshot is applied.
function reconcile(container, children) {
  const keep = new Set(children)
  for (const child of [...container.children]) if (!keep.has(child)) child.remove()
  let cursor = container.firstChild
  for (const child of children) {
    if (child === cursor) cursor = cursor.nextSibling
    else container.insertBefore(child, cursor)
  }
}
