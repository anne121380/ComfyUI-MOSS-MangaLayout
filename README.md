# ComfyUI MOSS MangaLayout

> 给 MOSS-Image 用的**漫画分镜编辑器**与**结构化提示词编译器**。
> 在 ComfyUI 里拖格子排分镜，自动编译成模型能读懂的布局提示词。

![MangaLayout 演示](assets/mangalayout_demo.jpg)

*四格分镜 · 标题框 · 对话气泡 · 四格角色一致（MOSS-Image + 本插件结构化提示词）*

---

## 功能

| 功能 | 说明 |
|---|---|
| **可视化分镜编辑** | 画布上直接拖拽/缩放分格，支持网格吸附、间距控制 |
| **结构化提示词编译** | 每格的人物、景别、场景、台词编译成 MOSS 可用的布局 prompt |
| **分格独立生成** | 单格重画时只替换该格，不影响其他格子 |
| **中文剧本支持** | 内置中文分镜脚本节点，可直接写台词与旁白 |

## 安装

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/anne121380/ComfyUI-MOSS-MangaLayout.git
```

重启 ComfyUI，节点出现在 `MOSS-Image/manga` 分类下。

**依赖**：`numpy`、`torch`、`Pillow`（ComfyUI 自带，无需额外安装）。
建议 ComfyUI **0.44 或更高**（使用了新版节点注册与 `WEB_DIRECTORY` 前端脚本机制）。

**可选**：选词搜索面板需要词库插件 [ComfyUI-MOSS-Anima-Vocab-Adapter](https://github.com/anne121380/ComfyUI-MOSS-Anima-Vocab-Adapter)。未安装时该面板自动隐藏并提示，人物绑定、服装继承与生成链路均不受影响。

## 快速开始

1. 新建工作流，添加本插件的分镜编辑节点（分类 `MOSS-Image/manga`）
2. 在「分镜编辑器」节点里摆好格子，填每格的人物 / 场景 / 台词
3. 连到 `MOSSStructuredPrompt` → `CLIPTextEncode` → `KSampler` → Queue

## 数据说明

`web/data/` 下的自动补全词表基于 [ComfyUI-Autocomplete-Plus](https://github.com/newtextdoc1111/ComfyUI-Autocomplete-Plus)（MIT）的 CSV 结构整理，标签名来自 Danbooru。详见 `web/data/IMPORT_NOTES.txt`。

## 许可

本项目代码采用 **MIT** 许可，见 `LICENSE`。

第三方致谢：
- 自动补全词表结构：[ComfyUI-Autocomplete-Plus](https://github.com/newtextdoc1111/ComfyUI-Autocomplete-Plus)（MIT）
- Danbooru 标签名归 Danbooru 所有

---

# English

**A manga panel layout editor and structured prompt compiler for MOSS-Image.**

![MangaLayout demo](assets/mangalayout_demo.jpg)

## Features

- Visual panel editor: drag and resize panels with grid snapping and gutter control
- Compiles per-panel characters, shots, scenery and dialogue into MOSS-ready layout prompts
- Per-panel regeneration without touching other panels
- Chinese script node for dialogue and narration

## Install

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/anne121380/ComfyUI-MOSS-MangaLayout.git
```

Requires `numpy`, `torch`, `Pillow` (bundled with ComfyUI). ComfyUI 0.44+ recommended.

Optional: the tag search panel needs [ComfyUI-MOSS-Anima-Vocab-Adapter](https://github.com/anne121380/ComfyUI-MOSS-Anima-Vocab-Adapter). Without it the panel hides itself with a notice; character binding, outfit inheritance and generation are unaffected.

## Usage

1. Create a new workflow and add the layout editor node (category `MOSS-Image/manga`)
2. Lay out panels in the editor node and fill in characters / scenery / dialogue per panel
3. Wire `MOSSStructuredPrompt` → `CLIPTextEncode` → `KSampler` → Queue

## License

Code: **MIT** (see `LICENSE`).

Third-party: autocomplete vocabulary schema from [ComfyUI-Autocomplete-Plus](https://github.com/newtextdoc1111/ComfyUI-Autocomplete-Plus) (MIT); Danbooru tag names belong to Danbooru.
