import path from 'node:path'
import { dataDir as makeDataDir, defaultDataRoot } from '../util/path.js'

const silentLogger = {
  info() {},
  warn() {},
  error() {},
}

/**
 * FlowX 节点自己的项目目录来自节点参数 cwd，其次来自页面保存的默认项目目录。
 * 浏览器页面请求没有工作目录，此时用主机进程目录解析数据目录，并在诊断里标记为未指定项目。
 */
export function createFlowxRuntime({ settings, cwd, platform = process.platform, env = process.env, signal }) {
  const configured = typeof cwd === 'string' ? cwd.trim() : ''
  const fallback = typeof settings.workspaceDir === 'string' ? settings.workspaceDir.trim() : ''
  const projectCwd = path.resolve(configured || fallback || process.cwd())
  const hasProject = configured.length > 0 || fallback.length > 0
  const dataRoot = settings.dataDir ? path.resolve(projectCwd, settings.dataDir) : defaultDataRoot(env)
  const screenshotRoot = settings.screenshotDir ? path.resolve(projectCwd, settings.screenshotDir) : undefined
  const derivedRoot = settings.derivedDataDir ? path.resolve(projectCwd, settings.derivedDataDir) : undefined
  return {
    cwd: projectCwd,
    session: hasProject,
    settings,
    env,
    platform,
    logger: silentLogger,
    signal,
    dataRoot,
    writeRoots: [...new Set([
      dataRoot,
      ...(screenshotRoot ? [screenshotRoot] : []),
      ...(derivedRoot ? [derivedRoot] : []),
    ])],
    screenshots: () => makeDataDir(screenshotRoot ?? dataRoot, ...(screenshotRoot ? [] : ['screenshots'])),
    buildLogs: () => makeDataDir(dataRoot, 'logs'),
    derivedData: key => makeDataDir(derivedRoot ?? path.join(dataRoot, 'DerivedData'), ...(key ? [key] : [])),
  }
}
