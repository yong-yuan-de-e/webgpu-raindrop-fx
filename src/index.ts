import { rect } from './core/random.ts'
import { RaindropRenderer } from './core/renderer.ts'
import { RaindropSimulator } from './core/simulator.ts'
import { DEFAULT_OPTIONS } from './settings.ts'
import { VideoBackground, isVideoFile } from './background/video-background.ts'
import {
  WEATHER_PRESETS,
  intervalBaseFrom,
  refractionBaseFrom,
  defaultIntervalBase,
  intervalAt,
  microRateAt,
  isUsableMultiplier,
  validatePresetInput,
  type IntervalBase,
} from './presets.ts'
import type {
  BackgroundSourceInput,
  ExportedConfig,
  FrameTime,
  RaindropOptions,
  WeatherPreset,
} from './types.ts'

const RAIN_TICK_MS = 1000 / 60
const RAIN_TICK_SECONDS = 0.03 // 保留原来在 60 Hz 下的运动与蒸发节奏。

// 门面参数与引擎参数分别处理。
const HOST_CONFIG_KEYS = new Set([
  'canvas', 'width', 'height', 'viewport', 'background',
  'preset', 'intensity', 'refraction', 'onError', 'onStatus',
])

/** 构造入参：canvas 必填；其余字段见类型文件与 README。 */
export type RaindropFXConfig = Partial<RaindropOptions> & {
  canvas: HTMLCanvasElement
  /** 可选预设：内置 ID（light / medium / heavy）或符合 schemaVersion 1 的自定义预设。 */
  preset?: string | WeatherPreset
  /** 初始雨量倍率。缺省时跟随预设自带倍率（未选预设则为 1）。 */
  intensity?: number
  /** 初始折射倍率。缺省时跟随预设自带倍率（未选预设则为 1）。 */
  refraction?: number
  /** 实例级错误回调：设备丢失、视频运行期失败等。不经过任何全局事件。 */
  onError?: (message: string, error?: unknown) => void
  /** 素材加载状态回调。 */
  onStatus?: (message: string) => void
}

/** setOptions 接受的补丁：高级参数任选，另加两个 UI 倍率。 */
export type RaindropOptionsPatch = Partial<Omit<RaindropOptions, 'canvas' | 'width' | 'height' | 'viewport'>> & {
  intensity?: number
  refraction?: number
}

export { DEFAULT_OPTIONS } from './settings.ts'
export { WEATHER_PRESETS, RAIN_INTENSITY_RANGE, REFRACTION_RANGE } from './presets.ts'
export { isVideoFile } from './background/video-background.ts'
export type {
  BackgroundSourceInput,
  ExportedConfig,
  FrameTime,
  RaindropOptions,
  SimulationOptions,
  WeatherPreset,
  IntensityRange,
} from './types.ts'
export type { RenderOptions } from './core/renderer.ts'
export type { WaterFilmOptions } from './core/water-film.ts'

export default class RaindropFX {
  options: RaindropOptions
  simulator: RaindropSimulator
  renderer: RaindropRenderer
  animHandle: number
  assetsLoaded: boolean
  /** 背景帧提交后、渲染前执行的宿主回调。 */
  private beforeRenderHost?: (time: FrameTime) => void
  private simulationTime = 0
  private loadingAssets?: Promise<void>
  private runGeneration = 0
  private destroyed = false
  private readonly videoBackground: VideoBackground
  private readonly onError?: (message: string, error?: unknown) => void
  private readonly onStatus?: (message: string) => void
  /** 当前 UI 雨量 / 折射倍率与预设选择（getOptions 的 ui 段）。 */
  private uiIntensity = 1
  private uiRefraction = 1
  private presetId: string | null = null
  /** 背景种类标记：setBackground 成功后更新。 */
  private backgroundKind: 'image' | 'video' | 'canvas' | 'none' = 'none'
  /** 公开 Canvas 背景源：非空时每个渲染帧前重新提交。 */
  private canvasBackground: HTMLCanvasElement | null = null
  /** 换源事务编号：任何一次 setBackground（含失败的）都会递增；提交前比对，过时结果一律丢弃。 */
  private backgroundTx = 0
  /** 当前换源的图片加载：换源或销毁时同时取消网络与解码等待。 */
  private backgroundLoad?: AbortController
  /** 统一换算基准（分轴）：从预设（或默认值/显式有效值）反推，见 presets.ts。 */
  private intervalBase: IntervalBase
  private refractionBase: number

  constructor(config: RaindropFXConfig) {
    const canvas = config.canvas
    const width = config.width ?? canvas.width
    const height = config.height ?? canvas.height

    // 依次应用默认值、预设、显式引擎参数和显式倍率。
    const options = structuredClone(DEFAULT_OPTIONS) as { -readonly [K in keyof RaindropOptions]: RaindropOptions[K] }
    options.viewport = rect(width, height)
    options.background = config.background ?? ''

    let appliedPreset: WeatherPreset | null = null
    if (config.preset != null) {
      appliedPreset = resolvePreset(config.preset)
      Object.assign(options, structuredClone(appliedPreset.options))
      this.presetId = appliedPreset.id ?? null
    }

    for (const [key, value] of Object.entries(config)) {
      if (HOST_CONFIG_KEYS.has(key) || !Object.hasOwn(DEFAULT_OPTIONS, key) || value === undefined) continue
      ;(options as unknown as Record<string, unknown>)[key]
        = (value && typeof value === 'object') ? structuredClone(value) : value
    }

    this.uiIntensity = config.intensity ?? appliedPreset?.intensity ?? 1
    this.uiRefraction = config.refraction ?? appliedPreset?.refraction ?? 1
    if (!isUsableMultiplier(this.uiIntensity) || !isUsableMultiplier(this.uiRefraction)) {
      throw new Error('intensity / refraction 必须为有限正数')
    }
    const presetIntervalBase = appliedPreset
      ? intervalBaseFrom(appliedPreset.options, appliedPreset.intensity)
      : defaultIntervalBase(DEFAULT_OPTIONS)
    const presetRefractionBase = appliedPreset
      ? refractionBaseFrom(appliedPreset.options, appliedPreset.refraction)
      : refractionBaseFrom(DEFAULT_OPTIONS, 1)
    if (config.intensity !== undefined) {
      // 显式引擎值作为倍率 1 的基准。
      const captured = (config.spawnInterval !== undefined || config.dropletsPerSeconds !== undefined)
        ? intervalBaseFrom(options, 1)
        : presetIntervalBase
      options.spawnInterval = intervalAt(captured, config.intensity)
      options.dropletsPerSeconds = microRateAt(captured, config.intensity)
    }
    if (config.refraction !== undefined) {
      const capturedRefraction = (config.refractScale !== undefined)
        ? refractionBaseFrom(options, 1)
        : presetRefractionBase
      options.refractScale = capturedRefraction * config.refraction
    }
    // 从最终生效值还原各自的倍率基准，供后续单独调整。
    this.intervalBase = intervalBaseFrom(options, this.uiIntensity)
    this.refractionBase = refractionBaseFrom(options, this.uiRefraction)
    if (config.viewport) options.viewport = config.viewport

    options.canvas = canvas
    options.width = width
    options.height = height
    this.options = options as RaindropOptions

    // 模拟器与渲染器共享此实例的参数。
    this.simulator = new RaindropSimulator(this.options)
    this.renderer = new RaindropRenderer(this.options)
    this.animHandle = 0
    this.assetsLoaded = false
    this.onError = config.onError
    this.onStatus = config.onStatus
    this.renderer.onDeviceLost = (message) => {
      this.stop()
      this.onError?.(message)
    }
    this.videoBackground = new VideoBackground(this.renderer, {
      onStatus: (message) => this.onStatus?.(message),
      onError: (message) => this.onError?.(message),
    })
  }

  /** 浏览器是否具备 WebGPU 入口（不含设备创建，实际能力以 start() 结果为准）。 */
  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.gpu
  }

  /** 首次启动加载资源，重复调用共享启动过程。 */
  async start(): Promise<void> {
    if (this.destroyed) throw new Error('雨滴实例已销毁')
    if (this.animHandle) return
    const generation = ++this.runGeneration
    if (!this.assetsLoaded) {
      this.loadingAssets ??= this.renderer.loadAssets().then(() => {
        this.assetsLoaded = true
      }).finally(() => {
        this.loadingAssets = undefined
      })
      await this.loadingAssets
    }
    // 等待期间可能发生暂停、销毁或另一次启动。
    if (generation !== this.runGeneration || this.destroyed || this.animHandle) return

    let lastFrameTime: number | undefined
    let pendingTime = 0
    const frame = (now: number) => {
      // 卡顿时至多补四步。
      pendingTime = Math.min(RAIN_TICK_MS * 4, pendingTime + (now - (lastFrameTime ?? now)))
      lastFrameTime = now
      let simulated = 0
      while (pendingTime + 1e-6 >= RAIN_TICK_MS) {
        pendingTime = Math.max(0, pendingTime - RAIN_TICK_MS)
        simulated += RAIN_TICK_SECONDS
        this.simulationTime += RAIN_TICK_SECONDS
        this.simulator.update({ dt: RAIN_TICK_SECONDS, total: this.simulationTime })
      }
      const time = { dt: simulated, total: this.simulationTime }
      this.runBeforeRender(time)
      this.render(time, false)
      if (generation === this.runGeneration) this.animHandle = requestAnimationFrame(frame)
    }
    this.animHandle = requestAnimationFrame(frame)
    this.videoBackground.resume()
  }

  /** 暂停动画及自建视频，保留当前画面。 */
  stop(): void {
    this.runGeneration += 1
    cancelAnimationFrame(this.animHandle)
    this.animHandle = 0
    this.videoBackground.pause()
  }

  /** 传入画布像素尺寸。暂停时也重绘一帧。 */
  resize(width: number, height: number): void {
    this.options.width = width
    this.options.height = height
    this.options.viewport = rect(width, height)
    this.simulator.options.viewport = this.options.viewport
    this.simulator.resize()
    this.renderer.resize(width, height)
    if (!this.animHandle && this.assetsLoaded) this.render({ dt: 0, total: this.simulationTime })
  }

  /** 换源成功才替换，失败保留原背景；宿主视频只读帧。 */
  async setBackground(source: BackgroundSourceInput): Promise<void> {
    if (this.destroyed) throw new Error('雨滴实例已销毁')
    const resolved = resolveBackgroundSource(source)
    const tx = ++this.backgroundTx
    this.backgroundLoad?.abort()
    const load = new AbortController()
    this.backgroundLoad = load
    const isCurrent = (): boolean => !this.destroyed && tx === this.backgroundTx && !load.signal.aborted
    const hadVideo = this.videoBackground.busy
    const previousImage = this.options.background

    if (resolved.kind !== 'video' && hadVideo) this.videoBackground.suspendForImageSwitch()
    try {
      if (resolved.kind === 'video') {
        const source = resolved.source as string | Blob | HTMLVideoElement
        if (source instanceof HTMLVideoElement) await this.videoBackground.attach(source)
        else await this.videoBackground.loadSource(source)
        if (!isCurrent()) return
        this.canvasBackground = null
        this.backgroundKind = 'video'
      } else if (resolved.kind === 'canvas') {
        const canvasSource = resolved.source as HTMLCanvasElement
        this.videoBackground.clear()
        this.canvasBackground = canvasSource
        this.renderer.setBackgroundFrame(canvasSource) // 首帧立即上屏
        this.backgroundKind = 'canvas'
      } else {
        await this.renderer.setBackground(resolved.source as string | Blob, isCurrent, load.signal)
        if (!isCurrent()) return
        if (hadVideo) this.videoBackground.clear()
        this.canvasBackground = null
        this.options.background = resolved.source as string | Blob
        this.backgroundKind = 'image'
      }
    } catch (error) {
      // 已被替换的事务不得回滚当前背景。
      if (!isCurrent()) return
      if (resolved.kind !== 'video' && hadVideo) this.videoBackground.resumeAfterImageSwitch()
      if (resolved.kind === 'image') this.options.background = previousImage
      throw error
    } finally {
      if (this.backgroundLoad === load) this.backgroundLoad = undefined
    }
  }

  /** 内部视频先提交最新帧，再执行宿主回调。 */
  setBeforeRender(callback: ((time: FrameTime) => void) | undefined): void {
    this.beforeRenderHost = callback
  }

  /** 仅更新给定字段，每个倍率轴维护独立基准。 */
  setOptions(patch: RaindropOptionsPatch): void {
    if (this.destroyed) throw new Error('雨滴实例已销毁')
    const { intensity, refraction, ...rest } = patch
    let intervalAdvanced = false
    let refractionAdvanced = false
    for (const [key, value] of Object.entries(rest)) {
      if (value === undefined || !Object.hasOwn(this.options, key)) continue
      assertFiniteNumbers(key, value)
      ;(this.options as unknown as Record<string, unknown>)[key]
        = (value && typeof value === 'object') ? structuredClone(value) : value
      if (key === 'spawnInterval' || key === 'dropletsPerSeconds') intervalAdvanced = true
      if (key === 'refractScale') refractionAdvanced = true
    }
    if (intensity !== undefined) this.setIntensity(intensity)
    else if (intervalAdvanced) this.intervalBase = intervalBaseFrom(this.options, this.uiIntensity)
    if (refraction !== undefined) this.setRefraction(refraction)
    else if (refractionAdvanced) this.refractionBase = refractionBaseFrom(this.options, this.uiRefraction)
    if (rest.transparentBackground !== undefined && this.assetsLoaded) {
      this.renderer.context.configure({
        device: this.renderer.device,
        format: this.renderer.format,
        alphaMode: this.options.transparentBackground ? 'premultiplied' : 'opaque',
      })
    }
    if (!this.animHandle && this.assetsLoaded) this.render({ dt: 0, total: this.simulationTime })
  }

  /** 设置雨量倍率（有限正数）。 */
  setIntensity(value: number): void {
    if (!isUsableMultiplier(value)) throw new Error(`雨量倍率必须为有限正数，收到 ${String(value)}`)
    this.uiIntensity = value
    this.options.spawnInterval = intervalAt(this.intervalBase, value)
    this.options.dropletsPerSeconds = microRateAt(this.intervalBase, value)
    if (!this.animHandle && this.assetsLoaded) this.render({ dt: 0, total: this.simulationTime })
  }

  /** 设置折射倍率（有限正数）。 */
  setRefraction(value: number): void {
    if (!isUsableMultiplier(value)) throw new Error(`折射倍率必须为有限正数，收到 ${String(value)}`)
    this.uiRefraction = value
    this.options.refractScale = this.refractionBase * value
    if (!this.animHandle && this.assetsLoaded) this.render({ dt: 0, total: this.simulationTime })
  }

  /** 当前 UI 倍率与预设选择。 */
  getUiState(): { intensity: number; refraction: number; presetId: string | null; backgroundKind: 'image' | 'video' | 'canvas' | 'none' } {
    return {
      intensity: this.uiIntensity,
      refraction: this.uiRefraction,
      presetId: this.presetId,
      backgroundKind: this.backgroundKind,
    }
  }

  /** 预设只覆盖已记录的字段；keepSimulation 可保留当前雨滴和水膜。 */
  applyPreset(idOrPreset: string | WeatherPreset, applyOptions: { keepSimulation?: boolean } = {}): void {
    if (this.destroyed) throw new Error('雨滴实例已销毁')
    const preset = resolvePreset(idOrPreset)
    Object.assign(this.options, structuredClone(preset.options))
    this.intervalBase = intervalBaseFrom(preset.options, preset.intensity)
    this.refractionBase = refractionBaseFrom(preset.options, preset.refraction)
    this.uiIntensity = preset.intensity
    this.uiRefraction = preset.refraction
    this.presetId = preset.id ?? null
    if (!applyOptions.keepSimulation) this.reset()
    if (!this.animHandle && this.assetsLoaded) this.render({ dt: 0, total: this.simulationTime })
  }

  /** 返回包含 UI 倍率、有效参数和宿主尺寸的独立快照。 */
  getOptions(): ExportedConfig {
    const { viewport: _viewport, background: _background, canvas: _canvas, width, height, ...effective } = this.options
    return {
      schemaVersion: 1,
      ui: {
        intensity: this.uiIntensity,
        refraction: this.uiRefraction,
        presetId: this.presetId,
      },
      effective: structuredClone(effective) as ExportedConfig['effective'],
      host: { width, height },
    }
  }

  /** 清空模拟与雨层，保留配置和背景。 */
  reset(): void {
    this.simulator = new RaindropSimulator(this.options)
    if (this.assetsLoaded) this.renderer.clearPersistent()
  }

  /** 恢复出厂参数，保留宿主尺寸与背景。 */
  resetOptions(): void {
    const { viewport, background, canvas, width, height } = this.options
    const restored = structuredClone(DEFAULT_OPTIONS) as { -readonly [K in keyof RaindropOptions]: RaindropOptions[K] }
    restored.viewport = viewport
    restored.canvas = canvas
    restored.width = width
    restored.height = height
    restored.background = background
    this.options = restored as RaindropOptions
    this.simulator.options = this.options
    this.renderer.options = this.options
    this.intervalBase = defaultIntervalBase(DEFAULT_OPTIONS)
    this.refractionBase = refractionBaseFrom(DEFAULT_OPTIONS, 1)
    this.uiIntensity = 1
    this.uiRefraction = 1
    this.presetId = null
    if (!this.animHandle && this.assetsLoaded) this.render({ dt: 0, total: this.simulationTime })
  }

  /** 释放实例资源，宿主提供的画布与视频仍归宿主管理。 */
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.backgroundTx += 1
    this.backgroundLoad?.abort()
    this.backgroundLoad = undefined
    this.stop()
    this.canvasBackground = null
    this.videoBackground.destroy()
    if (this.loadingAssets) {
      void this.loadingAssets.then(() => this.renderer.destroy(), () => this.renderer.destroy())
    } else {
      this.renderer.destroy()
    }
  }

  update(time: FrameTime): void {
    this.simulator.update(time)
    this.runBeforeRender(time)
    this.render(time, false)
  }

  render(time: FrameTime, refreshFilm = true): void {
    // 宿主画布内容可逐帧变化。
    if (this.canvasBackground) this.renderer.setBackgroundFrame(this.canvasBackground)
    this.renderer.render(this.simulator.raindrops, time, this.simulator.waterFilm, refreshFilm)
  }

  private runBeforeRender(time: FrameTime): void {
    this.videoBackground.beforeRender()
    this.beforeRenderHost?.(time)
  }
}

/** 解析预设入参：内置 ID（键名或 id 字段）或经校验的自定义预设对象。 */
function resolvePreset(idOrPreset: string | WeatherPreset): WeatherPreset {
  if (typeof idOrPreset === 'string') {
    if (idOrPreset in WEATHER_PRESETS) return WEATHER_PRESETS[idOrPreset as keyof typeof WEATHER_PRESETS]
    for (const preset of Object.values(WEATHER_PRESETS)) {
      if (preset.id === idOrPreset) return preset
    }
    throw new Error(`未知预设 ID：${idOrPreset}（内置：${Object.keys(WEATHER_PRESETS).join(' / ')}）`)
  }
  return validatePresetInput(idOrPreset)
}

/** 裸 URL 视作图片，视频 URL 需指定类型，Blob 根据 MIME 判断。 */
function resolveBackgroundSource(source: BackgroundSourceInput): { kind: 'image' | 'video' | 'canvas'; source: string | Blob | HTMLVideoElement | HTMLCanvasElement } {
  if (source instanceof HTMLVideoElement) return { kind: 'video', source }
  if (source instanceof HTMLCanvasElement) return { kind: 'canvas', source }
  if (typeof source === 'string') return { kind: 'image', source }
  if (source instanceof Blob) {
    if (source.type.startsWith('image/')) return { kind: 'image', source }
    if (source.type.startsWith('video/')) return { kind: 'video', source }
    throw new Error('无法从 Blob 判断背景类型（MIME 为空）；请用 { type: "image" | "video", source } 显式声明')
  }
  if (typeof source === 'object' && source !== null && 'type' in source) {
    const typed = source as { type: string; source: unknown }
    if (typed.type === 'image' || typed.type === 'video' || typed.type === 'canvas') {
      return { kind: typed.type, source: typed.source as string | Blob | HTMLVideoElement | HTMLCanvasElement }
    }
    throw new Error(`未知背景类型：${String(typed.type)}`)
  }
  throw new Error('无法识别的背景来源；URL 请用 { type: "video", source } 显式声明视频')
}

/** 在入口检查参数和元组中的数字是否有限。 */
function assertFiniteNumbers(key: string, value: unknown): void {
  const check = (v: unknown): void => {
    if (typeof v === 'number' && !Number.isFinite(v)) {
      throw new Error(`参数 ${key} 含非有限数值：${String(v)}`)
    }
  }
  if (Array.isArray(value)) value.forEach(check)
  else check(value)
}
