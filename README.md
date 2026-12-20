# ComfyUI MOSS MangaLayout

> 给 MOSS-Image 用的**漫画分镜编辑器**与**结构化提示词编译器**。
> 在 ComfyUI 里拖分格排分镜，自动编译成模型能读懂的布局提示词。

**快速跳转：** [English](#english) · [安装](#安装) · [快速开始](#快速开始) · [更多示例](#更多示例) · [常见问题](#常见问题faq)

> **v1.5.0 更新**：人物状态编译全面接入词库联想——身份 / 外貌 / 体型 / 服装 / 动作 / 表情 / 场景 / 画风都能点选或搜索，动漫角色支持中文名检索；新增整页与分格级场景、画风设置；气泡尾巴支持八方向与提示词编译；编译输出清理首尾多余标点。操作说明见下文「人物状态编译：词库联想与场景画风（v1.5.0）」，测试覆盖见「开发与测试」。

![五格起床日常](assets/wakeup_5panel_demo.jpg)

*五格起床日常：卧室赖床 → 手机通知 → 看手机 → 手机里的合照 → 微笑 · 黑白网点 + 中文旁白/对白 · 1 宽 + 2 + 2 五格布局（MOSS-Image + 本插件）*

### 更多示例

<details>
<summary><b>展开查看 6 张样例（午后散步 / 角色一致性 / 黑白雨天 / 六格气泡 / 非均匀五格 / 1024 画布）</b></summary>

|  |  |
|---|---|
| ![午后散步](assets/mangalayout_demo.jpg) | ![同一角色四格一致性](assets/aris_4panel_demo.jpg) |
| *午后散步：四格等分 · 标题框 + 对白气泡 · 同一角色跨格一致（MOSS-Image + 本插件结构化提示词）*<br>*EN: Afternoon walk: four equal panels, a caption box and a speech bubble, one consistent character across panels (MOSS-Image + this plugin's structured prompt).* | *触发词 `aris_(blue_archive)` · 背景统一、动作连贯：进门 → 取书 → 抱书走 → 坐下翻开 · 两格心理活动（云朵框）+ 两格自言自语（对白框）· 由 `MOSSStructuredPrompt` 的逐格 actor 覆盖生成，896×1280，25 步，无 LoRA、无参考图*<br>*EN: Trigger word `aris_(blue_archive)`, one unchanged background, continuous action: enter -> pick a book -> carry it -> sit and read. Two thought bubbles and two speech bubbles, all compiled per panel. Generated with per-panel actor overrides in `MOSSStructuredPrompt`: 896×1280, 25 steps, no LoRA, no reference image.* |
| ![黑白雨天四格](assets/aris_rain_demo.jpg) | ![六格 · 五种气泡样式](assets/aris_6panel_demo.jpg) |
| *黑白网点 + 中文台词 + 多景别：全景 → 中近景 → 大特写 → 背影 · 双角色，每格用 `enabled` 只让需要的人出场 · 台词由 `texts` 的坐标与气泡样式编译进提示词*<br>*EN: Black-and-white screentone with Chinese lettering and varied shot sizes: wide -> medium -> extreme close-up -> from behind. Two actors, each panel showing only the one it needs.* | *2×3 六格 · 旁白 / 心理 / 对白 / 喊叫 / 音效五种气泡同页出现 · 最后一格按描述自动收成手部特写*<br>*EN: 2x3 six-panel page: narration, thought, speech, shout and sound-effect bubbles all on one page. The last panel collapses into a hands-only close-up as described.* |
| ![非均匀五格](assets/aris_irregular_demo.jpg) | ![黑白雨天四格 · 1024×1024](assets/aris_rain_1024_demo.jpg) |
| *拉长与缩短分格：扁横条 → 竖长格 → 两短格 → 宽横条 · 景别由每格自己的描述决定，分格长宽比只是给模型的弱倾向 · 20 字长台词完整排入气泡不溢出*<br>*EN: Stretched and shortened panels: short banner -> tall vertical -> two small stacked -> wide bottom. The per-panel description decides the shot size; panel aspect ratio only nudges it. A 20-character line still fits inside its bubble.* | *同一套分镜节奏换到 1024×1024 画布 · 对比上一张 896×1280 可见画布尺寸对网点密度与留白的影响*<br>*EN: The same panel rhythm on a 1024x1024 canvas. Compared with the 896x1280 page above, it shows how canvas size changes screentone density and white space.* |

</details>

## 格子大小怎么影响画面

同一个角色、同一句描述、同一个场景，只改分格的形状，画面内容就会跟着变：

![格子大小对画面内容的影响](assets/panel_size_effect.jpg)

| 格子 | 尺寸 | 模型给的画面 |
|---|---|---|
| 竖长格 | 424×820 | 全身，从头到脚都在框内 |
| 扁宽格 | 424×396 | 裁到大腿，下半身出框 |

分两种情况看：

- **不写景别时**：分格尺寸基本决定画面内容。框高装得下整个人，模型就画全身；框矮就自动减少入画内容、裁到半身，不会把人压扁来适配框。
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
| **可视化分镜编辑** | 画布上直接拖拽/缩放分格，支持网格吸附与间距控制 |
| **结构化提示词编译** | 将每格的人物、景别、场景、台词编译为 MOSS 可用的布局提示词 |
| **单格独立生成** | 单格重画时只替换目标分格，不影响其他分格；`moss_manga_redo` 示例含裁切、候选与左右对比 |
| **提示词可观测 / 布局检查** | 一键查看、复制编译后的提示词与长度/Token 粗估；对越界、错格、重叠、文字过长及提示词偏长给出提醒（不阻止跨格气泡） |
| **撤销 / 重做** | 分镜编辑器支持 Ctrl+Z / Ctrl+Y；人物状态面板实时输入不整块重绘、不丢焦点 |
| **复用 / 迁移** | 角色卡 JSON 导出/导入（按 id 合并）；布局 JSON 导出/导入；每格「景别」下拉（纯文本写入，不依赖额外相机节点） |
| **独立异形格（v1.2.0）** | 添加可自由拖四角的斜切/四边形特写格，支持层级、放大编辑和参考底图；稳定 `panel_id` 让人物状态不随阅读顺序改变 |
| **引导线框 / 色区图（v1.2.0）** | 编辑器追加 `PANEL_GUIDE` 输出；`MOSSPanelRegionMap` 生成纯色区域图；单格重画返回 `panel_mask` 与 `mask_preview`，上层异形格和气泡不会被误覆盖 |
| **中文剧本支持（Legacy）** | 内置中文分镜脚本节点，可直接写台词与旁白；新分镜建议用分镜编辑器 + 人物状态 |

## 安装

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/anne121380/ComfyUI-MOSS-MangaLayout.git
```

重启 ComfyUI 后，节点会出现在 `MOSS-Image/manga` 分类下。

**依赖**：`numpy`、`torch`、`Pillow`（ComfyUI 自带，无需额外安装）。
在 ComfyUI **0.48.2**（前端 1.61.13）上实测；建议使用 **0.48 或更高**（依赖新版节点注册与 `WEB_DIRECTORY` 前端脚本机制，旧版未验证）。

**模型前提**：需要提前准备好 MOSS-Image 对应的 UNET / CLIP / VAE 模型文件；工作流里的三个加载节点要选本地实际文件名（换模型后对应修改）。

**可选**：选词搜索面板需要词库插件 [ComfyUI-MOSS-Anima-Vocab-Adapter](https://github.com/anne121380/ComfyUI-MOSS-Anima-Vocab-Adapter)。未安装时该面板自动隐藏并提示，人物绑定、服装继承与生成链路均不受影响。

**可选（仅部分工作流需要）**：

- 带 `DanbooruTextAdvanced`（① Anima 选词）的旧工作流需要另装上游 `ComfyUI-Danbooru-Anima-Prompt`；本仓库的 `moss_manga_only` / `moss_manga_page` / `moss_manga_redo` 示例都不含该节点，不装也能跑。

## 快速开始

`workflows/` 内置两套整页示例与一套单格重画示例，建议从最简版开始。下文按整页示例的节点编号称呼：④ 是分镜编辑器，⑤ 是人物状态；单格重画示例的编号不同，会在该节单独说明。

### 最简版：只用分镜编辑器

| 文件 | 用途 |
|---|---|
| `workflows/moss_manga_only.json` | 界面格式，拖进画布即用 |
| `workflows/moss_manga_only.api.json` | API 格式，脚本提交用 |

链路只有 `分镜编辑器 → 正向编码 → 采样`。拖分格、写每格的景别与背景、加上气泡，即可直接出整页，无需配置人物卡或选词面板。

### 进阶版：加人物状态（需要跨格锁人设时）

| 文件 | 用途 |
|---|---|
| `workflows/moss_manga_page.json` | 界面格式 |
| `workflows/moss_manga_page.api.json` | API 格式 |

链路变成 `分镜编辑器 → 人物状态 → 正向编码`。人物卡写一次，逐格只写动作和表情，服装跨格自动继承。**代价是多一个节点要配。**

⑤ 人物状态顶部支持「导出人物卡 / 导入人物卡」：可将当前全部人物导出为 `{type:"moss_character_cards", characters:[...]}`；导入时按 `id` 合并（同 `id` 只覆盖文件里出现的字段，未出现的字段保留，新 `id` 追加），方便跨分镜复用人设。④ 分镜编辑器顶部支持「导出布局 / 导入布局」，导入可用 Ctrl+Z 撤销。

示例的默认值都按实测调过：相邻格景别跳变；分镜 `caption` 只管景别 / 机位 / 背景（有 ⑤ 人物状态的示例里，`state` 只管动作 / 表情 / 视线）；`crisp black panel borders, clean white gutters`；负向词具体化。

### ④ 顶部的「整页设置」

这三个字段统一填在 ④ 顶部的「整页设置」中（节点面板不再重复显示），鼠标悬停每行可查看说明：

| 字段 | 填什么 | 例子 |
|---|---|---|
| 角色标签 | 画谁，整页共用 | `mari (blue archive), 1girl` |
| 画风标签 | 怎么画。留空＝用角色标签自带的画风 | `watercolor, soft colors` |
| 整体风景 | 整页共用的背景和光线，只写景 | `sunlit school library, tall bookshelves` |

各格独立的背景写在该格的 `caption` 里。版式无需写进这三栏——分格坐标已决定版式，编译时会自动带上「共几格、每格在哪个位置」。

### 单格重画：只改一格

| 文件 | 用途 |
|---|---|
| `workflows/moss_manga_redo.json` | 界面格式 |
| `workflows/moss_manga_redo.api.json` | API 格式 |
| `workflows/moss_manga_redo_reference.jpg` | 参考整页（**先复制到 `ComfyUI/input/`**） |

重画示例的节点编号与整页示例不同：**② 分镜编辑器、③ 人物状态、④ 选择原整页（LoadImage）、⑤ 裁切所选格、⑥ 候选确认**。链路：`④ 选择原整页` 与 `② 分镜编辑器 → ③ 人物状态` 两条输入汇入 `⑤ 裁切`，再 `→ VAE 编码 → 采样（denoise 0.85）→ ⑥ 候选确认 → 保存候选 / 对比 / 整页`。

1. 把 `workflows/moss_manga_redo_reference.jpg` 复制到 `ComfyUI/input/`，在 ④「选择原整页」里选中它；这份图是用本示例布局生成的图书馆整页（2×2 等分四格、3 个气泡），可直接与示例对照。
2. ② 的 `layout_json` 和 ③ 的 `state_json` 须与参考图保持同一版式；用 ③ 的 `selected_panel` 指定要重画的分格（示例为第 3 格）。
3. 运行后先看「候选单格」和「左右对比」；⑥ 默认「原图（撤销/不替换）」，确认后改成「采用候选格」再跑一次，切回原图即撤销。输出不覆盖原文件。
4. 换用自己的整页：改选 ④ 的参考图，并把 ② 的 `layout_json` 改成与整页一致的分格布局、③ 的 `state_json` 改成对应人物与动作。参考图与分格坐标不一致会导致裁切错位。
5. 重画候选仅替换目标分格，其余分格与原有气泡由 `MOSSPanelCandidate` 保护并贴回；气泡尾巴由 `region.text_tails` 三角保护区贴回（需 `protect_text_boxes` 开启，且只保护落在被重画分格内的部分）；叠放文字仍需人工检查。本示例不依赖 Anima 选词或词库插件。② / ③ 顶部同样有「检查/提示词」按钮。

![单格重画：左为原页，右为替换第 3 格后的整页](assets/redo_compare_demo.jpg)

> 例图由仓库内 `moss_manga_redo` 示例实跑：`selected_panel=3`，原页第 3 格被候选替换，其他分格与气泡保留。

### 异形格编辑与引导图（v1.2.0 本地增强）

- **添加与编辑**：工具栏点「+ 添加异形格」；选中后拖四个绿色顶点改形状，拖四边形内部整体移动。工具栏图层下拉可选中被遮挡的矩形或异形格；表单里可「上移一层 / 下移一层」。
- **数据与层级**：异形格只保存 `points`（四个页面坐标顶点）和 `z`；普通格仍用 `x/y/w/h`，并自动获得稳定的 `panel_id`。所有矩形在下、异形格在上，异形格之间按 `z` 排序。
- **放大编辑**：点「⛶ 放大编辑」可滚轮缩放、中键平移、`Shift` 临时关闭吸附。可载入本地 PNG/JPEG/WebP 作描图底图并调透明度；底图只在浏览器内存中，不写进工作流。
- **输出**：分镜编辑器在原有四个输出之后追加 `PANEL_GUIDE`（黑白线框）；新增独立节点 `MOSS 分格色区图 / Region Map`，从 `layout_prompt`、`width`、`height` 生成纯色区域图。旧示例工作流不接第五个输出也能运行。
- **参数**：编辑器「异形格高级参数」可调白边 `halo`、线宽 `ink`、回贴羽化 `feather`、边框保护 `guard`。它们控制引导图与回贴遮罩；最终图片里的白边观感仍受模型采样影响。
- **遮罩**：`MOSS 选格裁切参考` 现在依次返回 `panel_reference`、`panel_mask`、`mask_preview`；绿色=可替换，黄色=羽化过渡，红色=裁剪范围内的气泡保护区。新增可选开关 `protect_text_boxes`（默认开启），请与 `MOSS 候选对比与确认` 的同名开关保持一致。
- **稳定 ID**：换格序或删格不会改掉已有分格的 `panel_id`；人物动作、镜头和服装覆盖跟着分格走。服装继承与绑定仍按分格创建顺序（`panel_id` 升序）结算，不按当前阅读顺序。

### 人物状态编译：词库联想与场景画风（v1.5.0）

⑤ 人物状态编译的各个输入框下方都挂了一条**词库联想条**，词条来自可选插件 `ComfyUI-MOSS-Anima-Vocab-Adapter`；没装时显示「词库不可用」，其余功能照常。

- **点选与搜索**：空态直接列出可用词条，可翻页；打字即搜（中文、英文都行）。联想条只响应鼠标点击，**不拦截空格 / 回车 / Tab**，也不碰画布缩放与拖拽。
- **写自然语言时自动让路**：当前分段已经是英文长句（三个以上空格）时，联想条隐藏且不发请求，方便续写自然语言。
- **写入规则**：只替换光标所在分段，前面已写内容原样保留；点击后自动补 `, `，不产生双逗号。
- **各字段分组**：身份 / 职业、种族、体型、外貌、眼睛、默认服装（十个服装子分组）、动作（含手持物与武器）、表情与颜文字；整页与分格级的场景（含氛围天气）和画风。
- **动漫角色**：「搜角色」按钮展开搜索框，支持中文名（如「初音未来」）与英文 tag；按钮显示中文名，写入的仍是原始 tag。
- **过滤**：角色 / 作品 / 梗图词条、表情里的生理反应、身份里的元信息词、外貌里的解剖词（R18 开关打开时放行）、作品专属制服一律不进联想条。
- **整页与分格场景画风**：人物绑定行的「场景」按钮展开整页场景 / 背景与整页画风；单格编辑区末尾可对本格单独覆盖，留空即沿用整页。
- **视线与镜头**：下拉选择，存储值为纯英文 tag；未收录的值显示为「自定义: 原值」并保持选中，不会被重置为空。



分镜要好看，靠的是把信息写清楚，不是把参数调狠。下面六条都在 MOSS-Image 上跑过对照：

1. **相邻格拉开景别**。四格全写中景，出来就是四张雷同图；写成 `wide shot` → `close-up` → `over-the-shoulder shot` → `extreme close-up`，画面立刻有节奏。
2. **`整体风景`（`page_caption`）只写景**。整页共用的场景与光线写一次即可，例如 `sunlit school library, tall bookshelves, warm afternoon light`。不要写「四格 / 2x2 / 白边」这类版式描述：分格坐标已决定版式，编译时提示词会自动写出「共几格、每格在哪个位置」，重复描述只会挤占背景预算。
3. **职责切分**：④ 的 `caption` 只写景别 / 机位 / 背景，⑤ 的 `state` 只写动作 / 表情 / 视线。同一件事两边各写一遍只会稀释权重。
4. **边框与留白**：画风里写 `crisp black panel borders, clean white gutters`，比只写 `thin panel borders` 更能阻止相邻格背景溢出。
5. **负向词写具体**：用 `artist signature, website watermark, logo`，别用泛化的 `watermark, signature`——后者容易把角落里的拟声字一起压掉。
6. **参数保持保守**：`CFG 2.5`、跳层引导 `start 0` 就够。实测把 CFG 提到 3.0、或把跳层引导起点后移到 0.05，对版式和文字没有可辨收益，只会增加过曝风险。

## 检查与提示词预览

改完分镜后不用先跑图，点 ④ 顶部「检查/提示词」或 ⑤ 顶部「检查 / 最终提示词」（重画示例里是 ② / ③ 顶部）：

- **只读弹窗**会显示即将送入 CLIP 的提示词（⑤ 支持切换「最终提示词 / 单格重画提示词 / 布局提示词」）以及分镜数、文本数、字符数、约 token（粗估）统计。
- **提醒（不阻止保存/生成）**：检测气泡整块落入其他分格（常见于把格内相对坐标填成整页坐标）、超出所属分格、气泡重叠、文字可能排不下、分格重叠/出界、提示词偏长等问题。**若有意设计跨格气泡或破框音效，可忽略越界提醒。**
- **画布提示**：有问题的气泡或分格会以红虚线标出，工具栏按钮显示 `⚠N`，点开可看完整列表。
- 支持「复制当前提示词」与「复制诊断信息」（统计 + 提醒，不含完整提示词），方便反馈问题。
- 预览只读：关闭后继续编辑，再点一次即可刷新。⑤ 的预览会读取上游 ④ 的字段；上游是旧中文分镜节点时不支持预览。
- 提示词长度提醒阈值约为 2500 tokens / 9000 字符，属经验提醒，不是硬限制。
- 每格「景别」下拉只写入 `panel.shot`，编译时插到本格描述开头（原文不改，开头已有景别短语会被替换）；切换后点预览可查看最终效果。

![检查/提示词弹窗：整块落在别格的气泡会被点名](assets/prompt_check_demo.png)

*上图是故意保留旧坐标的示例：两个气泡整块落在第 1 格内，被提醒「可能填了格内相对坐标」。*

## 编译器自动做的两件事

⑤ 在编译提示词时会自动做两项减负处理，无需手动编写：

1. **场景与画风只在整页写一次**。以往 `scene` / `style` 会在每格重复，占掉约两成提示词预算；现在改为整页写一次，格内仅在**覆盖**时重复（比如某格要换到天台）。实测提示词长度降约 19%，第 5、6 格的背景完整度与画风一致性不受影响。
2. **自动补单人守卫**。整页有两个以上角色、但本格只出场一人时，会追加 `solo, only one person in this panel`。不加这句的话，模型有时会把上一格的人补回来（实测 3 个种子中出现过 1 次）。

两项都可在 `state_json` 里关掉，用于对照或特殊排版：

```json
{"hoist_scene_style": false, "solo_guard": false}
```

## 常见问题（FAQ）

**缺节点 / 工作流报红**

- 确认目录是 `ComfyUI/custom_nodes/ComfyUI-MOSS-MangaLayout`（不要多出 `-main` 之类后缀），重启 ComfyUI；本插件在 ComfyUI **0.48.2**（前端 1.61.13）上实测，建议 0.48 或更高；旧版未验证，可能无法加载前端脚本。
- 工作流左上角出现黄色 `MOSS layout ...` 构建标签，说明前端脚本已加载；看不到它请强制刷新浏览器（Ctrl+F5）。
- MOSS 模型文件名（UNET / CLIP / VAE）必须与工作流里的三个加载节点一致；换模型后请对应修改。
- 本仓库的 only / page / redo 示例只依赖本插件和 MOSS-Image 模型；带 ① Anima 节点的旧工作流需要上游 `ComfyUI-Danbooru-Anima-Prompt`。

**单格重画**

- `LoadImage` 报找不到图：把 `workflows/moss_manga_redo_reference.jpg` 复制到 `ComfyUI/input/`，或把节点改成你自己的整页图。
- 裁切位置不对：参考图与 ② 的 `layout_json` 不是同一种分格布局；两者必须对应（示例是 2×2 等分四格）。
- 候选图不替换：⑥ 默认「原图（撤销/不替换）」，改成「采用候选格」再运行。
- 气泡/文字被重画：`MOSSPanelCandidate` 会按原文字框保护并贴回，尾巴另由 `region.text_tails` 三角保护区（6px 羽化）贴回；需保持 `protect_text_boxes` 开启，且跨出被重画分格的那部分尾巴与叠放文字不在保护范围内，需人工检查。

**气泡跑偏 / 串格**

- 先点 ④ 的「检查/提示词」看提醒；「整块落在第 N 格内」通常是把格内相对坐标填成了整页绝对坐标（`x`/`y` 是整页坐标，不是相对分格左上角）。
- 有意跨格的气泡会提示「超出所属格」，可以忽略；提醒不阻止保存/生成。
- 预览看到的提示词与预期不一致？确认改的是当前工作流里连线的 ④ 节点（⑤ 的预览会读取上游 ④ 的字段）。

**提示词偏长**

- 弹窗会显示字符数与约 token；超过约 2500 tokens / 9000 字符会提醒。先精简重复的场景/画风描述，再考虑合并分格或拆页；该阈值是经验值，不是硬限制。

**词库面板 / 选词**

- 面板默认折叠；未安装 [ComfyUI-MOSS-Anima-Vocab-Adapter](https://github.com/anne121380/ComfyUI-MOSS-Anima-Vocab-Adapter) 时会提示，但不影响绑定、服装继承与生成。安装后重启 ComfyUI。

**整页背景关掉（`background:false`）**

- 整页生成仍可用；编辑器会把页面尺寸写进 `summary.page_w/page_h`，供单格重画计算。手写 layout 若既没有整页背景 object、也没有这两个字段，单格重画会给出明确错误，而不是静默裁错。

**旧中文分镜节点**

- `MOSSMangaChineseScript` 为 Legacy（兼容旧工作流保留）。新做分镜建议用 ④ 分镜编辑器 + ⑤ 人物状态；旧节点不参与 ⑤ 的「最终提示词」预览。中文节点不会再显示「都写英文」的提示。

**显存 / 运行失败**

- 896×1280、25 步在 16GB 级显卡上可跑。显存不足时先降低画布尺寸/步数、关闭其他占用显存的程序，并确认模型文件完整。

**撤销 / 重做**

- ④ 分镜编辑器：Ctrl+Z / Ctrl+Y（输入框内走文字自身撤销）。⑤ 人物状态面板有「撤销 / 重做」按钮；实时输入不会整块重绘，改完可直接点下一个控件。

## 开发与测试

仓库自带离线冒烟测试，无需启动 ComfyUI 或使用显卡；命令见 [`tests/README.md`](tests/README.md)：

```bash
<ComfyUI Python> tests/test_smoke.py   # 73 项：示例一致性/schema、布局与编译、background:false、预览告警、旧中文节点、候选保护
<ComfyUI Python> tests/test_insets.py  # 11 项：异形格几何、引导/遮罩、稳定 ID、斜边气泡检查
node tests/js/run.mjs                  # 86 项：控件顺序迁移、快速检查、异形格导入/斜边检查、稳定 ID 服装沿革与 outfit_mode 兼容、人物卡、状态结构校验、气泡尾巴几何/方向/校验
```

`layout_json` / `state_json` 带 `schema_version: 1`；缺失按 1 兼容，编译出的布局提示词不包含该字段。旧布局与旧状态无需手动迁移，示例 UI 与 API 默认值的一致性由测试守护。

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

**Jump to:** [中文](#comfyui-moss-mangalayout) · [Install](#install) · [Usage](#usage) · [Examples](#更多示例) · [FAQ](#troubleshooting--faq)

> **v1.5.0:** vocabulary-backed suggestions across the character-state node — identity, appearance, body type, outfit, action, expression, scene and style can all be clicked or searched, and anime characters are searchable by Chinese name; page-level and panel-level scene / style settings; eight-direction bubble tails compiled into the prompt; trailing punctuation is cleaned from compiled output. See [Vocabulary suggestions, scene and style](#vocabulary-suggestions-scene-and-style-v150) below; test coverage is listed under [Tests](#tests).

![Five-panel morning routine](assets/wakeup_5panel_demo.jpg)

*Five-panel morning routine: waking up in the bedroom → phone notification → checking the phone → a photo on the phone → a smile. Black-and-white screentone with Chinese narration and speech bubbles; 1 wide + 2 + 2 panel layout (MOSS-Image + this plugin).*

The other six demos — the afternoon walk, character consistency, the black-and-white rain page, six-panel bubbles, the uneven five-panel page and the 1024×1024 canvas — are in the [example gallery](#更多示例) at the top of this README, with bilingual captions. The character-consistency demo was generated with per-panel actor overrides in `MOSSStructuredPrompt`: 896×1280, 25 steps, no LoRA, no reference image.

## How panel size affects the picture

Same character, same one-line description, same scene. Only the panel shape changes:

![Panel size versus picture content](assets/panel_size_effect.jpg)

| Panel | Size | What the model draws |
|---|---|---|
| Tall | 424x820 | Full body, head to feet inside the frame |
| Short and wide | 424x396 | Cropped at the thigh, legs outside the frame |

Two cases:

- **No shot wording**: panel size largely decides the content. A tall panel fits a whole person (full body); a short panel makes the model drop content instead of squashing it (half body).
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
- Single-panel redo without touching other panels; the `moss_manga_redo` example ships crop, candidate and before/after comparison
- Prompt preview & layout checks: view/copy the final compiled prompt with character/token estimates and non-blocking warnings (wrong panel, out of panel, overlap, too long, very long prompt)
- Undo/redo; live editing in the character state panel does not rebuild the DOM or steal focus
- Reuse / migration: character-card JSON export/import (merged by id), layout JSON export/import, and a per-panel "Shot" dropdown (plain text, no external camera plugin needed)
- Independent insets (v1.2.0): add oblique four-corner close-up panels, reorder their layers, edit them in an enlarged view with a local reference image, and keep character state attached to stable `panel_id`s
- Guides and masks (v1.2.0): the editor appends a `PANEL_GUIDE` output, `MOSSPanelRegionMap` builds a solid-colour region map, and single-panel redo returns `panel_mask` / `mask_preview` so covering insets and protected bubbles are not overwritten
- Chinese script node (legacy; prefer the layout editor + character state for new pages)

## Install

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/anne121380/ComfyUI-MOSS-MangaLayout.git
```

Restart ComfyUI; the nodes appear under `MOSS-Image/manga`.

Requires `numpy`, `torch`, `Pillow` (bundled with ComfyUI). Tested on ComfyUI **0.48.2** (frontend 1.61.13); **0.48+ recommended** (older versions are untested; the frontend scripts rely on the newer node registration and `WEB_DIRECTORY` mechanism).

**Models:** prepare the MOSS-Image UNET / CLIP / VAE files first; select the matching local filenames in the three loader nodes.

Optional: the tag-search panel needs [ComfyUI-MOSS-Anima-Vocab-Adapter](https://github.com/anne121380/ComfyUI-MOSS-Anima-Vocab-Adapter). Without it, the panel hides itself with a notice; character binding, outfit inheritance and generation are unaffected.

Optional, only for some workflows:

- Old workflows with `DanbooruTextAdvanced` (① Anima tags) also need the upstream `ComfyUI-Danbooru-Anima-Prompt`. None of `moss_manga_only` / `moss_manga_page` / `moss_manga_redo` uses it, so the shipped examples run without it.

## Usage

`workflows/` ships two full-page examples and one single-panel redo example. Start with the minimal one. Node numbers below follow the page examples: ④ is the layout editor and ⑤ is the character state; the single-panel redo example uses different numbers, called out in its section. UI labels are currently in Chinese; English glosses for key buttons are given in parentheses.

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

The top of ⑤ has "导出人物卡 / 导入人物卡" (Export / import character cards): export all characters as `{type:"moss_character_cards", characters:[...]}`; import merges by `id` (for an existing id, only the fields present in the file are overwritten; new ids are appended), so a reusable cast can be moved to another page. The layout editor toolbar has "导出布局 / 导入布局" (Export / import layout); an import can be undone with Ctrl+Z.

Shipped defaults are tuned by measurement: shot variety between neighbours, layout `caption` limited to shot / camera / background, character `state` limited to action / expression / gaze (in the page example), `crisp black panel borders, clean white gutters`, and specific negative terms.

### Page settings at the top of ④

These three fields are filled in one place only (the node no longer repeats the same boxes). Hover each row for its hint:

| Field | What to write | Example |
|---|---|---|
| characters | who is drawn on the page, shared by all panels | `mari (blue archive), 1girl` |
| style_meta | how it is drawn; empty = use the style implied by the character tags | `watercolor, soft colors` |
| page_caption | scenery and light shared by the page; scenery only | `sunlit school library, tall bookshelves` |

Per-panel scenery goes in that panel's `caption`. Do not describe the grid here — panel coordinates already define it, and the compiler adds the panel count and each panel's position automatically.

### Single-panel redo: change one panel only

| File | Use |
|---|---|
| `workflows/moss_manga_redo.json` | UI format |
| `workflows/moss_manga_redo.api.json` | API format |
| `workflows/moss_manga_redo_reference.jpg` | reference full page (**copy to `ComfyUI/input/` first**) |

Note: this workflow uses different node numbers from the page examples. Two parallel branches feed ⑤ crop: ④ reference-page `LoadImage` ("选择原整页" — Select the reference page) and ② layout editor -> ③ character state (`selected_panel`). From ⑤ crop, the chain continues `-> VAE encode -> sample (denoise 0.85) -> ⑥ candidate confirmation -> save candidate / comparison / page`.

1. Copy `workflows/moss_manga_redo_reference.jpg` into `ComfyUI/input/`. It is a library page generated from this example's layout (2x2 equal panels, 3 bubbles).
2. ② `layout_json` and ③ `state_json` must describe the same panel grid as the reference page; set ③ `selected_panel` to the panel you want to redo (example = panel 3).
3. Run; inspect "候选单格" (Candidate panel) and "左右对比" (Before/after comparison). ⑥ defaults to "原图（撤销/不替换）" (Original — undo / do not replace); switch to "采用候选格" (Use candidate) and run again to apply, or switch back to undo. Source files are never overwritten.
4. To redo your own page: change the ④ reference image and make ② `layout_json` / ③ `state_json` match it. A reference page and panel coordinates that disagree will crop the wrong region.
5. Only the selected panel is replaced; other panels and existing text boxes are protected/restored by `MOSSPanelCandidate`, and bubble tails are restored from the `region.text_tails` triangle protection (requires `protect_text_boxes`; only the part inside the redrawn panel is protected). Overlapping lettering still needs a manual check. No Anima/tag-search plugin is required for this example. The same check/preview button also sits at the top of ② / ③.

![Single-panel redo: original page on the left, panel 3 replaced on the right](assets/redo_compare_demo.jpg)

### Inset panels, guides and masks (v1.2.0 local)

- **Edit:** click `+ Add inset`, drag its four green vertices to reshape it, or drag inside to move it. The toolbar layer dropdown can select covered rectangles/insets; the form offers move-up / move-down.
- **Data and layers:** an inset stores only `points` (four page-coordinate vertices) and `z`. Rectangles keep `x/y/w/h` and get stable `panel_id`s. Rectangles always render below insets; insets stack among themselves by `z`.
- **Enlarged editing:** `⛶ 放大编辑` opens the same canvas with wheel zoom and middle-button pan. Hold `Shift` to bypass snapping. A local PNG/JPEG/WebP reference image can be shown at adjustable opacity; it stays in browser memory and is never written to the workflow.
- **Outputs:** the layout editor appends `PANEL_GUIDE` (black-and-white wireframe) after its four original outputs. The separate `MOSSPanelRegionMap` node turns `layout_prompt`, `width` and `height` into a solid-colour region map. Existing examples need not connect the fifth output.
- **Options:** `halo`, `ink`, `feather` and `guard` control the guide and repaint mask. They do not guarantee the model's rendered white-border width.
- **Masks:** `MOSSPanelCrop` now returns `panel_reference`, `panel_mask`, `mask_preview` in that order. In the preview, green = replaceable, yellow = feathered transition, red = protected bubble area inside the crop. Keep the optional `protect_text_boxes` switch (default on) identical on `MOSSPanelCrop` and `MOSSPanelCandidate`.
- **Stable IDs:** reading-order swaps/deletions keep existing `panel_id`s, so per-panel actions, camera and outfit overrides follow the panel. Outfit inheritance and binding are resolved in creation order (ascending `panel_id`), not reading order.

### Vocabulary suggestions, scene and style (v1.5.0)

Every input of the ⑤ character-state node has an inline **suggestion bar** fed by the optional `ComfyUI-MOSS-Anima-Vocab-Adapter` plugin. Without it the bar simply reports "vocabulary unavailable" and everything else keeps working.

- **Browse and search:** an empty field lists available tags with paging; typing searches in Chinese or English. The bar is click-only and **never intercepts Space / Enter / Tab**, so canvas zoom and drag are untouched.
- **Steps aside for prose:** once the caret segment reads like an English sentence (three or more spaces) the bar hides and stops querying, so natural language can be continued freely.
- **Insertion:** only the segment under the caret is replaced; everything already typed is kept, a `, ` is appended, and no double comma can appear.
- **Groups per field:** identity / occupation, race, body type, appearance, eyes, default outfit (ten clothing subgroups), action (including held items and weapons), expression and kaomoji, plus page-level and panel-level scene (with weather / ambience) and style.
- **Anime characters:** a "搜角色" button opens a search box that accepts Chinese names (e.g. 初音未来) and English tags. Buttons show the Chinese name; the raw tag is what gets written.
- **Filtering:** character / franchise / meme tags, physiological reactions inside expressions, meta words inside identity, anatomical words inside appearance (allowed when the R18 switch is on) and franchise-specific uniforms never reach the bar.
- **Page and panel scene / style:** the "场景" button on the character row opens page-level scene / background and style; the end of the panel editor can override them per panel, and an empty value inherits the page.
- **Gaze and shot:** preset dropdowns store plain English tags; a value that is not in the list is shown as "自定义: <value>" and stays selected instead of being reset.

## Writing guide (measured)

Good pages come from clear information, not cranked parameters. Six rules, each checked with a controlled A/B on MOSS-Image:

1. **Vary the shot between neighbouring panels.** Four medium shots produce four near-identical panels; `wide shot` -> `close-up` -> `over-the-shoulder shot` -> `extreme close-up` gives rhythm.
2. **Keep `page_caption` for scenery only.** Write the setting and light shared by the whole page once, e.g. `sunlit school library, tall bookshelves, warm afternoon light`. Do not put grid wording ("four panels", "2x2", "white gutters") there: panel geometry already decides the layout and the compiled prompt states the panel count and each panel's position for you.
3. **Split responsibilities**: layout `caption` carries shot / camera / background; character `state` carries action / expression / gaze. Writing the same thing in both dilutes it.
4. **Borders and gutters**: `crisp black panel borders, clean white gutters` stops backgrounds from bleeding across panels better than `thin panel borders`.
5. **Be specific in the negative**: use `artist signature, website watermark, logo` instead of the generic `watermark, signature`, which can also suppress sound-effect lettering in corners.
6. **Keep the sampler conservative**: `CFG 2.5` with layer-skip `start 0` is enough. Raising CFG to 3.0 or moving the skip start to 0.05 made no measurable difference to layout or text, and only adds over-exposure risk.

## Prompt preview and layout checks

Before wasting a render, click "检查/提示词" (Check / prompt) at the top of ④ or "检查 / 最终提示词" (Check / final prompt) at the top of ⑤ (in the redo example, at the top of ② / ③):

- A read-only dialog shows the exact prompt about to reach CLIP (⑤ can switch between "最终提示词 / 单格重画提示词 / 布局提示词" — Final prompt / Single-panel redo prompt / Layout prompt) plus panel count, text count, character count and an approximate token count.
- **Warnings (non-blocking)**: a bubble entirely inside the wrong panel (usually panel-relative coordinates typed where page-absolute ones are expected), a bubble outside its own panel, overlapping bubbles, text that likely will not fit, overlapping/out-of-page panels, and a very long prompt. **Intentional cross-panel bubbles or breaking-the-frame effects can ignore the out-of-panel warning.**
- On the canvas, problematic bubbles/panels get red dashed outlines and the toolbar button shows `⚠N`; open it for the full list.
- "复制当前提示词" (Copy current prompt) copies the active prompt; "复制诊断信息" (Copy diagnostics) copies stats + warnings without the full prompt, handy for bug reports.
- The dialog is read-only: close it, keep editing, and click again to refresh. ⑤ reads the upstream ④ node; a legacy Chinese-script node is not supported for this preview.
- The long-prompt reminder (roughly 2500 tokens / 9000 characters) is a rule of thumb, not a hard limit.
- The per-panel "Shot" dropdown only writes `panel.shot`, which is prepended to that panel's description at compile time (the caption is not rewritten; a leading shot phrase is replaced). Click the preview to see the effective wording.

![Check / prompt dialog: bubbles entirely inside the wrong panel get flagged](assets/prompt_check_demo.png)

*The screenshot keeps the old coordinates on purpose: two bubbles land entirely inside panel 1, and the dialog flags them as possibly using panel-relative coordinates.*

## What the compiler does for you

When compiling the prompt, the character-state node also does two things you do not have to write:

1. **Scene and style are written once per page.** Previously `scene` / `style` were repeated in every panel, using about a fifth of the prompt budget. Now they appear once for the page and only repeat inside a panel when that panel **overrides** them (say, a rooftop panel). Measured: prompt length drops by about 19%, with no loss of background completeness or style consistency in the last panels.
2. **Automatic solo guard.** When the page has more than one character but a panel shows only one, `solo, only one person in this panel` is appended. Without it, the model occasionally re-inserts the character from the previous panel (seen once across three seeds).

Both can be turned off in `state_json` for comparison or unusual layouts:

```json
{"hoist_scene_style": false, "solo_guard": false}
```

## Troubleshooting / FAQ

**Missing nodes or red workflows**

- Make sure the folder is `ComfyUI/custom_nodes/ComfyUI-MOSS-MangaLayout` (no `-main` suffix) and restart ComfyUI; tested on ComfyUI **0.48.2** (frontend 1.61.13), 0.48+ recommended (older versions are untested and may not load the frontend scripts).
- A yellow `MOSS layout ...` build chip in the editor means the frontend script loaded; if it is missing, hard-refresh the browser (Ctrl+F5).
- UNET / CLIP / VAE file names must match the three loader nodes; update them if you use different model files.
- The shipped only / page / redo examples need only this plugin and the MOSS-Image models. Old workflows with ① Anima tags also need the upstream `ComfyUI-Danbooru-Anima-Prompt`.

**Single-panel redo**

- `LoadImage` cannot find the image: copy `workflows/moss_manga_redo_reference.jpg` into `ComfyUI/input/`, or select your own full page.
- Wrong crop: the reference page and ② `layout_json` use different grids; they must match (the example is 2x2 equal panels).
- The candidate does not appear: ⑥ defaults to "原图（撤销/不替换）" (Original — undo / do not replace); switch it to "采用候选格" (Use candidate) and run again.
- Bubbles redrawn: `MOSSPanelCandidate` protects/restores the original text boxes with a feathered shape mask, and restores bubble tails from `region.text_tails` (6px feathered triangle). Keep `protect_text_boxes` on; the part of a tail that leaves the redrawn panel, and overlapping lettering, are not protected and need a manual check.

**Bubbles drift or land in the wrong panel**

- Click "检查/提示词" in ④ first. "A bubble falls entirely inside panel N" usually means panel-relative `x`/`y` were entered where page-absolute coordinates are expected.
- Intentional cross-panel bubbles trigger the out-of-panel warning; ignore it. Warnings never block saving or generation.
- If the preview prompt differs from what you expect, check that you edited the ④ node that is actually wired into the workflow.

**Prompt too long**

- The dialog shows characters and an approximate token count; over roughly 2500 tokens / 9000 characters it warns. Trim repeated scenery/style text first, then consider merging panels or splitting the page. The threshold is a rule of thumb.

**Tag-search panel**

- The panel is collapsed by default. Without [ComfyUI-MOSS-Anima-Vocab-Adapter](https://github.com/anne121380/ComfyUI-MOSS-Anima-Vocab-Adapter) it shows a notice; binding, outfit inheritance and generation still work. Restart ComfyUI after installing it.

**`background:false`**

- Full-page generation still works: the editor writes page dimensions to `summary.page_w/page_h` for single-panel redo. A hand-written layout with neither a full-page background object nor those fields gets a clear error instead of a silently wrong crop.

**Legacy Chinese script node**

- `MOSSMangaChineseScript` is kept for old workflows (legacy); prefer the layout editor + character state for new pages. It is not supported by the final-prompt preview, and its hint no longer says "English only".

**VRAM / run failures**

- 896×1280 at 25 steps runs on a 16GB-class GPU. If you run out of VRAM, lower the canvas size / steps, close other GPU-heavy apps and check that the model files are complete.

**Undo / redo**

- Layout editor: Ctrl+Z / Ctrl+Y (native text undo while typing in a field). The character state panel has its own undo/redo buttons; live typing no longer rebuilds the panel, so you can click the next control right after editing.

## Tests

Offline smoke tests, no ComfyUI server or GPU required; see [`tests/README.md`](tests/README.md):

```bash
<ComfyUI Python> tests/test_smoke.py   # 73 checks: examples/schema, layout + compile, background:false, preview warnings, legacy Chinese node, candidate protection
<ComfyUI Python> tests/test_insets.py  # 11 checks: inset geometry, guides/masks, stable IDs, slanted-edge bubble checks
node tests/js/run.mjs                  # 86 checks: widget-order migration, quick checks, inset import/slant checks, stable-ID outfit history + outfit_mode compatibility, cards, state shape validation, bubble tail geometry/direction/validation
```

`layout_json` / `state_json` carry `schema_version: 1`; a missing value is treated as 1 and the compiled layout prompt never includes the field. Old layouts/states need no manual migration. UI/API example defaults are kept equal by the tests.

## How this differs

Panel plugins already exist, e.g. [ComfyUI-MossPanelDataset](https://github.com/sepiablue-ai/ComfyUI-MossPanelDataset)
(layout preview library, 196 layouts + 120 composition templates) and
[soda-storyboard](https://github.com/cOkieeman/soda-storyboard) (web editor, programmatic lettering, PDF export).
This plugin does not ship a layout library. It focuses on two things:

- Free-form panel editing inside the node: drag, resize, grid snap, gutter control
- Layered character state: identity / outfit / action / expression / gaze are stored separately, outfit
  carries over between panels, and you only write an override for the panel where it changes

Choose those projects if you want a ready-made layout library or composition templates; use this plugin when you need a consistent cast across a page and panel layouts that change with the story.

## License

Code: **MIT** (see `LICENSE`).

Third-party: autocomplete vocabulary schema from [ComfyUI-Autocomplete-Plus](https://github.com/newtextdoc1111/ComfyUI-Autocomplete-Plus) (MIT); Danbooru tag names belong to Danbooru.
