import { t } from './locale.js'
import { apiRequest, h } from '@flowx/client-modules/ui'
import { dropdown } from '@flowx/client-modules/dropdown'
export const nodeView = {
  hideFieldKeys: true,
  summary(node) {
    const config = node.config || {}
    const chat = node.fieldLabels?.chatId?.label !== config.chatId && node.fieldLabels?.chatId?.label
    const content = node.type === 'tmm.card' ? config.title : node.type === 'tmm.receive'
      ? (config.replyTo ? t('等待关联回复') : config.filter || t('等待新消息')) : config.messageType === 'image' ? t('图片') : config.text
    return [chat, content].filter(Boolean).join(' · ')
  },
  field({ node, key, property, value, field, changed, picker, upstream }) {
    if (node.type === 'tmm.receive' && key === 'chatId' && node.config?.replyTo) field.style.display = 'none'
    if (property.editor === 'tmm-members') return memberField(node, value, field, changed, picker)
    if (property.editor === 'tmm-actions') return actionFields(value, changed)
    if (property.editor === 'tmm-reply') return [replyField(upstream(), value)]
  },
  optionValues({ node, key, upstream }) {
    if (key !== 'sender' || !node.config?.replyTo) return
    const source = upstream().find(({ node: from }) => '{{' + from.id + '}}' === node.config.replyTo.message)
    if (!source?.node.config?.chatId) throw new Error(t('请先在关联节点选择会话'))
    return { chatId: source.node.config.chatId }
  },
  resetFields({ node, key, value, previous }) {
    if (node.type !== 'tmm.receive' || key !== 'replyTo') return
    const reset = []
    if (value) reset.push('chatId')
    if (previous?.message !== value?.message) reset.push('sender')
    return reset
  },
}

function actionFields(value, changed) {
  const data = h('input', { type: 'hidden', 'data-config-key': 'actions', 'data-config-kind': 'smart' })
  const rows = h('div', { class: 'fx-output-rows' })
  const error = h('div', { class: 'fx-field-error' })
  const add = h('button', { type: 'button', class: 'fx-btn fx-btn-sm', text: t('＋ 添加按钮'), onclick() {
    // Replacing a removed button must not silently relink a downstream wait.
    const labels = new Set(values().map(item => item.label))
    let n = 1
    while (labels.has(t('按钮 ') + n)) n++
    const id = 'a' + Array.from(crypto.getRandomValues(new Uint8Array(8)), v => v.toString(16).padStart(2, '0')).join('')
    const label = append({ id, label: t('按钮 ') + n })
    save()
    label.select()
  } })
  function values() {
    return Array.from(rows.children, row => ({ id: row.dataset.tmmButton, label: row.querySelector('input').value }))
  }
  function validate(items) {
    add.disabled = items.length >= 4
    error.textContent = items.some(a => !a.label.trim()) ? t('请填写按钮文字') : ''
  }
  function save(event) {
    const items = values()
    validate(items)
    data.value = items.length ? JSON.stringify(items) : ''
    if (event?.type === 'input') data.dispatchEvent(new data.ownerDocument.defaultView.Event('input', { bubbles: true }))
    else changed(data)
  }
  function append(item) {
    const attrs = { class: 'fx-input', oninput: save, onchange: save }
    const label = h('input', { ...attrs, 'aria-label': t('按钮文字'), placeholder: t('按钮文字'), maxlength: 20, value: item.label })
    rows.append(h('div', { class: 'fx-field-row', 'data-tmm-button': item.id }, label,
      h('button', { type: 'button', class: 'fx-mini', text: t('移除'), onclick() { label.parentElement.remove(); save() } })))
    return label
  }
  if (Array.isArray(value)) for (const item of value) append(item || {})
  validate(values())
  return [rows, data, error, add]
}

function replyField(upstream, value) {
  const options = [['', t('不关联，等待新消息')]]
  const names = new Map()
  for (const { node, title } of upstream) {
    if (!['tmm.send', 'tmm.card'].includes(node.type)) continue
    const caption = node.type === 'tmm.card' ? node.config?.title : node.config?.text
    const chat = node.fieldLabels?.chatId
    const captionText = [title, chat?.value !== chat?.label && chat?.label, caption?.slice?.(0, 24)]
      .filter(Boolean).join(' · ')
    const n = (names.get(captionText) || 0) + 1
    names.set(captionText, n)
    const name = captionText + (n > 1 ? ' (' + n + ')' : '') + ' · '
    const message = '{{' + node.id + '}}'
    const actions = node.type === 'tmm.card' ? node.config?.actions : undefined
    options.push([JSON.stringify({ message }), name + (actions?.length ? t('任意按钮') : t('引用回复'))])
    if (Array.isArray(actions)) for (const item of actions) {
      if (item?.id) options.push([JSON.stringify({ message, action: item.id }), name + item.label])
    }
  }
  const selected = value ? JSON.stringify({ message: value.message, action: value.action }) : ''
  if (selected && !options.some(([id]) => id === selected)) options.push([selected, t('关联已失效，请重新选择'), true])
  const control = dropdown({ label: t('关联发送'), options, value: selected })
  control.dataset.configKey = 'replyTo'
  control.dataset.configKind = 'smart'
  return control
}

function memberField(node, value, field, changed, picker) {
  const selected = new Set(Array.isArray(value) ? value : [])
  const labels = new Map()
  const data = h('input', { type: 'hidden', 'data-config-key': 'members', 'data-config-kind': 'smart' })
  const rows = h('div', { class: 'fx-output-rows' })
  function save() {
    data.value = selected.size ? JSON.stringify([...selected]) : ''
    render()
    changed(data)
  }
  function render() {
    rows.replaceChildren(...Array.from(selected, id => h('div', { class: 'fx-field-row' },
      h('span', { text: labels.get(id) || t('已选择的成员') }),
      h('button', { type: 'button', class: 'fx-mini', text: t('移除'), onclick() { selected.delete(id); save() } }))))
  }
  async function load() {
    if (!node.config?.chatId) throw new Error(t('请先选择会话'))
    const page = await apiRequest('/apps/tmm/options', { method: 'POST', headers: { 'x-flowx-apps': '1' },
      body: { field: 'members', chatId: node.config.chatId } })
    for (const item of page.items) labels.set(item.value, item.label)
    render()
    return { items: page.items.filter(item => !selected.has(item.value)) }
  }
  const add = h('button', { type: 'button', class: 'fx-btn fx-btn-sm', text: t('＋ 选择成员'), onclick() {
    picker(field, add, t('搜索成员'), load, item => { selected.add(item.value); save() }, false, true)
  } })
  render()
  if (selected.size) void load().catch(() => {})
  return [rows, data, add]
}
