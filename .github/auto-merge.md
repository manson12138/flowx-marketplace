# 新投稿 PR 的自动审核

[Marketplace submission](workflows/marketplace.yml) 成功后，[Marketplace AI review](workflows/auto-merge.yml) 会检查新开的 PR。启用时已有的 #1 到 #11 保持原流程，重新打开或推送也不会自动合并。新 PR 可提交新插件，也可升级已有插件。

- 要保留人工审核，在 PR 上加 `manual-review` 标签。草稿、下架、存在未解决的修改请求或合并条件未满足时不会自动合并。
- 只读任务从主分支加载检查器，按 Git 对象重新核对作者、目录、版本、入口和文件权限，检查可能与系统或其他插件冲突的注册项。无需运行投稿代码。
- [注册项检查](registration-check.ts) 保留系统路由命名空间，按运行时的请求方法和路径规则识别重名、参数和通配符覆盖。升级会对比基线版本的清单和源码。删除或改名公开注册项、无法确定的动态路由或服务注册都转人工。AI 同时收到已知的服务和插槽使用方。更新 Flowx 固定版本时请核对系统路由范围。
- 标准 Ubuntu 运行器在本地用 Qwen2.5-Coder-7B 审核完整差异、清单和注册信息，无需模型密钥。输入超过 80 KiB、有二进制或依赖变更、检测到高权限操作等情况转人工。模型下载、校验、推理或结果解析失败都会停止自动合并。
- 在 Actions 的运行摘要查看结论。只有主功能、其他插件和安全性三项都明确安全且模型同意，写入任务才会重新核对当前 PR、提交、主分支和审核状态。合并使用 squash 并绑定投稿提交，随后直接运行索引发布任务。
- 所有自动审核共用[串行队列](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)，覆盖校验、AI 审核、合并和索引发布。队列最多容纳 100 个等待任务。每次审核都从当前 main 读取规则，并核对合并快照的两个父提交分别是当前 main 和原投稿提交。
- 如果审核期间 main 有变化，旧结论作废，自动重新审核一次。再次变化时停止合并。可重跑该 PR 的 Marketplace submission，它会重新获取最新的合并快照。投稿本身有更新时，仅新提交的检查可以生效。
- 队列只协调本工作流的自动合并。[GitHub 合并接口](https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request) 只能锁定投稿提交，合并前最后一次读取 main 与实际写入之间仍可能发生外部推送。发现误判时可在 Actions 停用 Marketplace AI review，保留投稿校验、人工合并和索引发布。

静态检查和模型可能漏掉动态注册、间接调用和运行时行为。安装插件时仍需核实来源和实际权限。
