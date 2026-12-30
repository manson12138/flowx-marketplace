import { inside, readablePath } from '../util/path.js'
import { withAbortSignal } from '../util/run.js'
import { createFlowxRuntime } from './runtime.js'
import { readNodeSettings } from './settings-store.js'
import * as buildProvider from '../providers/build.js'
import * as logsProvider from '../providers/logs.js'
import * as preflightProvider from '../providers/preflight.js'
import * as projectProvider from '../providers/project.js'
import * as screenshotProvider from '../providers/screenshot.js'
import * as simProvider from '../providers/sim.js'
import * as uiProvider from '../providers/ui.js'

const BUTTONS = [...uiProvider.UI_BUTTONS]

function message(error) {
  return error instanceof Error ? error.message : String(error)
}

function requiredText(value, name) {
  const text = String(value ?? '').trim()
  if (text.length === 0) throw new Error(`${name} 不能为空`)
  return text
}

function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value))
}

/**
 * 每个节点执行时重新读取 FlowX 存储中的设置，因此在页面保存后下一次运行立即生效。
 * 节点显式 cwd 优先于页面默认项目目录；取消信号会终止正在运行的子进程。
 */
async function executeNode(ctx, name, input, exec, work) {
  if (exec.signal.aborted) throw new Error('操作已取消')
  const settings = readNodeSettings(ctx)
  const rt = createFlowxRuntime({ settings, cwd: input.cwd, signal: exec.signal })
  try {
    const value = await withAbortSignal(exec.signal, () => work(rt, input))
    if (exec.signal.aborted) throw new Error('操作已取消')
    return jsonSafe(value)
  } catch (error) {
    if (exec.signal.aborted) throw new Error('操作已取消')
    throw new Error(`${name}: ${message(error)}`)
  }
}

export function registerNodes(ctx) {
  const z = ctx.nodes.z
  const loose = shape => z.object(shape).passthrough()
  const anyObject = loose({})
  const stringArray = z.array(z.string())

  const target = {
    udid: z.string().optional().describe('模拟器 UDID；省略时使用已启动的模拟器或默认设备。'),
    device: z.string().optional().describe('模拟器名称片段，例如 iPhone 17。'),
    runtime: z.string().optional().describe('运行时名称片段，例如 iOS-27。'),
    cwd: z.string().optional().describe('项目根目录；省略时使用页面设置的默认项目目录，仍为空则使用 FlowX 主机进程当前目录。'),
  }
  const build = {
    ...target,
    project: z.string().optional().describe('.xcodeproj 路径，相对项目根目录。'),
    workspace: z.string().optional().describe('.xcworkspace 路径，相对项目根目录。'),
    scheme: z.string().optional().describe('Xcode scheme；省略时自动发现。'),
    configuration: z.string().optional().describe('Xcode 构建配置；省略时使用页面的默认构建配置。'),
    derivedDataPath: z.string().optional().describe('DerivedData 路径，相对项目根目录，或上次构建返回的绝对路径；省略时使用页面配置的数据目录。'),
    bundleId: z.string().optional().describe('构建后用于安装/启动的 bundle id；省略时自动解析。'),
    openSimulator: z.boolean().optional().describe('构建时是否打开模拟器窗口；省略时使用页面设置。'),
    timeoutMs: z.number().int().optional().describe('构建超时毫秒；超出 1 毫秒到 24 小时范围时使用页面设置。'),
  }
  const launchArgs = z.array(z.string()).optional().describe('启动应用时传入的参数列表。')
  const buildOutputShape = {
    ok: z.boolean(),
    source: anyObject,
    simulator: anyObject,
    configuration: z.string(),
    derivedDataPath: z.string(),
    appPath: z.string().optional(),
    bundleId: z.string().optional(),
    bundleIdSource: z.string().optional(),
    logPath: z.string().optional(),
    code: z.number().int(),
    timedOut: z.boolean(),
    macroSandboxRetry: z.boolean().optional(),
    output: z.string(),
  }
  const buildOutput = loose(buildOutputShape)
  const uiOutput = loose({
    backend: z.string(),
    udid: z.string(),
    output: z.string(),
    characters: z.number().optional(),
    truncated: z.boolean().optional(),
    stderr: z.string().optional(),
  })

  const register = spec => {
    ctx.nodes.register({
      name: spec.name,
      title: spec.title,
      description: spec.description,
      help: spec.help,
      effect: spec.effect,
      input: z.object(spec.input),
      output: spec.output,
      execute: (input, exec) => executeNode(ctx, spec.name, input, exec, spec.run),
    })
  }

  register({
    name: 'ios.preflight',
    title: 'iOS 环境诊断',
    description: '检查 macOS、完整 Xcode、模拟器运行时、设备和可选 idb 后端，并回显当前设置。',
    help: '只读检查，不启动模拟器。非 macOS 主机会在 Host OS 检查失败并跳过其他探测；页面「检测环境」运行同一组检查。',
    effect: 'pure',
    input: { cwd: target.cwd },
    output: loose({
      ok: z.boolean(),
      supported: z.boolean(),
      platform: z.string(),
      arch: z.string(),
      requiredPlatform: z.string(),
      requiredPlatformLabel: z.string(),
      checks: z.array(anyObject),
      settings: anyObject,
      note: z.string().optional(),
    }),
    run: rt => preflightProvider.preflight(rt),
  })

  register({
    name: 'ios.listSimulators',
    title: 'iOS 模拟器列表',
    description: '列出本机可用 iOS/iPadOS 模拟器与已安装运行时。',
    help: '设备与运行时各自返回结果和可能的查询错误；查询失败不会被当成空列表。',
    effect: 'pure',
    input: { cwd: target.cwd },
    output: loose({
      simulators: z.array(anyObject),
      runtimes: z.array(anyObject),
      simulatorsError: z.string().optional(),
      runtimesError: z.string().optional(),
    }),
    run: async rt => {
      const [simulators, runtimes] = await Promise.all([
        simProvider.list(rt).then(items => ({ items, error: undefined }), error => ({ items: [], error: message(error) })),
        simProvider.listRuntimes(rt).then(items => ({ items, error: undefined }), error => ({ items: [], error: message(error) })),
      ])
      return {
        simulators: simulators.items,
        runtimes: runtimes.items,
        ...(simulators.error === undefined ? {} : { simulatorsError: simulators.error }),
        ...(runtimes.error === undefined ? {} : { runtimesError: runtimes.error }),
      }
    },
  })

  register({
    name: 'ios.bootSimulator',
    title: '启动 iOS 模拟器',
    description: '按 UDID、设备名或运行时选择并启动模拟器，可选打开模拟器窗口。',
    help: '按页面设置决定是否自动启动、是否先关闭其他已启动模拟器，以及是否打开窗口。窗口打不开会在 openWarning 中报告，不影响 simctl 启动结果。',
    effect: 'external',
    input: { ...target, openSimulator: z.boolean().optional().describe('启动后是否打开模拟器窗口；省略时使用页面设置。') },
    output: loose({
      name: z.string(),
      udid: z.string(),
      state: z.string(),
      runtime: z.string(),
      available: z.boolean(),
      deviceType: z.string().optional(),
      opened: z.boolean(),
      openWarning: z.string().optional(),
      shutdownWarning: z.string().optional(),
    }),
    run: (rt, input) => simProvider.boot(rt, {
      udid: input.udid,
      name: input.device,
      runtime: input.runtime,
      open: input.openSimulator ?? rt.settings.autoOpenSimulator,
    }),
  })

  register({
    name: 'ios.showSimulator',
    title: '显示 iOS 模拟器窗口',
    description: '打开 macOS 上的模拟器窗口应用，可聚焦到指定 UDID。',
    help: 'Xcode 25 及更早使用 Simulator.app，Xcode 26 及以后使用 Device Hub。',
    effect: 'idempotent',
    input: { udid: target.udid, cwd: target.cwd },
    output: loose({ opened: z.boolean(), udid: z.string().optional(), app: z.string().optional() }),
    run: (rt, input) => simProvider.show(rt, input.udid),
  })

  register({
    name: 'ios.shutdownSimulator',
    title: '关闭 iOS 模拟器',
    description: '关闭选中的模拟器；已经关闭也视为成功。',
    help: '调用 simctl shutdown。返回是否原本已启动、是否已经关闭以及目标设备记录。',
    effect: 'external',
    input: { ...target },
    output: loose({
      shutdown: z.boolean(),
      wasBooted: z.boolean(),
      alreadyShutdown: z.boolean(),
      simulator: anyObject,
      output: z.string(),
    }),
    run: (rt, input) => simProvider.shutdown(rt, input),
  })

  register({
    name: 'ios.discoverProject',
    title: '发现 Xcode 工程',
    description: '在项目目录中查找 .xcodeproj、.xcworkspace、scheme 和 bundle id。',
    help: 'dir 相对于项目根目录（cwd），省略时扫描项目根目录。scheme 查询失败会单独返回 schemesError。',
    effect: 'pure',
    input: {
      dir: z.string().optional().describe('要搜索的目录，相对项目根目录；默认项目根目录。'),
      cwd: target.cwd,
    },
    output: loose({
      projects: stringArray,
      workspaces: stringArray,
      schemes: stringArray,
      bundleIds: stringArray,
      schemesError: z.string().optional(),
    }),
    run: (rt, input) => projectProvider.discover(rt, input.dir ? inside(rt.cwd, input.dir) : rt.cwd),
  })

  register({
    name: 'ios.createApp',
    title: '创建 SwiftUI 示例工程',
    description: '在项目目录中生成最小 SwiftUI iOS 工程，默认不覆盖已有文件。',
    help: 'name 只保留字母和数字；bundleId、dir、deployment 均可省略使用默认值。overwrite=true 时才覆盖生成文件。',
    effect: 'external',
    input: {
      name: z.string().min(1).describe('应用名称；只保留字母和数字。'),
      bundleId: z.string().optional().describe('点分 bundle id，例如 com.example.demo。'),
      dir: z.string().optional().describe('目标目录，相对项目根目录。'),
      deployment: z.string().optional().describe('iOS 部署目标，例如 17.0。'),
      overwrite: z.boolean().optional().describe('是否覆盖已有生成文件，默认 false。'),
      cwd: target.cwd,
    },
    output: loose({ project: z.string(), scheme: z.string(), bundle: z.string(), files: stringArray }),
    run: (rt, input) => projectProvider.create(rt, input),
  })

  register({
    name: 'ios.buildApp',
    title: '构建 iOS 应用',
    description: '使用 xcodebuild 为 iOS 模拟器构建当前或指定的 Xcode 工程。',
    help: '省略 project/workspace 时自动发现；省略 derivedDataPath 时写入页面配置的数据目录。构建失败以 ok=false 返回并附日志路径；Swift 宏沙箱失败时会自动重试一次。',
    effect: 'external',
    input: build,
    output: buildOutput,
    run: (rt, input) => buildProvider.app(rt, input),
  })

  register({
    name: 'ios.buildAndRun',
    title: '构建并运行 iOS 应用',
    description: '构建 iOS 应用，安装到模拟器，启动应用并显示模拟器窗口。',
    help: '构建失败时不安装、不启动。bundle id 依次取显式参数、刚构建的 Info.plist、xcodebuild 设置和工程文件；省略 openSimulator 时使用页面设置。',
    effect: 'external',
    input: { ...build, launchArgs },
    output: loose({
      ...buildOutputShape,
      installed: z.union([z.boolean(), anyObject]),
      launched: z.union([z.boolean(), anyObject]),
    }),
    run: (rt, input) => buildProvider.runApp(rt, input),
  })

  register({
    name: 'ios.installApp',
    title: '安装 iOS 应用到模拟器',
    description: '把 .app 安装包安装到选中的 iOS 模拟器。',
    help: 'appPath 相对项目根目录，或使用上次构建返回的绝对路径。先验证路径，再解析/启动目标模拟器。',
    effect: 'external',
    input: {
      ...target,
      appPath: z.string().min(1).describe('.app 路径，相对项目根目录或绝对路径。'),
    },
    output: loose({ simulator: anyObject, installed: z.boolean(), udid: z.string(), app: z.string() }),
    run: async (rt, input) => {
      const app = readablePath(rt.cwd, input.appPath)
      const sim = await simProvider.boot(rt, { udid: input.udid, name: input.device, runtime: input.runtime })
      return { simulator: sim, ...(await simProvider.install(rt, sim.udid, app)) }
    },
  })

  register({
    name: 'ios.launchApp',
    title: '启动 iOS 应用',
    description: '按 bundle id 在选中的模拟器上启动已安装应用。',
    help: '未指定目标时按页面设置解析模拟器并自动启动。launchArgs 为传给应用的参数列表。',
    effect: 'external',
    input: {
      ...target,
      bundleId: z.string().min(1).describe('应用 bundle id。'),
      launchArgs,
    },
    output: loose({
      simulator: anyObject,
      launched: z.boolean(),
      udid: z.string(),
      bundle: z.string(),
      launchArgs: stringArray,
      output: z.string(),
    }),
    run: async (rt, input) => {
      const bundle = requiredText(input.bundleId, 'bundleId')
      const sim = await simProvider.boot(rt, {
        udid: input.udid,
        name: input.device,
        runtime: input.runtime,
        open: rt.settings.autoOpenSimulator,
      })
      return { simulator: sim, ...(await simProvider.launch(rt, sim.udid, bundle, input.launchArgs ?? [])) }
    },
  })

  register({
    name: 'ios.terminateApp',
    title: '结束 iOS 应用',
    description: '按 bundle id 结束选中的模拟器上正在运行的应用。',
    help: '需要目标模拟器已启动或允许自动启动。',
    effect: 'external',
    input: { ...target, bundleId: z.string().min(1).describe('应用 bundle id。') },
    output: loose({ simulator: anyObject, terminated: z.boolean(), udid: z.string(), bundle: z.string() }),
    run: async (rt, input) => {
      const bundle = requiredText(input.bundleId, 'bundleId')
      const sim = await simProvider.boot(rt, { udid: input.udid, name: input.device, runtime: input.runtime })
      return { simulator: sim, ...(await simProvider.terminate(rt, sim.udid, bundle)) }
    },
  })

  register({
    name: 'ios.openUrl',
    title: '在模拟器中打开 URL',
    description: '在选中的 iOS 模拟器里打开绝对 URL（deep link 或网页）。',
    help: 'URL 最多 2048 个字符，必须带协议。省略 openSimulator 时使用页面设置。',
    effect: 'external',
    input: {
      ...target,
      url: z.string().min(1).describe('带协议的绝对 URL。'),
    },
    output: loose({ simulator: anyObject, opened: z.boolean(), udid: z.string(), url: z.string() }),
    run: async (rt, input) => {
      const url = requiredText(input.url, 'url')
      if (url.length > 2048) throw new Error('URL 过长')
      const sim = await simProvider.boot(rt, {
        udid: input.udid,
        name: input.device,
        runtime: input.runtime,
        open: rt.settings.autoOpenSimulator,
      })
      return { simulator: sim, ...(await simProvider.openUrl(rt, sim.udid, url)) }
    },
  })

  register({
    name: 'ios.screenshot',
    title: '截取模拟器屏幕',
    description: '从选中的模拟器截取 PNG 并写入磁盘，返回文件路径和字节数。',
    help: '默认写入数据目录的 screenshots；path 相对项目根目录或使用上次返回的绝对路径。FlowX 节点结果只保存路径和元数据，图片留在本机；本机生成的截图不会被当作模型图片输入。',
    effect: 'idempotent',
    input: {
      ...target,
      path: z.string().optional().describe('输出路径，相对项目根目录，或上次截图返回的绝对路径；默认写入页面配置的截图目录。'),
      openSimulator: z.boolean().optional().describe('截图前是否打开模拟器窗口。'),
    },
    output: loose({
      simulator: anyObject,
      path: z.string(),
      absolutePath: z.string(),
      bytes: z.number().int(),
      mediaType: z.string(),
    }),
    run: async (rt, input) => {
      const shot = await screenshotProvider.shot(rt, input)
      return {
        simulator: shot.simulator,
        path: shot.path,
        absolutePath: shot.absolutePath,
        bytes: shot.bytes,
        mediaType: 'image/png',
      }
    },
  })

  register({
    name: 'ios.logs',
    title: '读取 iOS 模拟器日志',
    description: '读取模拟器最近的系统日志，可按 bundle id 过滤。',
    help: 'seconds 以秒为单位，范围 1 到 3600；limit 是渲染后的字符上限，范围 1000 到 20000。只读取当前快照，不持续流式跟踪。',
    effect: 'pure',
    input: {
      ...target,
      bundleId: z.string().optional().describe('按 bundle id 或其进程名过滤日志。'),
      seconds: z.number().int().optional().describe('读取最近多少秒；省略时使用页面设置，最大 3600。'),
      limit: z.number().int().optional().describe('渲染结果的最大字符数。'),
    },
    output: loose({
      simulator: anyObject,
      seconds: z.number().int(),
      bundleId: z.string().nullable(),
      limit: z.number().int(),
      timeoutMs: z.number().int(),
      characters: z.number().int(),
      truncated: z.boolean(),
      output: z.string(),
    }),
    run: (rt, input) => logsProvider.logs(rt, input),
  })

  register({
    name: 'ios.uiStatus',
    title: 'iOS UI 自动化状态',
    description: '报告可选的 idb UI 自动化后端是否可用，以及页面选择的 UI 后端。',
    help: 'auto 探测 idb，idb 要求存在，none 关闭 UI 操作，xcodebuildmcp 是保留值尚未实现。',
    effect: 'pure',
    input: { cwd: target.cwd },
    output: loose({
      backend: z.string(),
      available: z.boolean(),
      setting: z.string(),
      binary: z.string().optional(),
      reservedBackends: stringArray,
      detail: z.string(),
    }),
    run: rt => uiProvider.status(rt),
  })

  register({
    name: 'ios.uiTap',
    title: '点击模拟器屏幕',
    description: '使用可选的 idb 后端点击指定像素坐标。',
    help: 'x、y 为屏幕像素坐标；duration 为按住秒数，可省略。需要 idb 可用。',
    effect: 'external',
    input: {
      ...target,
      x: z.number().describe('屏幕 x 像素坐标。'),
      y: z.number().describe('屏幕 y 像素坐标。'),
      duration: z.number().optional().describe('按住时长（秒）。'),
    },
    output: uiOutput,
    run: (rt, input) => uiProvider.tap(rt, input),
  })

  register({
    name: 'ios.uiSwipe',
    title: '滑动模拟器屏幕',
    description: '使用可选的 idb 后端在两个屏幕坐标间滑动。',
    help: 'delta 为滑动时长（秒），可省略。需要 idb 可用。',
    effect: 'external',
    input: {
      ...target,
      x1: z.number().describe('起点 x 像素坐标。'),
      y1: z.number().describe('起点 y 像素坐标。'),
      x2: z.number().describe('终点 x 像素坐标。'),
      y2: z.number().describe('终点 y 像素坐标。'),
      delta: z.number().optional().describe('滑动时长（秒）。'),
    },
    output: uiOutput,
    run: (rt, input) => uiProvider.swipe(rt, input),
  })

  register({
    name: 'ios.uiTypeText',
    title: '在模拟器中输入文本',
    description: '使用可选的 idb 后端向当前聚焦控件输入文本。',
    help: '需要 idb 可用，且模拟器中已有聚焦的输入控件。',
    effect: 'external',
    input: { ...target, text: z.string().describe('要输入的文本。') },
    output: uiOutput,
    run: (rt, input) => uiProvider.typeText(rt, input),
  })

  register({
    name: 'ios.uiButton',
    title: '按下 iOS 硬件按钮',
    description: `使用可选的 idb 后端按下 ${BUTTONS.join('、')} 按钮。`,
    help: 'button 仅支持 APPLE_PAY、HOME、LOCK、SIDE_BUTTON、SIRI；duration 为按住的秒数，可省略。',
    effect: 'external',
    input: {
      ...target,
      button: z.enum(BUTTONS).describe('要按下的硬件按钮。'),
      duration: z.number().optional().describe('按住时长（秒）。'),
    },
    output: uiOutput,
    run: (rt, input) => uiProvider.button(rt, input),
  })

  register({
    name: 'ios.uiDescribe',
    title: '读取 iOS 无障碍树',
    description: '使用可选的 idb 后端返回当前屏幕的无障碍信息。',
    help: '完整结果可能很长，返回 characters 与 truncated 说明截断情况；需要 idb 可用。目标模拟器未启动时可能按页面设置自动启动，因此按幂等操作处理。',
    effect: 'idempotent',
    input: { ...target },
    output: uiOutput,
    run: (rt, input) => uiProvider.describe(rt, input),
  })
}
