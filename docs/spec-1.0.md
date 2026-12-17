# ExecSVG 1.0 规范

版本：1.0（v0.1.0 实现快照，2026-12-17）

ExecSVG 是一套「可执行多模态 SVG」约定：一份纯文本 SVG 同时承载
**CodeImage**（静态矢量）、**CodeVideo**（动效）、**CodeLanguage**（可编辑文字）
与 **CodeAudio**（C-DCT 余弦系数音频）。本规范定义 P0 参考实现所接受的子集与校验边界。

> 本规范由 ExecSVG 自研项目定义，参考了 Qwen-SVG 公开 README 与公开样例所展示的
> AudioSVG 线格式；实现代码、样例和评测均为原创，不包含 Qwen-SVG 的权重或推理代码。

## 1. 文档模型

| 项目 | 约定 |
|---|---|
| 编码 | UTF-8 文本，XML 1.0 |
| 大小 | ≤ 2,000,000 字节 |
| 元素 | ≤ 20,000 个；最大嵌套深度 ≤ 128 |
| 声明 | 禁止 `<!DOCTYPE>` 与 `<!ENTITY>`（在任何解析前拒绝） |
| 根元素 | `<svg xmlns="http://www.w3.org/2000/svg">`，必须带合法 `viewBox="x y w h"`，`w > 0`、`h > 0` |
| `width`/`height` | 可选；可为 `960` 或 `960px`；不参与布局缩放判断 |
| 命名空间 | SVG 元素必须是 SVG 命名空间；`urn:audio-mdct` 只允许出现在 CodeAudio 轨道内；其它命名空间报错 |

渲染尺寸以 `viewBox` 为准；`execsvg render` 按 viewBox 宽高与 `--scale` 生成 PNG。

## 2. 元素白名单

以下元素被允许，其余元素（如 `foreignObject`、`iframe`、`video`、`canvas`、`a` 等）报
`element.unknown`：

```
svg g defs title desc metadata style script symbol use
path rect circle ellipse line polyline polygon
text tspan textPath
linearGradient radialGradient stop
clipPath mask pattern marker image
filter feGaussianBlur feOffset feMerge feMergeNode feFlood feComposite
feColorMatrix feBlend feDropShadow feTurbulence feDisplacementMap
animate animateTransform animateMotion set mpath
```

`image` 只允许 `data:image/...` 内联数据；禁止任何外部资源。

## 3. 安全规则与告警

### 3.1 错误（导致 `ok=false`）

| code | 含义 |
|---|---|
| `xml.parse` | XML 不可解析、超出大小上限、含 DOCTYPE/ENTITY |
| `root.not-svg` | 根元素不是 SVG 命名空间的 `<svg>` |
| `root.missing-viewbox` / `root.invalid-viewbox` | 缺少或非法 viewBox |
| `element.unknown` | 元素不在白名单 |
| `element.foreign-namespace` | 未知命名空间元素 |
| `attr.event-handler` | `on*` 内联事件属性 |
| `attr.javascript-url` | `javascript:` 伪协议 |
| `attr.external-reference` / `attr.external-url` | 外链 `href`、`url(http…)` |
| `image.external` | `<image>` 使用外部资源 |
| `script.external` | `<script src>` 外链脚本 |
| `css.import` / `css.expression` / `css.javascript-url` / `css.external-url` | 危险 CSS |
| `id.empty` / `id.duplicate` | 空 id / 重复 id |
| `ref.unresolved` | `url(#id)` 或 `href="#id"` 指向不存在的 id |
| `doc.too-large` | 超过元素数或深度上限 |
| `audio.invalid` | CodeAudio 轨道不满足第 6 节格式 |
| `animation.not-static` / `script.forbidden` / `audio.not-static` / `image.not-static` | `--static-only` 模式下出现可执行或动态内容 |

### 3.2 告警（不影响 `ok`）

| code | 含义 |
|---|---|
| `script.inline` | 存在内嵌脚本：这是可执行内容，只能在隔离的查看器/沙箱里渲染 |
| `script.network-api` | 脚本文本出现 `fetch` / `XMLHttpRequest` / `WebSocket` / `EventSource` / `sendBeacon` / `importScripts` |
| `script.dynamic-eval` | 脚本使用 `eval(` / `new Function(` |
| `structure.ungrouped` | 有多个图形/文字却没有 `<g>` 分组，不利于图层编辑 |
| `root.size-unparsed` / `root.size-without-viewbox` | 尺寸写法非纯像素或缺少 viewBox 时的提示 |
| `attr.empty-reference` / `attr.data-reference` | 空引用；在非 `<image>` 上使用 data: URI |

### 3.3 信任边界

校验器是静态检查器，不是沙箱。通过校验的文本仍可能执行内嵌脚本。

- 静态资产使用 `--static-only`（或 API 的 `staticOnly: true`），从而拒绝脚本、动画与音频。
- 带脚本的资产只在无同源权限的 sandbox iframe（`sandbox="allow-scripts"`）或独立浏览器上下文中渲染。
- 参考实现不发起任何网络请求；`audio-player` 运行时不含 `fetch`/`eval`。

## 4. CodeImage（静态矢量）

- 用 `path`、基本图形、渐变与透明度塑造对象，用 `<g id="…">` 按对象/图层分组。
- 每个 `id` 在文档内唯一；被引用的渐变、裁剪、滤镜必须存在。
- 校验器产出图层树（命名分组嵌套结构）与统计：`shapes`、`paths`、`groups`、`gradients`…
- 样例：`samples/ink-garden.svg`（山色有无中）。

## 5. CodeVideo（动效）与 CodeLanguage（文字）

### 5.1 CodeVideo

- 允许 SMIL：`<animate>`、`<animateTransform>`、`<animateMotion>`、`<set>`；
  也允许 CSS `@keyframes`（写在 `<style>` 中）驱动 `transform/opacity/…`。
- `stats.animations` = SMIL 动画元素数 + CSS `@keyframes` 数量。
- 浏览器运行时播放音频时会把文档中的 CSS 动画暂停，并以音频时钟驱动
  `animation.currentTime`，实现声画同步；无音频时动画按浏览器默认行为运行。
- 样例：`samples/morning-rise.svg`（晨光）。

### 5.2 CodeLanguage

- 可编辑文字使用 `<text>` / `<tspan>`（可检索、可改写）；
- 中文竖排可用 `style="writing-mode: vertical-rl; text-orientation: upright"`；
- 书法轮廓可用 `<path>`，但它不再可当作文本编辑；
- 样例：`samples/poem-chunxiao.svg`（《春晓》孟浩然，竖排 `<text>`）。

## 6. CodeAudio（C-DCT 音频）

### 6.1 轨道位置

允许两种等价格式：

1. **直接轨道**（本实现生成的默认形式）：`<audio xmlns="urn:audio-mdct">` 作为
   SVG 文档中的直接子元素（任意位置，通常位于根元素末尾、`<script>` 之前）。
2. **兼容包装**（公开样例格式）：`<metadata id="av-export-audio"><![CDATA[<svg …>
   …<audio xmlns="urn:audio-mdct">…</audio>…</svg>]]></metadata>`，
   读取器会解析 CDATA 内的 `<audio>`。

每个文档至多一条 CodeAudio 轨道。

### 6.2 轨道属性

```xml
<audio xmlns="urn:audio-mdct"
       profile="mdct-r16000-h512-q9-legacybg"
       rate="16000" samples="51200" duration="3.2s"
       noiseGain="0.5" peak="0.99">
  <g id="mdct-main"> … </g>
  <g id="stochastic-background"> … </g>
</audio>
```

- `profile`：`mdct-r{16000|24000}-h{hop}-q9-legacybg`，`hop ∈ {128,192,256,384,512,576,768,1024,1152,1536}`。
  本仓库的编码器固定输出 `mdct-r16000-h512-q9-legacybg`；解码器接受全部合法组合。
- `rate ∈ {16000,24000}`，`1 ≤ samples ≤ 1,440,000`，`duration` 必须等于 `samples / rate`（误差 ≤ 0.002）。
- `noiseGain ∈ [0,2]`；`peak ∈ {0, 0.99}`（峰值限制）。
- 帧数 `frameCount = ceil(samples / hop) + 1`；第 `t` 帧时间戳为 `t·hop/rate` 秒。
  时间戳必须严格落在 hop 网格上（十进制最多 7 位小数）。

### 6.3 余弦层 `mdct-main`

- 由若干 `<g at="…s" gainDb="…">` 段组成：段起点必须是 16 帧的整数倍且递增；
  `gainDb ∈ [-200,60]`。
- 每段内是递增的 `<cosine at="…s" gainOffsetDb="…" bins="…"/>` 行，帧号位于 `[start, start+16)`；
  每行增益 `gainDb + gainOffsetDb ∈ [-200,60]`。
- `bins` 是以空格分隔的「起始 bin:值,值,…」分块，例如：
  ```xml
  <cosine at="0s" gainOffsetDb="0" bins="18:7,7 38:-6 57:-6,-6"/>
  ```
  每块从 `first` 开始连续写入；量化系数 `q ∈ [-9,9]`，可含 0；每块最多 16 个值；
  一块不得跨越 `[0, hop/16) [hop/16, hop/4) [hop/4, hop/2) [hop/2, hop]` 四个区域。
  同一行的块按 bin 序号递增。空行写 `bins="0:0"`。

### 6.4 噪声层 `stochastic-background`

- 必须包含 `N = 11` 个 `<band lo="…" hi="…" knots="…"/>`，`lo/hi` 与由
  `[0,150,300,500,800,1200,1800,2500,3500,4700,6200,rate/2]` Hz 经
  `edge = max(0, min(hop, ceil(hz·2·hop/rate − 0.5)))` 求得的边界完全一致。
- `knots` 是以空格分隔的 `时间:增益` 对，增益为 `[-120,10]` dB；首尾必须分别位于帧
  `0` 与 `frameCount−1`，帧号严格递增；帧间线性插值得到每带每帧的 dB 值。
- 解码器：若某 bin 的量化系数为 0 且带增益 > −100 dB，则用种子 73421 的 xorshift32
  噪声填充：`amp = noiseGain · 10^(gain/20) · √3`，`x = (seed>>>0)/2^31 − 1`。
- 本仓库编码器 v0.1 将全部 band 设为 `-120 dB`（即不发送噪声残差），读取器完整支持
  公开样例中的噪声层。

### 6.5 合成公式

记 `N = hop`，窗口 `w[j] = sin(π(j+0.5)/(2N))`，`j ∈ [0, 2N)`。

```
ω_k = π(k+0.5)/N
basis_k[j] = w[j] · cos(ω_k (j + N/2 + 0.5))
scale_t = 10^(gain_t / 20)
A_{t,k} = sign(q) · scale_t · (|q|/9)^2            (q = bins[t·N+k])
y[n] = Σ_t Σ_k (A_{t,k} + noise_{t,k}) · basis_k[n − t·N]
```

把 `y` 中从第 `N` 个样本起的 `samples` 个样本作为输出；若峰值超过 `peak` 则整体缩放。

### 6.6 编码器（参考实现，r16000 / h512）

1. 输入为单声道 PCM；非 16 kHz 输入先线性重采样到 16 kHz（P0 精度取舍）。
2. 对 `padded = [hop 个 0] + x + [2·hop 个尾部]` 做正变换：
   `c_{t,k} = (2/N) · Σ_{j=0}^{2N−1} padded[t·N+j] · w[j] · cos(ω_k(j + N/2 + 0.5))`。
3. 每帧找 `M = max_k |c_{t,k}|`：
   - 若 `M < 1e−9`：`gain_t = −200`、整帧零系数；
   - 否则 `gain_t = clamp(round(20·log10 M), −200, 60)`，`scale = 10^(gain_t/20)`，
     `q = clamp(round(9·√(|c|/scale)), −9, 9) · sign(c)`。
4. 按第 6.3 节写出 `mdct-main`（每 16 帧一个段，段基准增益 = 段首帧增益），
   按第 6.4 节写出 11 个 silent band。

### 6.7 浏览器运行时

`runtime/audio-player.js` 会被原样嵌入生成的声音卡片 `<script><![CDATA[…]]></script>`：

- 只读 `urn:audio-mdct` 轨道或 `metadata#av-export-audio` 包装；
- 首次加载即完成逆 C-DCT 合成（`data-audio-state="ready"`）；
- 首次点击/空格/回车后创建 WebAudio buffer 播放（`playing` → `ended`）；
- 播放期间暂停 CSS 动画并用音频时钟写 `animation.currentTime = position·1000`，同时更新
  `data-audio-time`（秒，3 位小数）；
- 暴露 `window.__execsvgRuntime = { samples, rate, duration, state, play }`；
- 不访问网络、不使用 `eval`。

## 7. 评测口径（种子集）

`bench/run.mjs` 用可复核的确定性检查评价一份 SVG：

- 校验通过率（含负例：外链、事件、悬空引用、重复 id、子集外元素、DOCTYPE、坏 profile）；
- `staticOnly` 拒绝动态/脚本/音频；
- 可编辑文本命中、命名分组数、路径数、动画数、脚本数；
- headless Chrome 渲染成功与输出 PNG 大小；
- CodeAudio 轨道时长/采样率/系数行数/噪声带数/解码 RMS。

当前种子集 `bench/cases.json` 共 13 条（4 条正例 + 9 条负例），13/13 通过。
按立项方案，P0 目标为 100–200 条金牌评测集，扩展计划见 `docs/roadmap.md`。
