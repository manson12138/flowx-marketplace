import { t } from './client.modules/locale.js'
import { nodeView } from './client.modules/fields.js'

// The marketplace manifest uses the original category name.
export function translate(source) {
  return typeof source === 'string' ? t(source.replace(/^在 Apps /, '在「应用」')) : source
}

export const inject = []

export function apply(ctx) {
  ctx.provide('apps.view.tmm', details)
  ctx.provide('workbench.nodes.flowx-tmm', nodeView)
}

const CSS = `
.fx-tmm-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.fx-tmm-head .fx-apps-info { flex-basis: 110px; }
.fx-tmm-info { margin: 0; background: var(--fx-card); border-radius: 15px; border: 1px solid var(--fx-border); padding: 0 18px; }
.fx-tmm-info > div { display: grid; grid-template-columns: 105px minmax(0, 1fr); align-items: center; gap: 12px; padding: 15px 0; }
.fx-tmm-info > div + div { border-top: 1px solid var(--fx-border); }
.fx-tmm-info dt { color: var(--fx-muted); font-size: 13px; }
.fx-tmm-info dd { margin: 0; overflow-wrap: anywhere; user-select: text; }
.fx-tmm-info dd:has(code) { display: flex; align-items: center; gap: 12px; }
.fx-tmm-info code { flex: 1; min-width: 0; font: 13px/1.6 var(--fx-mono); }
@container (max-width: 440px) {
  .fx-tmm-info > div { grid-template-columns: 1fr; gap: 5px; }
}
`

function details({ app, el, button, icon, post, manage, probe }) {
  const node = el('section', 'fx-tmm')
  const head = el('header', 'fx-tmm-head')
  const title = el('div', 'fx-apps-info')
  title.append(el('h1', '', app.name), el('div', 'fx-apps-state connected', t('已连接')))
  const refresh = button(t('刷新'), '', async () => {
    refresh.disabled = true
    refresh.textContent = t('刷新中…')
    await probe()
    refresh.disabled = false
    refresh.textContent = t('刷新')
  })
  head.append(icon(app.icon), title, refresh, button(t('管理'), '', manage))
  const body = el('div', '', t('正在读取账号信息…'))
  body.setAttribute('aria-live', 'polite')
  node.append(el('style', '', CSS), head, el('h2', '', t('基本信息')), body)
  let profile, disposed = false

  function row(label, ...content) {
    const line = el('div')
    const value = el('dd')
    value.append(...content)
    line.append(el('dt', '', label), value)
    return line
  }

  function render({ nickname, environment, chats, dataDir }) {
    const info = el('dl', 'fx-tmm-info')
    const path = el('code', '', dataDir)
    const copy = button(t('复制'), 'fx-btn-sm', async () => {
      try {
        await window.navigator.clipboard.writeText(dataDir)
        copy.textContent = t('已复制')
      } catch {
        window.getSelection()?.selectAllChildren(path)
        copy.textContent = t('请手动复制')
      }
    })
    copy.setAttribute('aria-label', t('复制数据目录'))
    info.append(row(t('登录用户'), nickname), row(t('环境'), environment),
      row(t('本机会话'), chats ? chats.groups + t(' 个群聊 · ') + chats.direct + t(' 个单聊') : t('暂时无法读取，请重新检测连接')),
      row(t('数据目录'), path, copy))
    body.replaceChildren(info)
  }

  async function load() {
    try {
      const { ok, result } = await post(app, 'profile')
      if (disposed) return
      if (ok) { profile = result; render(result) }
      else body.replaceChildren(el('p', '', result.error?.message || t('无法读取账号信息，请重试。')))
    } catch {
      if (!disposed) body.replaceChildren(el('p', '', t('无法读取账号信息，请检查连接后刷新。')))
    }
  }

  load()
  function translate() {
    title.lastChild.textContent = t('已连接')
    refresh.textContent = refresh.disabled ? t('刷新中…') : t('刷新')
    head.lastChild.textContent = t('管理')
    node.querySelector('h2').textContent = t('基本信息')
    if (profile) render(profile)
  }
  return { node, translate, dispose() { disposed = true; node.remove() } }
}
