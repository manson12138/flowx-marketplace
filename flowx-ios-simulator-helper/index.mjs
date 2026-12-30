import { registerNodes } from './lib/flowx/nodes.js'
import { loadSettings, saveSettings, settingsGroups, SettingsValidationError } from './lib/flowx/settings-store.js'
import { createFlowxRuntime } from './lib/flowx/runtime.js'
import { hostInfo } from './lib/providers/host.js'
import { inventory, preflight } from './lib/providers/preflight.js'

export const inject = ['nodes', 'server']

const BASE = '/api/ios-simulator-helper'
const PLUGIN = 'flowx-ios-simulator-helper'

function fail(request, status, code, message) {
  const response = request.response
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify({ error: { code, message } }))
}

function failure(error) {
  if (error instanceof SettingsValidationError) return { status: 400, code: error.code, message: error.message }
  if (error?.code === 'SETTINGS_CONFLICT') return { status: 409, code: error.code, message: error.message }
  return { status: 500, code: 'IOS_SIMULATOR_FAILED', message: '操作失败，请确认 FlowX 主机仍在运行后重试' }
}

function requestRuntime(ctx) {
  const { settings } = loadSettings(ctx)
  return createFlowxRuntime({ settings })
}

export function apply(ctx) {
  registerNodes(ctx)

  ctx.server.route('GET', `${BASE}/settings`, () => {
    const { settings, revision } = loadSettings(ctx)
    return {
      plugin: PLUGIN,
      revision,
      settings,
      groups: settingsGroups(),
      host: { ...hostInfo(), node: process.version },
    }
  })

  ctx.server.route('POST', `${BASE}/settings`, (request) => {
    try {
      const body = request.body
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new SettingsValidationError('请求必须包含设置对象和版本号')
      }
      return saveSettings(ctx, body.settings, body.revision)
    } catch (error) {
      const detail = failure(error)
      fail(request, detail.status, detail.code, detail.message)
      return undefined
    }
  })

  ctx.server.route('GET', `${BASE}/status`, async (request) => {
    try {
      return await preflight(requestRuntime(ctx))
    } catch (error) {
      const detail = failure(error)
      fail(request, detail.status, detail.code, detail.message)
      return undefined
    }
  })

  ctx.server.route('GET', `${BASE}/inventory`, async (request) => {
    try {
      const results = await inventory(requestRuntime(ctx))
      return { ...results, revision: loadSettings(ctx).revision }
    } catch (error) {
      const detail = failure(error)
      fail(request, detail.status, detail.code, detail.message)
      return undefined
    }
  })
}
