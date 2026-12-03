# webgpu-raindrop-fx

为博客背景叠加动态雨滴、凝结微滴、水膜和雾气。组件接受图片、Canvas 或正在播放的视频。主滴折射使用方形 RG 渐变和实时轮廓的径向软遮罩，凝结微滴使用内嵌的 RG 与 alpha 贴图。浏览器需要在 HTTPS 或 localhost 下使用 WebGPU。

[Vite 接入示例](examples/with-vite/) · [普通 JavaScript 接入示例](examples/vanilla/index.html)

![WebGPU 雨天玻璃实机截图：雾化背景前的滑动主滴、凝结微滴和清亮水路](docs/images/rain-on-glass.png)

也可将二维游戏的场景画布作为 Canvas 背景源，在上方叠加雨天玻璃效果。若要在其他引擎复用思路，可从[着色器与纹理通道](src/shaders/开发文档.md)了解屏幕空间折射、Metaball 轮廓融合与水膜合成。

WebGPU / WGSL rain-on-glass effect for 2D games and web backgrounds. Supports screen-space refraction over live video, images and Canvas.

## 从 GitHub 安装

```bash
npm install "git+https://github.com/yong-yuan-de-e/webgpu-raindrop-fx.git#v0.2.4"
```

npm 12 默认限制 Git 依赖。使用 npm 12 时，在上面的安装命令中加上 `--allow-git=root`。博客 CI 使用 `npm ci` 时也加上这个选项。

`v0.2.4` 带有 ESM、TypeScript 声明以及可用 `<script>` 加载的 `dist/webgpu-raindrop-fx.global.js`。普通脚本加载后使用全局构造函数 `RaindropFX`。从源码修改组件后，运行 `npm ci`、`npm run check` 和 `npm run build` 重新生成发行文件。

## 接入已有视频背景

把一个空的 canvas 放在视频上方，给它设置与视频相同的显示区域（例如在定位容器内使用 `position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none`）。视频由博客负责播放。客户端挂载时调用下面的函数，卸载时调用它返回的清理函数。普通图片可直接使用构造参数 `background: './bg.jpg'`。

```ts
import RaindropFX from 'webgpu-raindrop-fx'

function mountRain(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  let active = true
  canvas.style.visibility = 'hidden'
  if (!RaindropFX.isSupported()) return () => {}

  function size() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
    return [Math.max(1, Math.round(canvas.clientWidth * ratio)),
            Math.max(1, Math.round(canvas.clientHeight * ratio))] as const
  }
  const [width, height] = size()
  canvas.width = width
  canvas.height = height
  const rain = new RaindropFX({ canvas, preset: 'medium', transparentBackground: true,
    onError: message => { dispose(); console.warn(message) },
  })
  const observer = new ResizeObserver(() => {
    const [w, h] = size()
    if (w !== canvas.width || h !== canvas.height) rain.resize(w, h)
  })

  function dispose() {
    if (!active) return
    active = false
    observer.disconnect()
    rain.destroy()
    canvas.style.visibility = 'hidden'
  }
  async function start() {
    await rain.start()
    if (!active) return
    await rain.setBackground({ type: 'video', source: video })
    if (!active) return
    observer.observe(canvas)
    canvas.style.visibility = 'visible'
  }
  void start().catch(error => { dispose(); console.warn(error) })
  return dispose
}
```

宿主视频和画布应采用相同的居中 cover 裁切。跨域视频需要在设置视频源前配置 `crossOrigin`，并由视频服务允许该来源。静态背景、预设切换和浏览器脚本示例见 [examples](examples/)。

## 背景来源（统一事务入口）

```ts
// 图片：URL 或 Blob（裸 string 按图片处理，与历史行为一致）
await rain.setBackground('./bg.jpg')
await rain.setBackground(file)                          // File/Blob，MIME 为 image/*

// 视频：URL/Blob 必须显式声明类型（不按扩展名猜测）
await rain.setBackground({ type: 'video', source: './bg.mp4' })
await rain.setBackground({ type: 'video', source: file })

// 宿主自带的 HTMLVideoElement：组件只读帧，不暂停、不改 src、不移除节点，
// 播放与生命周期完全归宿主——避免同一可见视频被重复解码。
await rain.setBackground({ type: 'video', source: hostVideoElement })

// Canvas：组件每帧读取其当前画面（含程序生成/外部绘制）
await rain.setBackground({ type: 'canvas', source: myCanvas })
```

- 换源成功才替换；失败保留旧可用背景并原样抛错。
- 图片→视频→图片切换的事务（挂起/恢复/清理）由组件内部完成。
- 组件自建的视频元素与 Blob URL 由组件清理；`destroy()` 统一释放。
- 透明模式：`new RaindropFX({ canvas, transparentBackground: true })` 输出 premultiplied 透明层，
  可叠在宿主自绘背景上。注意：**水的折射采样来自传入的背景源**；若用 CSS 显示另一份背景，
  需保证它与组件输入一致，组件不会读取任意 DOM 最终画面。

## 预设与倍率

```ts
rain.applyPreset('heavy')                 // 小雨 light / 中雨 medium / 大雨 heavy
rain.applyPreset('heavy', { keepSimulation: true })   // 保留当前雨滴与水膜
rain.setOptions({ intensity: 6 })         // 雨量倍率（0.05～10）
rain.setOptions({ refraction: 1.5 })      // 折射倍率
rain.setOptions({ mist: false })          // 高级参数：只改自己，不重算倍率
```

- 预设记录**有效引擎参数**（直接复制即用）与**滑杆基准**（intensity/refraction）。
  应用预设后继续调倍率，按预设自己的基准换算：例如大雨（3）调到 6，有效间隔减半、微滴率翻倍。
- 参数合并顺序固定：**默认参数 → 预设有效参数 → 显式高级参数 → 本次雨量/折射倍率**。
- `setOptions` 只更新本次给出的字段；「恢复默认参数」用 `resetOptions()`，
  「重置模拟」用 `reset()`——两个操作互相独立。

## 配置导出

```ts
const snapshot = rain.getOptions()
// { schemaVersion: 1,
//   ui: { intensity, refraction, presetId },   // 用户视角倍率
//   effective: { … },                          // 引擎生效参数（不含宿主字段）
//   host: { width, height } }                  // 宿主运行状态
```

快照为深拷贝，修改它不影响实例。自定义预设需携带 `schemaVersion: 1`，
历史快照（无版本号）会被 `applyPreset` 明确拒绝，不会静默导入。

## 完整参数

全部默认参数（含逐项中文注释）在仓库的 `src/settings.ts`（发行包不含源码，仓库内可点开
[`src/settings.ts`](src/settings.ts)）；面向使用者的**参数清单**（含单位约定与已失效的
兼容字段标注）随包分发：[`docs/参数清单.md`](docs/参数清单.md)。
高级用法：实例的 `rain.options` 仍是扁平可写参数表（试验场的滑杆就是这么做的），
`setOptions` 是带校验与缓存失效处理的推荐入口。

## 错误处理

- 实例级：构造时传 `onError`。设备丢失、视频运行期失败都走这条通道，
  **不经过任何全局事件**——多实例互相隔离。
- `start()` 失败（无 WebGPU、设备创建失败等）以 rejected Promise 表达。
- 加载期间 `stop()`/`destroy()` 会安全取消（换源等待被主动终止、临时播放器
  与 Blob URL 一并清理），不留长期 pending 的 Promise。

## TypeScript 类型说明

- **TypeScript ≥ 7**：`lib.dom` 自带 WebGPU 声明，零配置可用（`skipLibCheck` 开关无关）。
- **TypeScript 5.x/6.x**：请自行安装并引用 `@webgpu/types`
  （本包将其声明为**可选 peer 依赖**，不会强制注入）。
  包内声明不携带三斜线引用，避免与自带 WebGPU 类型的 TS 版本产生重复声明冲突。

## 多实例

每实例拥有独立的模拟、纹理与回调；单个实例 `destroy()` 不影响其他实例的动画或视频。

## 仓库结构与开发

```text
src/         正式组件（core 模拟与渲染 / background 背景 / shaders 内嵌 WGSL）
playground/  主试验场：调参面板、光学验证、基准工具（高级调参能力与组件完全同源）
examples/    Vite 与普通浏览器脚本两种接入示例
docs/        开发文档入口、参数清单
```

常用命令：

```bash
npm run dev        # 试验场 + 示例开发服务器（端口 5197）
npm run check      # 组件和试验场的 TypeScript 检查
npm run build      # dist 产物（ESM + 浏览器包 + d.ts）
```

运行 `npm run dev` 后，访问 `/examples/vanilla/` 体验普通脚本示例。Vite 接入流程见[示例说明](examples/with-vite/README.md)。

改着色器/参数后刷新页面即生效；试验场调参面板 DOM 在启动时一次性构建，
改代码后需整页刷新。模块入口见[开发文档](docs/开发文档.md)。

## 许可

MIT（见 [LICENSE](LICENSE)）；上游 raindrop-fx 的 MIT 授权见
[THIRD-PARTY-LICENSE.txt](THIRD-PARTY-LICENSE.txt)。
试验场与 Vite 示例共用程序生成的背景图。

## 鸣谢

感谢[SardineFish的渲染效果参考](https://github.com/SardineFish/raindrop-fx),大佬的渲染思路对我启发巨大。
同时也感谢deepseek与chatgpt，ai时代让我能够更高效的学习渲染逻辑和更轻松地开发代码，祝愿二维模拟渲染能够更好的进步。
