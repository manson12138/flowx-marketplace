import { FIELD_GROUPS, FIELDS, readSettings } from '../settings.js'
import { MESSAGES } from '../i18n.js'

/** FlowX 存储键：原始设置与并发版本同存一条 JSON。 */
export const SETTINGS_KEY = 'settings'
const MAX_TEXT = 4096
const MAX_MULTILINE = 20000
const MAX_INTEGER = 2_147_483_647

export class SettingsValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'SettingsValidationError'
    this.code = 'INVALID_SETTINGS'
  }
}

function defaults() {
  return Object.fromEntries([...FIELDS].map(([key, field]) => [key, field.default]))
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 把存储里的原始值投影为页面和节点实际使用的值。
 * 旧版本或手工写入的数据缺少字段时补齐默认值，不让一个字段阻断整个插件。
 */
export function loadSettings(ctx) {
  const stored = ctx.storage.get(SETTINGS_KEY)
  const raw = isPlainObject(stored) && isPlainObject(stored.values) ? stored.values : {}
  const revision = isPlainObject(stored) && Number.isSafeInteger(stored.revision) && stored.revision >= 0
    ? stored.revision
    : 0
  return { settings: readSettings(raw, process.env), revision }
}

/** 读取节点执行所需的设置，读取失败时使用默认值。 */
export function readNodeSettings(ctx) {
  return loadSettings(ctx).settings
}

/**
 * 校验页面提交的完整设置。未知字段直接拒绝，避免把旧版页面遗留的键写进存储。
 * 数值必须是范围内的整数，文本和选择值沿用字段表声明的类型。
 */
export function validateSettings(input) {
  if (!isPlainObject(input)) throw new SettingsValidationError('设置必须是 JSON 对象')
  const out = defaults()
  for (const key of Object.keys(input)) {
    if (!FIELDS.has(key)) throw new SettingsValidationError(`未知设置项：${key}`)
  }
  for (const [key, field] of FIELDS) {
    if (!(key in input)) continue
    const value = input[key]
    switch (field.kind) {
      case 'boolean':
        if (typeof value !== 'boolean') throw new SettingsValidationError(`${field.label.zh}必须是布尔值`)
        break
      case 'number': {
        const min = field.min ?? 1
        const max = Math.min(field.max ?? MAX_INTEGER, MAX_INTEGER)
        if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
          throw new SettingsValidationError(`${field.label.zh}必须是 ${min} 到 ${max} 之间的整数`)
        }
        break
      }
      case 'select':
        if (typeof value !== 'string' || !field.options.includes(value)) {
          throw new SettingsValidationError(`${field.label.zh}不是支持的值`)
        }
        break
      case 'multiline':
        if (typeof value !== 'string' || value.length > MAX_MULTILINE) {
          throw new SettingsValidationError(`${field.label.zh}必须是不超过 ${MAX_MULTILINE} 个字符的文本`)
        }
        break
      default:
        if (typeof value !== 'string' || value.length > MAX_TEXT) {
          throw new SettingsValidationError(`${field.label.zh}必须是不超过 ${MAX_TEXT} 个字符的文本`)
        }
    }
    out[key] = value
  }
  return out
}

/** 保存完整设置；revision 不一致时拒绝覆盖另一个窗口的修改。 */
export function saveSettings(ctx, input, expectedRevision) {
  const current = loadSettings(ctx)
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== current.revision) {
    const error = new Error('设置已在其他窗口更新，请重新加载后再保存')
    error.code = 'SETTINGS_CONFLICT'
    throw error
  }
  const values = validateSettings(input)
  const revision = current.revision + 1
  ctx.storage.set(SETTINGS_KEY, { values, revision })
  return { settings: readSettings(values, process.env), revision }
}

function localized(text) {
  return text ?? { zh: '', en: '' }
}

function optionLabel(key, value) {
  const labels = {}
  for (const language of ['zh', 'en']) {
    labels[language] = MESSAGES[language][`option.${key}.${value}`] ?? value
  }
  return labels
}

/**
 * 页面通过该结构渲染设置表单，不需要在浏览器里复制一份字段表。
 * 只发送展示所需的非敏感字段元数据。
 */
export function settingsGroups() {
  return FIELD_GROUPS.map(group => ({
    id: group.id,
    title: localized(group.title),
    hint: localized(group.hint),
    fields: group.fields.map(field => ({
      key: field.key,
      kind: field.kind,
      label: localized(field.label),
      hint: localized(field.hint),
      placeholder: field.placeholder ? localized(field.placeholder) : undefined,
      default: field.default,
      ...(field.min === undefined ? {} : { min: field.min }),
      ...(field.max === undefined ? {} : { max: field.max }),
      ...(field.kind === 'select'
        ? { options: field.options.map(value => ({ value, label: optionLabel(field.key, value) })) }
        : {}),
      ...(field.kind === 'discovery' ? { suggest: field.suggest } : {}),
    })),
  }))
}
