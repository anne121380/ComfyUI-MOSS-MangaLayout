# ComfyUI MOSS MangaLayout

> 给 MOSS-Image 用的**漫画分镜编辑器**与**结构化提示词编译器**。
> 在 ComfyUI 里拖格子排分镜，自动编译成模型能读懂的布局提示词。

![MangaLayout 演示](assets/mangalayout_demo.jpg)

*四格分镜 · 标题框 · 对话气泡 · 四格角色一致（MOSS-Image + 本插件结构化提示词）*

![同一角色四格一致性](assets/aris_4panel_demo.jpg)

*触发词 `aris_(blue_archive)` · 背景统一、动作连贯：进门 → 取书 → 抱书走 → 坐下翻开 · 两格心理活动（云朵框）+ 两格自言自语（对白框）· 由 `MOSSStructuredPrompt` 的逐格 actor 覆盖生成，896×1280，25 步，无 LoRA、无参考图*

![黑白雨天四格](assets/aris_rain_demo.jpg)

*黑白网点 + 中文台词 + 多景别：全景 → 中近景 → 大特写 → 背影 · 双角色，每格用 `enabled` 只让需要的人出场 · 台词由 `texts` 的坐标与气泡样式编译进提示词*

![六格 · 五种气泡样式](assets/aris_6panel_demo.jpg)

*2×3 六格 · 旁白 / 心理 / 对白 / 喊叫 / 音效五种气泡同页出现 · 最后一格按描述自动收成手部特写*

![非均匀五格](assets/aris_irregular_demo.jpg)

*拉长与缩短分格：扁横条 → 竖长格 → 两短格 → 宽横条 · 景别由每格自己的描述决定，格子长宽比只是给模型的弱倾向 · 20 字长台词完整排入气泡不溢出*

![黑白雨天四格 · 1024×1024](assets/aris_rain_1024_demo.jpg)

*同一套分镜节奏换到 1024×1024 画布 · 对比上一张 896×1280 可见画布尺寸对网点密度与留白的影响*

## 格子大小怎么影响画面

同一个角色、同一句描述、同一个场景，只改格子的形状，画面内容就跟着变：

![格子大小对画面内容的影响](assets/panel_size_effect.jpg)

| 格子 | 尺寸 | 模型给的画面 |
|---|---|---|
| 竖长格 | 424×820 | 全身，从头到脚都在框内 |
| 扁宽格 | 424×396 | 裁到大腿，下半身出框 |

分两种情况看：

- **不写景别时**：格子大小基本决定画面内容。框高装得下整个人，模型就给全身；框矮就自动减少入画内容、裁到半身——它不会把人压扁来适配框。
- **写了景别时**：描述优先。同样写 `close-up of her face`，竖长格和扁宽格都会给特写，差别只剩画幅大小。

排版时的实际用法：

| 想要的效果 | 怎么摆 |
|---|---|
| 全身、动作、强调纵深 | 竖长格 |
| 环境交代、横向移动 | 宽横格 |
| 表情、手部、物件 | 小格，再加一句景别描述 |
| 高潮、跨页冲击 | 大格，尽量占满 |

一句话：**格子决定画多少，文字决定画什么，文字优先。**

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

`workflows/` 里有两套示例，从最简的开始。

### 最简版：只用分镜编辑器

| 文件 | 用途 |
|---|---|
| `workflows/moss_manga_only.json` | 界面格式，拖进画布即用 |
| `workflows/moss_manga_only.api.json` | API 格式，脚本提交用 |

链路只有 `分镜编辑器 → 正向编码 → 采样`。拖格子、写每格的景别与背景、加台词框，直接出整页。不需要配置人物卡，也不涉及选词面板。

### 进阶版：加人物状态（需要跨格锁人设时）

| 文件 | 用途 |
|---|---|
| `workflows/moss_manga_page.json` | 界面格式 |
| `workflows/moss_manga_page.api.json` | API 格式 |

链路变成 `分镜编辑器 → 人物状态 → 正向编码`。人物卡写一次，逐格只写动作和表情，服装跨格自动继承。**代价是多一个节点要配。**

两套的默认值都按实测调过：相邻格景别跳变、④ 的 caption 只管景别 / 机位 / 背景、⑤ 的 state 只管动作 / 表情 / 视线、`crisp black panel borders, clean white gutters`、负向词具体化。

### ④ 顶部的「整页设置」

这三个字段只在这一处填（节点上不再重复显示同样的框，避免同一件事出现两遍）。鼠标悬停每行都有说明：

| 字段 | 填什么 | 例子 |
|---|---|---|
| 角色标签 | 画谁，整页共用 | `mari (blue archive), 1girl` |
| 画风标签 | 怎么画。留空＝用角色标签自带的画风 | `watercolor, soft colors` |
| 整体风景 | 整页共用的背景和光线，只写景 | `sunlit school library, tall bookshelves` |

每格不一样的背景写在该格的 `caption` 里。版式不要写进这三栏——格子坐标已经决定了版式，编译时会自动带上「共几格、每格在哪个位置」。

## 写法建议（实测）

分镜要好看，靠的是把信息写清楚，不是把参数调狠。下面六条都在 MOSS-Image 上跑过对照：

1. **相邻格拉开景别**。四格全写中景，出来就是四张雷同图；写成 `wide shot` → `close-up` → `over-the-shoulder shot` → `extreme close-up`，画面立刻有节奏。
2. **`整体风景`（`page_caption`）只写景**。整页共用的场景与光线写一次，例如 `sunlit school library, tall bookshelves, warm afternoon light`。不要写「四格 / 2x2 / 白边」这类版式描述：版式由格子坐标决定，编译时提示词会自动写出「共几格、每格在哪个位置」，重复描述只会挤占背景预算。
3. **职责切分**：④ 的 `caption` 只写景别 / 机位 / 背景，⑤ 的 `state` 只写动作 / 表情 / 视线。同一件事两边各写一遍只会稀释权重。
4. **边框与留白**：画风里写 `crisp black panel borders, clean white gutters`，比只写 `thin panel borders` 更能阻止相邻格背景溢出。
5. **负向词写具体**：用 `artist signature, website watermark, logo`，别用泛化的 `watermark, signature`——后者容易把角落里的拟声字一起压掉。
## 编译器自动做的两件事

⑤ 在编译提示词时还会做两件减负的事，不需要手动写：

1. **场景与画风只在整页写一次**。之前 `scene` / `style` 会在每一格里重复一遍，占掉约两成提示词预算；现在整页写一次，格内只在**覆盖**时才重复（比如某格要换到天台）。实测提示词长度降约 19%，第 5、6 格的背景完整度与画风一致性不受影响。
2. **自动补单人守卫**。整页有两个以上角色、但本格只出场一人时，会追加 `solo, only one person in this panel`。不加这句的话，模型有时会把上一格的人补回来（实测 3 个种子中出现过 1 次）。

两项都可在 `state_json` 里关掉，用于对照或特殊排版：

```json
{"hoist_scene_style": false, "solo_guard": false}
```

6. **参数保持保守**：`CFG 2.5`、跳层引导 `start 0` 就够。实测把 CFG 提到 3.0、或把跳层引导起点后移到 0.05，对版式和文字没有可辨收益，只会增加过曝风险。

## 选词（可选）

「人物状态」节点里的选词搜索需要另装 [ComfyUI-MOSS-Anima-Vocab-Adapter](https://github.com/anne121380/ComfyUI-MOSS-Anima-Vocab-Adapter)。不装也能用：面板默认折叠，展开会提示未检测到词库插件，人物绑定与生成不受影响。

## 与同类插件的差别

分镜类插件已经不少，例如 [ComfyUI-MossPanelDataset](https://github.com/sepiablue-ai/ComfyUI-MossPanelDataset)
（196 种版式预览 + 120 种构图模板）与 [soda-storyboard](https://github.com/cOkieeman/soda-storyboard)
（网页编辑器 + 程序排字 + PDF）。本插件不做版式预览库，专注两件事：

- **节点内自由拖拽分格**：画布上直接拖、缩放、网格吸附、调间距，不依赖预设版式
- **人物状态分层**：身份 / 服装 / 动作 / 表情 / 视线分开存，服装跨格自动继承，只在本格变化时写一句覆盖

需要现成版式库或构图模板时，上面两个项目更合适；需要同一页里角色不跑偏、分格随剧情临时改时，用这个。

## 许可

本项目代码采用 **MIT** 许可，见 `LICENSE`。

第三方致谢：
- 自动补全词表结构：[ComfyUI-Autocomplete-Plus](https://github.com/newtextdoc1111/ComfyUI-Autocomplete-Plus)（MIT）
- Danbooru 标签名归 Danbooru 所有

---

# English

**A manga panel layout editor and structured prompt compiler for MOSS-Image.**

![MangaLayout demo](assets/mangalayout_demo.jpg)

![Aris: thought and speech bubbles](assets/aris_4panel_demo.jpg)

*Trigger word `aris_(blue_archive)`, one unchanged background, continuous action: enter -> pick a book -> carry it -> sit and read. Two thought bubbles and two speech bubbles, all compiled per panel.*

![Black and white rain page](assets/aris_rain_demo.jpg)

*Black-and-white screentone with Chinese lettering and varied shot sizes: wide -> medium -> extreme close-up -> from behind. Two actors, each panel showing only the one it needs.*

![Six panels, five bubble styles](assets/aris_6panel_demo.jpg)

*2x3 six-panel page: narration, thought, speech, shout and sound-effect bubbles all on one page. The last panel collapses into a hands-only close-up as described.*

![Five panels with uneven sizes](assets/aris_irregular_demo.jpg)

*Stretched and shortened panels: short banner -> tall vertical -> two small stacked -> wide bottom. The per-panel description decides the shot size; panel aspect ratio only nudges it. A 20-character line still fits inside its bubble.*

![Black-and-white rain page at 1024x1024](assets/aris_rain_1024_demo.jpg)

*The same panel rhythm on a 1024x1024 canvas. Compared with the 896x1280 page above, it shows how canvas size changes screentone density and white space.*

## How panel size affects the picture

Same character, same one-line description, same scene. Only the panel shape changes:

![Panel size versus picture content](assets/panel_size_effect.jpg)

| Panel | Size | What the model draws |
|---|---|---|
| Tall | 424x820 | Full body, head to feet inside the frame |
| Short and wide | 424x396 | Cropped at the thigh, legs outside the frame |

Two cases:

- **No shot wording**: panel size largely decides the content. A tall panel fits a whole person, so you get a full body; a short panel makes the model drop content instead of squashing it, so you get a half body.
- **With shot wording**: the description wins. Both shapes give a close-up for `close-up of her face`; only the drawing scale differs.

Practical layout guide:

| You want | Use |
|---|---|
| Full body, action, depth | Tall panel |
| Establishing shot, sideways movement | Wide short panel |
| Face, hands, props | Small panel plus one shot phrase |
| Climax, splash impact | Big panel, fill the width |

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

`workflows/` ships two examples. Start with the minimal one.

### Minimal: layout editor only

| File | Use |
|---|---|
| `workflows/moss_manga_only.json` | UI format, drag onto the canvas |
| `workflows/moss_manga_only.api.json` | API format, for scripts |

The chain is just `layout editor -> positive encode -> sampler`. Drag panels, write shot and background per panel, add text boxes, and the page is generated. No character card, no vocabulary panel.

### Advanced: add the character-state node (when you need cross-panel identity lock)

| File | Use |
|---|---|
| `workflows/moss_manga_page.json` | UI format |
| `workflows/moss_manga_page.api.json` | API format |

The chain becomes `layout editor -> structured prompt -> positive encode`. Define characters once, write only action and expression per panel, and outfits carry over automatically. **The cost is one more node to configure.**

Both ship with defaults tuned by measurement: shot variety between neighbours, layout `caption` limited to shot / camera / background, structured `state` limited to action / expression / gaze, `crisp black panel borders, clean white gutters`, and specific negative terms.

## Writing guide (measured)

Good pages come from writing information clearly, not from cranking parameters. Six rules, each
checked with a controlled A/B on MOSS-Image:

1. **Vary the shot between neighbouring panels.** Four medium shots produce four near-identical
   panels; `wide shot` -> `close-up` -> `over-the-shoulder shot` -> `extreme close-up` gives rhythm.
2. **Keep `page_caption` for scenery only.** Write the setting and light shared by the whole page once,
   e.g. `sunlit school library, tall bookshelves, warm afternoon light`. Do not put grid wording
   ("four panels", "2x2", "white gutters") there: the panel geometry already decides the layout and the
   compiled prompt states the panel count and each panel's position for you.
3. **Split responsibilities**: the layout `caption` carries shot / camera / background, the
   structured `state` carries action / expression / gaze. Writing the same thing in both dilutes it.
4. **Borders and gutters**: `crisp black panel borders, clean white gutters` stops backgrounds from
   bleeding across panels better than `thin panel borders`.
5. **Be specific in the negative**: use `artist signature, website watermark, logo` instead of the
   generic `watermark, signature`, which can also suppress sound-effect lettering in corners.
## What the compiler does for you

When compiling the prompt, the structured node also does two things you do not have to write:

1. **Scene and style are written once per page.** Previously `scene` / `style` were repeated in
   every panel, which used about a fifth of the prompt budget. Now they appear once for the page and
   only repeat inside a panel when that panel **overrides** them (say, a rooftop panel). Measured:
   prompt length drops by about 19%, with no loss of background completeness or style consistency in
   the last panels.
2. **Automatic solo guard.** When the page has more than one character but a panel shows only one,
   `solo, only one person in this panel` is appended. Without it the model occasionally re-inserts
   the character from the previous panel (seen once across three seeds).

Both can be turned off in `state_json` for comparison or unusual layouts:

```json
{"hoist_scene_style": false, "solo_guard": false}
```

6. **Keep the sampler conservative**: `CFG 2.5` with layer-skip `start 0` is enough. Raising CFG to
   3.0 or moving the skip start to 0.05 made no measurable difference to layout or text, and only
   adds over-exposure risk.

## How this differs

Panel plugins already exist, e.g. [ComfyUI-MossPanelDataset](https://github.com/sepiablue-ai/ComfyUI-MossPanelDataset)
(layout preview library, 196 layouts + 120 composition templates) and
[soda-storyboard](https://github.com/cOkieeman/soda-storyboard) (web editor, programmatic lettering, PDF export).
This plugin does not ship a layout library. It focuses on two things:

- Free-form panel editing inside the node: drag, resize, grid snap, gutter control
- Layered character state: identity / outfit / action / expression / gaze are stored separately, outfit
  carries over between panels, and you only write an override for the panel where it changes

## License

Code: **MIT** (see `LICENSE`).

Third-party: autocomplete vocabulary schema from [ComfyUI-Autocomplete-Plus](https://github.com/newtextdoc1111/ComfyUI-Autocomplete-Plus) (MIT); Danbooru tag names belong to Danbooru.
