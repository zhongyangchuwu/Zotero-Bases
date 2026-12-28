# Zotero Bases

Zotero Bases 是独立的 Zotero 11 插件。通过 **工具 → Zotero Bases** 打开主窗口标签页，也可移到独立窗口或设为随 Zotero 启动。不需要安装 Zotero Neo。

- 用表格、看板、摘要流或 PDF 首页画廊浏览文献。左侧管理文库和嵌套分类，右侧编辑原生字段、查看笔记和附件。无需先创建自定义属性。
- 按标识符添加文献、拖入 PDF、批量归类或打标签，右键复制引用、移至回收站或还原条目。
- 为不同阅读任务保存视图；每个视图记住范围、列、筛选、排序与分组。
- 在当前结果中开始分诊，逐篇保留、跳过、移入分类或打标签。关页、重启后可从上次停下的文献继续，队列只存在本机。
- 按 Zotero 原生 PDF 阅读进度和批注数筛选、排序或统计；表格与摘要流可显示阅读进度微条。
- 用快捷胶囊临时缩小结果，或按 `Ctrl+K` / `Cmd+K` 用拼音、英文查找集合和操作。将勾选项或筛选结果按列预设导出为 Markdown、LaTeX、Typst、CSV，或生成带原文献链接的 Zotero 综述笔记。
- 综述导出的引文键依次取自 Better BibTeX、`Extra` 的 `Citation Key:` 或 Zotero 原生条目键。无显式键也可交给 Zotero-LSP 解析，导出不会写入 `Extra`。
- 自定义属性值以可读文本写入 Zotero `Extra`。可选的文库同步通过 Zotero 的存储附件在设备间传递属性定义和视图，无需额外密钥。

[使用指南](docs/GUIDE.md)

## 下载与安装

从 [GitHub Releases](https://github.com/zhongyangchuwu/Zotero-Bases/releases/latest) 下载 `zotero-bases.xpi`（不是源码压缩包）。在 Zotero 打开 **工具 → 插件**，从齿轮菜单选择从文件安装并打开该文件。

要试用 Beta 或 RC，从同一仓库的预发布页面安装对应版本的 `.xpi`。Beta 通道也会收到正式版，但继续接收后续预发布；要切回正式通道，手动安装正式 Release 的 `zotero-bases.xpi`，不要选 `-beta-channel.xpi`。

如果仍在使用 Zotero 10，请下载 [Bases 0.5.0](https://github.com/zhongyangchuwu/Zotero-Bases/releases/tag/v0.5.0)。

## 从源码构建

需要 Node.js 24 或更新版本。

```sh
npm ci --ignore-scripts
npm run verify
```

从文件安装 `build/zotero-bases.xpi`。仓库根目录下的同名文件内容相同。

Linux 真机验收需要 Bubblewrap、Xvfb 和 Zotero 11。设置 `ZOTERO_DIR` 指向含 `zotero` 可执行文件的目录（默认为 `build/host/app`）。若 Xvfb 不在 `/usr/bin`，用 `XVFB_ROOT` 指定包含 `usr/bin/Xvfb` 和依赖的目录。以下命令在不联网的隔离临时文库中运行：

```sh
npm run audit:native
npm run audit:phase2
npm run audit:triage
```

打开 `build/ui-audit-native-parity/index.html` 查看原生文库验收记录，或打开 `build/ui-audit-phase2/index.html` 查看摘要流、画廊、筛选与导出验收记录。后者会重新启动 Zotero，验证同一 Profile 中的缩略图缓存。

打开 `build/ui-audit-triage/index.html` 查看分诊队列、重启续筛、原生阅读进度和批注刷新验收记录。

联调 Neo Host v1 时先在 `../Zotero-Neo` 运行 `npm run build:xpi`，再回到 Bases 目录运行 `npm run audit:dual`。验收分别在两个空白 Profile 中先启 Neo、先启 Bases，默认使用 `../Zotero-Neo/build/zotero-neo.xpi`、`../figure-lab/Vault/dev` 中的原版 paper-06 和 paper-04，以及 `../pdf-figures/build/v4/vision/model.onnx`。可用 `NEO_XPI`、`WORKBENCH_VAULT`、`WORKBENCH_MODEL` 覆盖。截图与实测记录见 `build/ui-audit-ecosystem/index.html`。

复验 Neo 1.0.0 离线版时，安装 `pdftotext`，运行 `NEO_XPI=../Zotero-Neo/build/zotero-neo-1.0.0-full.xpi node tools/native-audit.mjs --dual-archive`。若离线包已归档，用实际路径替换 `NEO_XPI`。

[AGPL-3.0](LICENSE)
