# Figma 工作流节点

先安装并启用「Figma 设计导出」(`flowx-app-figma`)，再启用 `flowx-node-figma`。在 Flowx 的 Apps → 设计 → Figma 中配对编辑器或登录网页。导出独立图标和切图需要在 Figma 桌面端运行主插件随附的配套插件，并配对对应文件。

## 导出一个选区

在工作流中添加「Figma · 导出选区」(`figma.export`)，将包含 `node-id` 的选区链接填入 `url`。运行后查看 `directory` 中保存的文件和 `warnings` 中的缺失项。后续节点可读取 `framePath` 和 `resourcesPath`，对应文件未导出时路径为空。

## 从需求批量导出

添加「Figma · 从需求导出」(`figma.requirements`)，或导入主插件目录中的 `figma-requirements.flowx.json`。使用示例时，在手动触发的输入中设置 `text`，填入含选区链接的需求正文。

- `text` 和 `path` 二选一。使用文件时清空正文，在 `path` 填写运行 Flowx 的电脑上的文件绝对路径。支持 Markdown、TXT、HTML、JSON 和 DOCX。
- `formats` 留空导出全部，也可以填写 `json,svg,png`。如需独立素材，加入 `assets`。
- 要限定导出的素材，请在 Figma 工作区勾选后创建工作流，由工作区生成 `parts`。

两种节点都会返回本机批次清单路径 `batchPath`。批量导出时，先查看 `items` 中保存的结果，再检查 `skipped` 和 `failures`。部分画板失败时，可根据失败序号和错误码定位需要补导的画板。
