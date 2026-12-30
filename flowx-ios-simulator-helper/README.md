# FlowX iOS 模拟器助手

将 [dsh-ios-simulator-helper](https://github.com/zhz8888/dsh-ios-simulator-helper) 的核心能力迁移为 FlowX 原生工作流节点和侧边栏页面。插件只在 macOS 上驱动 Apple 工具（`xcodebuild`、`xcrun simctl`、可选 `idb`），不复制 DSH 的工具系统、配置表单或聊天界面。

非官方插件，与 Apple 无隶属关系。保留上游 MIT 许可证。

## 安装

选择包含 `plugin.json` 的本目录，在 FlowX 的插件页面按本机插件安装；启用后重启主机。插件目录交付即可，不需要构建或安装依赖。安装后从侧边栏 **iOS 模拟器** 打开设置和诊断页面。

上游仓库原有的 DSH 入口、测试和构建脚本仍然保留在仓库中，但 FlowX 只读取根目录的 `plugin.json`、`index.mjs`、`client.js` 及其相对模块。

## 工作流节点

共 21 个节点，名称与上游工具一一对应：

| 节点 | 作用 |
| --- | --- |
| `ios.preflight` | 检查 macOS、完整 Xcode、模拟器运行时、设备与 `idb`，回显当前设置 |
| `ios.listSimulators` | 列出可用模拟器和已安装运行时 |
| `ios.bootSimulator` | 启动模拟器，可按设置打开窗口 |
| `ios.showSimulator` | 打开并聚焦模拟器窗口 |
| `ios.shutdownSimulator` | 关闭模拟器；已关闭也成功 |
| `ios.discoverProject` | 发现 `.xcodeproj`、`.xcworkspace`、scheme 与 bundle id |
| `ios.createApp` | 生成最小 SwiftUI 工程，默认不覆盖 |
| `ios.buildApp` | 用 `xcodebuild` 构建模拟器产物 |
| `ios.buildAndRun` | 构建、安装、启动并显示模拟器 |
| `ios.installApp` | 安装 `.app` |
| `ios.launchApp` | 按 bundle id 启动 |
| `ios.terminateApp` | 按 bundle id 结束 |
| `ios.openUrl` | 在模拟器中打开 URL / deep link |
| `ios.screenshot` | 截图并写入本机文件 |
| `ios.logs` | 读取最近模拟器日志，可按 bundle id 过滤 |
| `ios.uiStatus` | 报告 `idb` UI 自动化是否可用 |
| `ios.uiTap` / `ios.uiSwipe` / `ios.uiTypeText` / `ios.uiButton` / `ios.uiDescribe` | `idb` 驱动的点击、滑动、输入、硬件按钮和无障碍树 |

所有节点都支持可选的 `cwd`。省略时使用页面里的「默认项目目录」；再为空时使用 FlowX 主机进程的当前目录。节点自己的 `cwd` 优先。路径类参数相对于这个项目目录解析，越界写入会被拒绝。

构建、安装、启动、关闭、打开 URL、创建工程和 UI 操作标记为 `external`，运行中断后会等待人工核实，不会自动重放副作用。列表、诊断、工程发现、日志和查询标记为只读或幂等。取消运行时会终止正在执行的 Apple 子进程。

`ios.screenshot` 在 FlowX 中只返回 PNG 的路径、字节数和元数据，不把图片作为模型附件返回；文件默认写到数据目录的 `screenshots/`。`ios.logs` 读取的是快照，不是持续日志流。

## 设置与诊断页面

页面通过 FlowX 的本机 HTTP 接口读写设置，不直接访问数据库或其他插件。设置按版本号保存；另一个窗口已保存新值时会提示重新加载，不会静默覆盖。

共 19 个设置项，分为 5 组：

- **项目与模拟器**：默认项目目录、默认设备、默认运行时、自动启动、同时只运行一台、自动打开窗口、启动超时。
- **UI 自动化**：`idb` 后端、可执行文件、超时。
- **构建与构建数据**：构建配置、构建超时、额外 `xcodebuild` 参数、DerivedData 目录、禁用代码签名。
- **日志**：默认日志窗口与字符上限。
- **输出目录**：数据目录、截图目录。

默认设备和默认运行时从本机 `simctl` 结果生成下拉选项；已保存但本机不存在的值会标注出来。修改保存在 FlowX 本机数据中，下一次节点执行生效。

页面下方可以运行与 `ios.preflight` 相同的环境检测，并刷新本机模拟器与运行时。非 macOS 主机会显示明确提示，模拟器节点会拒绝执行；工程发现、创建工程、UI 状态和预检仍可用于排查。

默认数据目录在 FlowX 桌面版位于 `~/Library/Application Support/Flowx-App/data/ios-simulator-helper`；独立主机设置 `FLOWX_APP_DATA_DIR` 时位于该目录下；否则回退到系统临时目录。页面可覆盖数据目录与截图目录。

上游的 `IOS_SIM_*` 环境变量仍作为空字段的回退值，便于沿用已有 CI 配置；FlowX 页面保存的值优先。

上游的 `showInSettings` 用于把表单同时放进 DSH 设置对话框，FlowX 没有对应入口，已移除；FlowX 版本新增「默认项目目录」`workspaceDir`，其余 18 个字段与上游保持同名和同样的默认值、环境变量回退和校验范围。

## 与上游的差异

| 方面 | 上游 DSH 插件 | FlowX 插件 |
| --- | --- | --- |
| 暴露方式 | 21 个 `ios_*` 模型工具 | 21 个 `ios.*` 工作流节点 |
| 工作目录 | DSH 会话工作区 | 节点 `cwd`，其次页面默认项目目录，其次主机进程目录 |
| 设置存储 | DSH profile 配置 | FlowX 插件同步存储 + 本机 HTTP 接口 |
| 页面位置 | DSH 插件行内配置页 | FlowX 侧边栏「iOS 模拟器」页面 |
| 截图结果 | 图片附件或磁盘路径 | 磁盘路径和元数据 |
| 技能与命令 | `ios-dev` Skill、`/ios-dev` 命令 | 不迁移；由页面环境检测和工作流节点替代 |
| 数据目录 | `$DSH_HOME` / `~/.dsh` | FlowX 应用数据目录 |

## 验证说明

源码交付后，保留了上游针对解析器和 provider 的纯逻辑测试，但 DSH 挂载、表单渲染和类型检查不再适用于 FlowX 版本。已运行 FlowX 的 `plugin check`（语法和清单）与 `plugin test`（节点、路由注册），并单独执行了设置读写、并发冲突和 `ios.discoverProject` 节点校验；尚未在 FlowX 中安装，也未在真实 Xcode 或模拟器上构建、启动或操作应用。
