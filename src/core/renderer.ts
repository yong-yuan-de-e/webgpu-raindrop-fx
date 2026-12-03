import { BlurRenderer, type TextureTarget } from './blur.ts'
import { BackgroundCompositor, type BackgroundCompositionFrame } from '../background/background-compositor.ts'
import { MetaballRenderer, type MetaballOptions } from './metaball.ts'
import { randomRange } from './random.ts'
import { FILM_CELL_SIZE, type WaterFilm } from './water-film.ts'
import type { RainDrop } from './raindrop.ts'
import type { FrameTime, RaindropOptions } from '../types.ts'

/** 网络可中止；位图解码不可中止，取消时立即结束等待并关闭迟到的位图。 */
async function loadBackgroundBitmap(source: string | Blob, signal?: AbortSignal): Promise<ImageBitmap> {
  signal?.throwIfAborted()
  const loading = (async () => {
    const blob = typeof source === 'string'
      ? await fetch(source, { signal }).then((response) => {
          if (!response.ok) throw new Error(`背景加载失败：HTTP ${response.status}`)
          return response.blob()
        })
      : source
    signal?.throwIfAborted()
    return createImageBitmap(blob)
  })()
  if (!signal) return loading
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      signal.removeEventListener('abort', onAbort)
      reject(signal.reason)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) onAbort()
    void loading.then((bitmap) => {
      signal.removeEventListener('abort', onAbort)
      if (signal.aborted) bitmap.close()
      else resolve(bitmap)
    }, (error: unknown) => {
      signal.removeEventListener('abort', onAbort)
      reject(error)
    })
  })
}

export interface RenderOptions extends MetaballOptions {
  /** 透明模式只输出水珠与雾气，不铺底。 */
  transparentBackground: boolean
  backgroundBlurSteps: number
  backgroundWrapMode: 'clamp' | 'repeat' | 'mirror'
  mist: boolean
  mistColor: [number, number, number, number]
  mistTime: number
  mistBlurStep: number
  dropletsPerSeconds: number
  dropletSize: [number, number]
  /** 微滴可见寿命（模拟秒，0=关闭衰减）：饱和微滴衰减到 smoothRaindrop[0] 可见下阈的时间。 */
  dropletEvaporateTime: number
  waterFilmOpacity: number
  waterFilmFadeThreshold: number
  smoothRaindrop: [number, number]
  refractBase: number
  refractScale: number

  raindropLightPos: [number, number, number, number]
  raindropDiffuseLight: [number, number, number]

  /** metaball 模式擦除带（微滴层+雾气层共用）：低阈=实心体 alpha 下沿。 */
  metaballEraserSize: [number, number]

  flatBackgroundStrength: number
  virtualEnvironmentScale: number
  /** 微色散强度——R/B 通道折射偏移的相对增减比例（0=关闭）。 */
  chromaticAberration: number

}

export { RENDER_DEFAULTS } from '../settings.ts'

// 按模拟秒换算保留率，使饱和微滴在指定寿命后达到可见下阈值。
export function dropletRetention(lifeTime: number, visibleLow: number, dt: number): number {
  if (lifeTime <= 0 || dt <= 0) return 1
  return Math.pow(Math.min(1, Math.max(1e-4, visibleLow)), dt / lifeTime)
}

export interface RenderTarget extends TextureTarget {
  format: GPUTextureFormat
}

function createTarget(
  device: GPUDevice,
  label: string,
  width: number,
  height: number,
  format: GPUTextureFormat = 'rgba8unorm',
  extraUsage = 0,
): RenderTarget {
  const texture = device.createTexture({
    label,
    size: [Math.max(1, width), Math.max(1, height)],
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | extraUsage,
  })
  return { texture, width: Math.max(1, width), height: Math.max(1, height), format }
}

function destroyTarget(target: TextureTarget | undefined): void {
  target?.texture.destroy()
}

// 延迟加载内嵌 WGSL，使 CPU 模拟可在 Node 中独立使用。
type ShaderCodeTable = Record<string, string>

function embeddedShaderCodes(): Promise<ShaderCodeTable> {
  return import('../shaders/index.ts').then(module => module.SHADER_CODES)
}

export class RaindropRenderer {
  blitBuffers: GPUBuffer[] = []
  blitCursor = 0
  metaball!: MetaballRenderer
  canvas: HTMLCanvasElement
  options: RaindropOptions
  width: number
  height: number
  /** 设备丢失回调：由门面接到实例级 onError；不派发全局事件。 */
  onDeviceLost?: (message: string) => void
  backgroundDirty: boolean
  backgroundBlurKey: string
  wrapModeKey: string

  device!: GPUDevice
  context!: GPUCanvasContext
  format!: GPUTextureFormat
  clampSampler!: GPUSampler
  backgroundSampler!: GPUSampler
  blitPipeline!: GPURenderPipeline
  mistAccumulatePipeline!: GPURenderPipeline
  dropletPipeline!: GPURenderPipeline
  erasePipeline!: GPURenderPipeline
  eraseMistPipeline!: GPURenderPipeline
  envBakePipeline!: GPURenderPipeline
  mergedComposePipeline!: GPURenderPipeline
  waterFilmPipeline!: GPURenderPipeline
  blurRenderer!: BlurRenderer
  quadBuffer!: GPUBuffer
  dropletUniformBuffer!: GPUBuffer
  eraseUniformBuffer!: GPUBuffer
  mistEraseUniformBuffer!: GPUBuffer
  composeUniformBuffer!: GPUBuffer
  envBakeUniformBuffer!: GPUBuffer
  defaultTexture!: TextureTarget
  private microdropStamp!: GPUTexture
  originalBackground!: TextureTarget
  private backgroundCompositor: BackgroundCompositor | null = null
  private backgroundCompositorLoading: Promise<void> | null = null
  private compositionActive = false
  private compositionGeneration = 0
  background!: RenderTarget
  raindropComposeTex!: RenderTarget
  private waterFilmThickness?: GPUTexture
  private waterFilmSurface?: GPUTextureView
  private waterFilmSurfaceTexture?: GPUTexture
  private waterFilmBakeGroup?: GPUBindGroup
  private waterFilmSource?: WaterFilm
  private waterFilmRevision = -1
  private waterFilmSurfaceRevision = -1
  dropletTexture!: RenderTarget
  mistTexture!: RenderTarget
  blurryBackground!: RenderTarget
  mistBackground!: RenderTarget
  envTexture!: RenderTarget
  envBakeKey = ''

  constructor(options: RaindropOptions) {
    this.canvas = options.canvas
    this.options = options
    this.width = Math.max(1, options.width)
    this.height = Math.max(1, options.height)
    this.backgroundDirty = true
    this.backgroundBlurKey = ''
    this.wrapModeKey = ''
  }

  async loadAssets(): Promise<void> {
    if (!navigator.gpu) throw new Error('当前浏览器没有启用 WebGPU，请使用新版 Chrome 或 Edge。')
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) throw new Error('无法获取 WebGPU 适配器，请检查浏览器和显卡驱动。')
    this.device = await adapter.requestDevice()
    this.device.addEventListener('uncapturederror', (event) => {
      console.error('WebGPU uncaptured error:', event.error?.message || event.error)
    })
    this.device.lost.then((info) => {
      if (info.reason !== 'destroyed') this.onDeviceLost?.(`WebGPU device lost: ${info.message}`)
    })

    this.context = this.canvas.getContext('webgpu')!
    this.format = navigator.gpu.getPreferredCanvasFormat()
    this.context.configure({ device: this.device, format: this.format, alphaMode: this.options.transparentBackground ? 'premultiplied' : 'opaque' })

    this.clampSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    })
    // 折射可能越界，背景使用单独的可配置寻址模式。
    this.createBackgroundSampler()
    await this.createPipelines()
    this.createBuffers()
    this.createDefaultTexture()
    await this.loadMicrodropStamp()
    this.device.pushErrorScope('validation')
    this.metaball = new MetaballRenderer(this.device, (await embeddedShaderCodes()).metaball, this.clampSampler)
    const metaballError = await this.device.popErrorScope()
    if (metaballError) throw new Error(metaballError.message)
    this.createSizedTargets()
    await this.reloadBackground()
  }

  async createPipelines(): Promise<void> {
    const names = [
      '2d-vert', '2d-frag', 'blur', 'compose', 'env-bake', 'water-film-surface',
      'droplet-vert', 'droplet', 'erase',
    ]
    const codes = await embeddedShaderCodes()
    const sourceEntries: Array<[string, string]> = names.map((name) => {
      const code = codes[name]
      if (code === undefined) throw new Error(`WGSL 加载失败：${name} 未包含在内嵌注册表`)
      return [name, code]
    })
    const modules: Record<string, GPUShaderModule> = Object.fromEntries(
      sourceEntries.map(([name, code]): [string, GPUShaderModule] => [
        name,
        this.device.createShaderModule({ label: `${name}.wgsl`, code }),
      ]),
    )

    this.device.pushErrorScope('validation')
    const fullVertex: GPUVertexState = { module: modules['2d-vert'], entryPoint: 'main' }
    const triangle: GPUPrimitiveState = { topology: 'triangle-list' }
    const quadVertex = (module: GPUShaderModule): GPUVertexState => ({
      module,
      entryPoint: 'main',
      buffers: [{
        arrayStride: 16,
        attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }],
      }],
    })
    const pipeline = (
      label: string,
      vertex: GPUVertexState,
      fragment: GPUShaderModule,
      format: GPUTextureFormat,
      blendState?: GPUBlendState,
      entryPoint = 'main',
    ): GPURenderPipeline => this.device.createRenderPipeline({
      label,
      layout: 'auto',
      vertex,
      fragment: {
        module: fragment,
        entryPoint,
        targets: [{ format, ...(blendState ? { blend: blendState } : {}) }],
      },
      primitive: triangle,
    })

    this.blitPipeline = pipeline('2d-frag RGBA', fullVertex, modules['2d-frag'], 'rgba8unorm')
    // R8 雾量按模拟时间逐帧累加。
    this.mistAccumulatePipeline = pipeline(
      'MistAccumulate', fullVertex, modules['2d-frag'], 'r8unorm',
      {
        color: { srcFactor: 'one', dstFactor: 'one' },
        alpha: { srcFactor: 'one', dstFactor: 'one' },
      },
    )
    this.dropletPipeline = pipeline('Microdrops', quadVertex(modules['droplet-vert']), modules.droplet, 'rgba8unorm', {
      color: { srcFactor: 'one-minus-dst', dstFactor: 'one-minus-src' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    })
    // 擦除后持久层保留原值 × (1 − 主滴覆盖率)。
    const eraseBlend: GPUBlendState = {
      color: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' },
    }
    this.erasePipeline = pipeline('RaindropErase RGBA', fullVertex, modules.erase, 'rgba8unorm', eraseBlend)
    this.eraseMistPipeline = pipeline('RaindropErase mist', fullVertex, modules.erase, 'r8unorm', eraseBlend)
    // 静态环境纹理供平坦背景的折射补偿采样。
    this.envBakePipeline = pipeline('EnvBake', fullVertex, modules['env-bake'], 'r8unorm')
    this.waterFilmPipeline = pipeline('Water film surface', fullVertex, modules['water-film-surface'], 'rgba16float')
    // 一次全屏绘制输出背景、雾和水的预乘 RGBA。
    this.mergedComposePipeline = pipeline(
      'MergedBackgroundMistDrops', fullVertex, modules.compose, this.format, undefined, 'mainMerged',
    )
    this.blurRenderer = new BlurRenderer(this, modules['2d-vert'], modules.blur)

    const pipelineError = await this.device.popErrorScope()
    if (pipelineError) throw new Error(`WebGPU 管线创建失败：${pipelineError.message}`)
  }

  createBuffers(): void {
    // 四边形的纹理 v 轴与世界 y 轴相反。
    this.quadBuffer = this.device.createBuffer({
      label: 'MeshBuilder.quad equivalent',
      size: 6 * 4 * 4,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    })
    this.device.queue.writeBuffer(this.quadBuffer, 0, new Float32Array([
      -0.5, -0.5, 0, 1,
      0.5, -0.5, 1, 1,
      -0.5, 0.5, 0, 0,
      -0.5, 0.5, 0, 0,
      0.5, -0.5, 1, 1,
      0.5, 0.5, 1, 0,
    ]))
    // 缓冲大小须匹配 WGSL uniform 的对齐布局。
    this.dropletUniformBuffer = this.uniformBuffer('Droplet uniforms', 48)
    this.eraseUniformBuffer = this.uniformBuffer('Erase uniforms', 16)
    // 微滴与雾气使用独立 uniform，防止同帧写入覆盖。
    this.mistEraseUniformBuffer = this.uniformBuffer('Erase uniforms (mist)', 16)
    this.composeUniformBuffer = this.uniformBuffer('Compose uniforms', 128)
    this.envBakeUniformBuffer = this.uniformBuffer('Env bake uniforms', 16)
  }

  uniformBuffer(label: string, size: number): GPUBuffer {
    return this.device.createBuffer({
      label,
      size,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
  }

  createDefaultTexture(): void {
    const texture = this.device.createTexture({
      label: 'Default white texture',
      size: [1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    this.device.queue.writeTexture(
      { texture }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1],
    )
    this.defaultTexture = { texture, width: 1, height: 1 }
  }

  private async loadMicrodropStamp(): Promise<void> {
    const { default: url } = await import('../assets/raindrop.png?inline')
    const response = await fetch(url)
    if (!response.ok) throw new Error(`微滴贴图加载失败：HTTP ${response.status}`)
    const bitmap = await createImageBitmap(await response.blob(), {
      colorSpaceConversion: 'none', premultiplyAlpha: 'none',
    })
    try {
      const { width, height } = bitmap
      const surface = typeof OffscreenCanvas === 'function'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height })
      const context = surface.getContext('2d', { willReadFrequently: true })!
      context.drawImage(bitmap, 0, 0)
      const { data } = context.getImageData(0, 0, width, height)
      // 上传直通 RG 和 alpha；预乘在微滴着色器中进行。
      this.microdropStamp = this.device.createTexture({
        label: 'Microdrop RG + alpha', size: [width, height], format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      })
      this.device.queue.writeTexture({ texture: this.microdropStamp },
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength), { bytesPerRow: width * 4 }, [width, height])
    } finally {
      bitmap.close()
    }
  }

  createSizedTargets(): void {
    for (const target of [
      this.background, this.raindropComposeTex, this.dropletTexture,
      this.mistTexture, this.blurryBackground, this.mistBackground, this.envTexture,
    ]) destroyTarget(target)
    this.background = createTarget(this.device, 'background', this.width, this.height)
    this.raindropComposeTex = createTarget(this.device, 'raindropComposeTex', this.width, this.height, 'rgba8unorm', GPUTextureUsage.COPY_SRC)
    this.dropletTexture = createTarget(this.device, 'dropletTexture (persistent)', this.width, this.height)
    this.mistTexture = createTarget(this.device, 'mistTexture R8 (persistent)', this.width, this.height, 'r8unorm')
    this.blurryBackground = createTarget(this.device, 'blurryBackground', this.width, this.height)
    this.mistBackground = createTarget(this.device, 'mistBackground', this.width, this.height)
    // 低频环境场只需半分辨率。
    this.envTexture = createTarget(this.device, 'virtualEnvironment (baked, half-res)', Math.ceil(this.width / 2), Math.ceil(this.height / 2), 'r8unorm')
    this.backgroundDirty = true
    this.backgroundBlurKey = ''
    this.envBakeKey = ''
  }

  async reloadBackground(): Promise<void> {
    const source = this.options.background
    if (!source) {
      this.originalBackground = this.defaultTexture
      this.backgroundDirty = true
      return
    }
    await this.setBackground(source)
  }

  /** 首次使用动态合成时再分配 GPU 资源。 */
  async initializeBackgroundComposition(): Promise<void> {
    if (this.backgroundCompositor) return
    if (this.backgroundCompositorLoading) return this.backgroundCompositorLoading
    const generation = this.compositionGeneration
    this.backgroundCompositorLoading = (async () => {
      const compositor = await BackgroundCompositor.create(this.device, (await embeddedShaderCodes())['background-compose'])
      if (generation !== this.compositionGeneration) {
        compositor.destroy()
        throw new Error('背景合成初始化已取消')
      }
      this.backgroundCompositor = compositor
    })()
    try { await this.backgroundCompositorLoading }
    finally { this.backgroundCompositorLoading = null }
  }

  setBackgroundComposition(frame: BackgroundCompositionFrame): void {
    if (!this.backgroundCompositor) throw new Error('需先初始化 GPU 背景合成器')
    this.backgroundCompositor.update(frame)
    this.compositionActive = true
    this.backgroundDirty = true
  }
  /** 动态背景入口：同尺寸复用纹理，仅新背景帧触发裁切/模糊。 */
  setBackgroundFrame(source: HTMLCanvasElement | HTMLVideoElement): void {
    this.compositionActive = false
    const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width
    const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height
    if (!width || !height) return
    if (!this.originalBackground || this.originalBackground === this.defaultTexture ||
        this.originalBackground.width !== width || this.originalBackground.height !== height) {
      if (this.originalBackground && this.originalBackground !== this.defaultTexture) {
        this.originalBackground.texture.destroy()
      }
      this.originalBackground = {
        width, height,
        texture: this.device.createTexture({
          label: 'Dynamic background frame', size: [width, height], format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        }),
      }
    }
    this.device.queue.copyExternalImageToTexture(
      { source }, { texture: this.originalBackground.texture }, [width, height],
    )
    this.backgroundDirty = true
  }
  /** 解码后仅允许当前换源事务提交纹理。 */
  async setBackground(source: string | Blob, isCurrent?: () => boolean, signal?: AbortSignal): Promise<void> {
    const bitmap = await loadBackgroundBitmap(source, signal)
    if (isCurrent && !isCurrent()) {
      bitmap.close()
      throw new Error('背景加载已取消')
    }
    const texture = this.device.createTexture({
      label: 'Original background',
      size: [bitmap.width, bitmap.height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    this.device.queue.copyExternalImageToTexture(
      { source: bitmap }, { texture }, [bitmap.width, bitmap.height],
    )
    if (isCurrent && !isCurrent()) {
      // 提交前再次验证换源代次，释放已过期纹理。
      texture.destroy()
      bitmap.close()
      throw new Error('背景加载已取消')
    }
    if (this.originalBackground && this.originalBackground !== this.defaultTexture) {
      this.originalBackground.texture.destroy()
    }
    this.originalBackground = { texture, width: bitmap.width, height: bitmap.height }
    bitmap.close()
    this.compositionActive = false
    this.options.background = source
    this.backgroundDirty = true
  }

  resize(width: number = this.options.width, height: number = this.options.height): void {
    this.width = Math.max(1, Math.floor(width))
    this.height = Math.max(1, Math.floor(height))
    this.options.width = this.width
    this.options.height = this.height
    this.canvas.width = this.width
    this.canvas.height = this.height
    this.context.configure({ device: this.device, format: this.format, alphaMode: this.options.transparentBackground ? 'premultiplied' : 'opaque' })
    this.createSizedTargets()
  }

  // 画布物理尺寸使用 CSS 尺寸乘以受限的设备像素比。
  resizeToDisplaySize(): boolean {
    const bounds = this.canvas.getBoundingClientRect()
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
    const width = Math.max(1, Math.round(bounds.width * ratio))
    const height = Math.max(1, Math.round(bounds.height * ratio))
    if (width === this.width && height === this.height) return false
    this.resize(width, height)
    return true
  }

  createBackgroundSampler(): void {
    const addressModes: Record<string, GPUAddressMode> = {
      clamp: 'clamp-to-edge',
      repeat: 'repeat',
      mirror: 'mirror-repeat',
    }
    const addressMode = addressModes[this.options.backgroundWrapMode] || 'clamp-to-edge'
    this.backgroundSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: addressMode,
      addressModeV: addressMode,
    })
    this.wrapModeKey = this.options.backgroundWrapMode
  }

  // 同帧多个 blit 分别占用 uniform 槽，以免覆盖。
  blitUniform(color: number[] = [1, 1, 1, 1], uvRect: number[] = [0, 0, 1, 1]): GPUBuffer {
    const index = this.blitCursor++
    const buffer = this.blitBuffers[index] ?? (this.blitBuffers[index] = this.uniformBuffer('Blit uniforms', 32))
    this.device.queue.writeBuffer(buffer, 0, new Float32Array([...color, ...uvRect]))
    return buffer
  }

  encodeBlit(
    encoder: GPUCommandEncoder,
    input: TextureTarget,
    output: TextureTarget,
    color: number[] = [1, 1, 1, 1],
    uvRect: number[] = [0, 0, 1, 1],
  ): void {
    const uniforms = this.blitUniform(color, uvRect)
    const bindGroup = this.device.createBindGroup({
      layout: this.blitPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.clampSampler },
        { binding: 1, resource: input.texture.createView() },
        { binding: 2, resource: { buffer: uniforms } },
      ],
    })
    const pass = encoder.beginRenderPass({
      label: '2D blit',
      colorAttachments: [{
        view: output.texture.createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    })
    pass.setPipeline(this.blitPipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
  }

  coverUVRect(): number[] {
    const sourceAspect = this.originalBackground.width / this.originalBackground.height
    const targetAspect = this.width / this.height
    if (sourceAspect > targetAspect) {
      const width = targetAspect / sourceAspect
      return [(1 - width) / 2, 0, width, 1]
    }
    const height = sourceAspect / targetAspect
    return [0, (1 - height) / 2, 1, height]
  }

  blurBackground(encoder: GPUCommandEncoder): void {
    const source = this.compositionActive ? this.backgroundCompositor!.output! : this.originalBackground
    // 合成背景已按视口裁切。
    this.encodeBlit(encoder, source, this.background, [1, 1, 1, 1], this.compositionActive ? [0, 0, 1, 1] : this.coverUVRect())
    this.blurRenderer.blur(
      this.background,
      this.options.backgroundBlurSteps,
      this.blurryBackground,
      encoder,
    )
    if (this.options.mist) {
      if (this.options.mistBlurStep === this.options.backgroundBlurSteps) {
        this.encodeBlit(encoder, this.blurryBackground, this.mistBackground)
      } else {
        this.blurRenderer.blur(
          this.background,
          this.options.mistBlurStep,
          this.mistBackground,
          encoder,
        )
      }
    }
    this.backgroundDirty = false
    this.backgroundBlurKey = [
      this.width, this.height, this.options.backgroundBlurSteps,
      this.options.mistBlurStep, Number(this.options.mist),
    ].join(':')
  }

  bakeEnvironment(encoder: GPUCommandEncoder): void {
    this.device.queue.writeBuffer(
      this.envBakeUniformBuffer, 0,
      new Float32Array([this.options.virtualEnvironmentScale, 0, 0, 0]),
    )
    const bindGroup = this.device.createBindGroup({
      layout: this.envBakePipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.envBakeUniformBuffer } }],
    })
    const pass = encoder.beginRenderPass({
      label: 'EnvBake',
      colorAttachments: [{
        view: this.envTexture.texture.createView(),
        clearValue: { r: 0.5, g: 0, b: 0, a: 0 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    })
    pass.setPipeline(this.envBakePipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
    this.envBakeKey = [this.width, this.height, this.options.virtualEnvironmentScale].join(':')
  }

  drawDroplet(encoder: GPUCommandEncoder, time: FrameTime): void {
    const count = Math.floor(this.options.dropletsPerSeconds * time.dt)
    if (count <= 0) return
    this.device.queue.writeBuffer(this.dropletUniformBuffer, 0, new Float32Array([
      this.width, this.height, randomRange(0, 133), 0,
      0, 0, this.width, this.height,
      ...this.options.dropletSize, 0, 0,
    ]))
    const pipeline = this.dropletPipeline
    const bindGroup = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.dropletUniformBuffer } },
        { binding: 1, resource: this.clampSampler },
        { binding: 2, resource: this.microdropStamp.createView() },
      ],
    })
    const pass = encoder.beginRenderPass({
      label: 'drawDroplet(time)',
      colorAttachments: [{
        view: this.dropletTexture.texture.createView(),
        loadOp: 'load',
        storeOp: 'store',
      }],
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.setVertexBuffer(0, this.quadBuffer)
    pass.draw(6, count)
    pass.end()
  }

  drawMist(encoder: GPUCommandEncoder, dt: number): void {
    if (!this.options.mist || dt <= 0) return
    const color = dt / this.options.mistTime
    const uniforms = this.blitUniform([color, 0, 0, 1])
    const bindGroup = this.device.createBindGroup({
      layout: this.mistAccumulatePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.clampSampler },
        { binding: 1, resource: this.defaultTexture.texture.createView() },
        { binding: 2, resource: { buffer: uniforms } },
      ],
    })
    const pass = encoder.beginRenderPass({
      label: 'drawMist(dt)',
      colorAttachments: [{
        view: this.mistTexture.texture.createView(),
        loadOp: 'load',
        storeOp: 'store',
      }],
    })
    pass.setPipeline(this.mistAccumulatePipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
  }

  drawRaindrops(encoder: GPUCommandEncoder, raindrops: RainDrop[], dt: number): void {
    this.metaball.draw(encoder, this.raindropComposeTex.texture, raindrops, this.width, this.height, this.options)
    if (dt <= 0) return
    // 微滴以随机衰减跨过 R8 量化台阶，保留连续蒸发的期望速率。
    const eraserSize = this.options.metaballEraserSize
    const retention = dropletRetention(this.options.dropletEvaporateTime, this.options.smoothRaindrop[0], dt)
    const drawSeed = randomRange(0, 133)
    this.device.queue.writeBuffer(
      this.eraseUniformBuffer,
      0,
      new Float32Array([...eraserSize, retention, drawSeed]),
    )
    // 雾只擦除，保留系数固定为 1。
    this.device.queue.writeBuffer(
      this.mistEraseUniformBuffer,
      0,
      new Float32Array([...eraserSize, 1, drawSeed]),
    )
    this.erase(encoder, this.dropletTexture, this.erasePipeline, this.eraseUniformBuffer)
    if (this.options.mist) this.erase(encoder, this.mistTexture, this.eraseMistPipeline, this.mistEraseUniformBuffer)
  }

  erase(encoder: GPUCommandEncoder, output: RenderTarget, pipeline: GPURenderPipeline, uniforms: GPUBuffer): void {
    const bindGroup = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.clampSampler },
        { binding: 1, resource: this.raindropComposeTex.texture.createView() },
        { binding: 2, resource: { buffer: uniforms } },
      ],
    })
    const pass = encoder.beginRenderPass({
      label: `erase -> ${output.texture.label || output.format}`,
      colorAttachments: [{
        view: output.texture.createView(),
        loadOp: 'load',
        storeOp: 'store',
      }],
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
  }

  drawBackgroundAndCompose(encoder: GPUCommandEncoder): void {
    if (this.wrapModeKey !== this.options.backgroundWrapMode) this.createBackgroundSampler()
    const canvasView = this.context.getCurrentTexture().createView()
    this.device.queue.writeBuffer(this.composeUniformBuffer, 0, new Float32Array([
      this.width, this.height, 1 / this.width, 1 / this.height,   // backgroundSize（占位）
      ...this.options.smoothRaindrop,                             // smoothRaindrop
      this.options.refractBase, this.options.refractScale,        // refractParams
      ...this.options.raindropLightPos,                           // lightPos
      ...this.options.raindropDiffuseLight, 0,
      this.options.localRefraction, this.options.chromaticAberration, this.options.flatBackgroundStrength,
      this.waterFilmRevision >= 0 ? this.options.waterFilmOpacity : 0,
      this.waterFilmThickness ? this.width / (this.waterFilmThickness.width * FILM_CELL_SIZE) : 1,
      this.waterFilmThickness ? this.height / (this.waterFilmThickness.height * FILM_CELL_SIZE) : 1,
      this.options.waterFilmFadeThreshold, 1 / FILM_CELL_SIZE,
      ...this.options.mistColor,
      Number(this.options.mist), Number(this.options.transparentBackground), 0, 0,
    ]))
    const composeBindGroup = this.device.createBindGroup({
      layout: this.mergedComposePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.backgroundSampler },
        { binding: 1, resource: this.clampSampler },
        { binding: 2, resource: this.blurryBackground.texture.createView() },
        { binding: 3, resource: this.raindropComposeTex.texture.createView() },
        { binding: 4, resource: this.dropletTexture.texture.createView() },
        { binding: 5, resource: this.envTexture.texture.createView() },
        { binding: 6, resource: { buffer: this.composeUniformBuffer } },
        { binding: 9, resource: this.waterFilmSurface ?? this.defaultTexture.texture.createView() },
        { binding: 10, resource: this.mistBackground.texture.createView() },
        { binding: 11, resource: this.mistTexture.texture.createView() },
      ],
    })

    const pass = encoder.beginRenderPass({
      label: 'Background + mist + drops',
      colorAttachments: [{
        view: canvasView,
        clearValue: { r: 0, g: 0, b: 0, a: this.options.transparentBackground ? 0 : 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    })
    pass.setPipeline(this.mergedComposePipeline)
    pass.setBindGroup(0, composeBindGroup)
    pass.draw(3)
    pass.end()
  }

  private bakeWaterFilm(encoder: GPUCommandEncoder, film: WaterFilm | undefined, force: boolean): void {
    if (film !== this.waterFilmSource) {
      this.waterFilmSource = film
      this.waterFilmRevision = -1
    }
    if (!film?.wet) {
      this.waterFilmRevision = -1
      return
    }
    if (this.options.waterFilmOpacity <= 0 || this.waterFilmRevision === film.revision) return
    if (!force && this.waterFilmRevision >= 0 && this.waterFilmSurfaceRevision === film.surfaceRevision) return
    if (this.waterFilmThickness?.width !== film.columns || this.waterFilmThickness.height !== film.rows) {
      this.waterFilmThickness?.destroy()
      this.waterFilmSurfaceTexture?.destroy()
      this.waterFilmThickness = this.device.createTexture({
        label: 'Water film thickness', size: [film.columns, film.rows], format: 'r8unorm',
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
      })
      this.waterFilmSurfaceTexture = this.device.createTexture({
        label: 'Water film slope and height', size: [film.columns, film.rows], format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      })
      this.waterFilmSurface = this.waterFilmSurfaceTexture.createView()
      this.waterFilmBakeGroup = this.device.createBindGroup({
        layout: this.waterFilmPipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: this.waterFilmThickness.createView() }],
      })
    }
    this.device.queue.writeTexture({ texture: this.waterFilmThickness }, film.encodedThickness(),
      { bytesPerRow: film.columns }, [film.columns, film.rows])
    const pass = encoder.beginRenderPass({
      label: 'Rebuild water film at grid resolution',
      colorAttachments: [{ view: this.waterFilmSurface!, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
    })
    pass.setPipeline(this.waterFilmPipeline)
    pass.setBindGroup(0, this.waterFilmBakeGroup!)
    pass.draw(3)
    pass.end()
    this.waterFilmRevision = film.revision
    this.waterFilmSurfaceRevision = film.surfaceRevision
  }

  render(raindrops: RainDrop[], time: FrameTime, film?: WaterFilm, refreshFilm = true): void {
    this.blitCursor = 0
    const encoder = this.device.createCommandEncoder({ label: 'RaindropFX frame' })
    this.bakeWaterFilm(encoder, film, refreshFilm)
    if (this.compositionActive) this.backgroundCompositor!.encode(encoder)
    const blurKey = [
      this.width, this.height, this.options.backgroundBlurSteps,
      this.options.mistBlurStep, Number(this.options.mist),
    ].join(':')
    if (this.backgroundDirty || blurKey !== this.backgroundBlurKey) this.blurBackground(encoder)
    // 尺寸或环境尺度变化时重新烘焙。
    const envKey = [this.width, this.height, this.options.virtualEnvironmentScale].join(':')
    if (envKey !== this.envBakeKey) this.bakeEnvironment(encoder)

    this.drawDroplet(encoder, time)
    this.drawMist(encoder, time.dt)
    this.drawRaindrops(encoder, raindrops, time.dt)
    this.drawBackgroundAndCompose(encoder)
    this.device.queue.submit([encoder.finish()])
  }

  clearPersistent(): void {
    const encoder = this.device.createCommandEncoder({ label: 'Clear persistent rain layers' })
    for (const target of [this.dropletTexture, this.mistTexture]) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: target.texture.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store',
        }],
      })
      pass.end()
    }
    this.device.queue.submit([encoder.finish()])
  }

  destroy(): void {
    this.compositionGeneration += 1
    this.backgroundCompositor?.destroy()
    this.backgroundCompositor = null
    this.compositionActive = false
    for (const b of this.blitBuffers) b.destroy()
    this.blitBuffers.length = 0
    this.metaball?.destroy()
    this.waterFilmThickness?.destroy()
    this.waterFilmSurfaceTexture?.destroy()
    this.waterFilmSource = undefined
    this.blurRenderer?.destroy()
    for (const b of [this.dropletUniformBuffer,this.eraseUniformBuffer,this.mistEraseUniformBuffer,this.composeUniformBuffer,this.envBakeUniformBuffer]) b?.destroy()
    for (const target of [
      this.background, this.raindropComposeTex, this.dropletTexture,
      this.mistTexture, this.blurryBackground, this.mistBackground, this.envTexture,
    ]) destroyTarget(target)
    if (this.originalBackground && this.originalBackground !== this.defaultTexture) {
      this.originalBackground.texture.destroy()
    }
    this.defaultTexture?.texture.destroy()
    this.microdropStamp?.destroy()
    this.quadBuffer?.destroy()
    this.device?.destroy()
  }
}
