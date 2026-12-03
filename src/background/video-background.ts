import type { BackgroundParameters } from './background-parameters.ts'
import type { RaindropRenderer } from '../core/renderer.ts'

export interface VideoBackgroundOptions {
  onStatus?: (message: string) => void
  /** 运行期背景合成失败（例如 GPU validation）时上报；加载失败由 loadSource() 抛出。 */
  onError?: (message: string) => void
}

interface ActiveVideo {
  element: HTMLVideoElement
  /** 组件自建的 Blob URL；宿主元素或直接 src 的 URL 源为空字符串。 */
  url: string
  /** false = 宿主传入的元素：组件不暂停、不改 src、不移除节点。 */
  owned: boolean
}

const VIDEO_EXTENSIONS = /\.(mp4|webm|mov|m4v|ogv|ogg)$/i

/** 文件选择框的 accept 之外再兜一层：有些系统对本地视频给不出 MIME。 */
export function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXTENSIONS.test(file.name)
}

export class VideoBackground {
  private readonly renderer: RaindropRenderer
  private readonly onStatus?: (message: string) => void
  private readonly onError?: (message: string) => void
  private readonly supportsFrameCallback: boolean
  private active: ActiveVideo | null = null
  private frameHandle = 0
  private frameElement: HTMLVideoElement | null = null
  private revision = 0
  private pending = false
  private acceptFrames = false
  private generation = 0
  private loading = false
  private suspended = false
  private suspendedWasPlaying = false
  private lastSubmittedKey = ''
  private lastFallbackTime = -1
  private destroyed = false
  /** 主动结束过期事务的加载等待，确保临时资源得到释放。 */
  private readonly loadCancels = new Map<number, () => void>()

  constructor(renderer: RaindropRenderer, options: VideoBackgroundOptions = {}) {
    this.renderer = renderer
    this.onStatus = options.onStatus
    this.onError = options.onError
    this.supportsFrameCallback =
      typeof HTMLVideoElement !== 'undefined'
      && typeof HTMLVideoElement.prototype.requestVideoFrameCallback === 'function'
  }

  get activeVideo(): HTMLVideoElement | null {
    return this.active?.element ?? null
  }

  /** 有活跃视频或正在加载：切图片时需要先暂停/取消。 */
  get busy(): boolean {
    return this.active !== null || this.loading
  }

  /** 递增事务编号，并主动取消所有旧事务仍在等待的加载。 */
  private bumpGeneration(): number {
    const next = ++this.generation
    for (const [registered, cancel] of this.loadCancels) {
      if (registered !== next) {
        this.loadCancels.delete(registered)
        cancel()
      }
    }
    return next
  }

  async loadSource(source: string | Blob): Promise<void> {
    if (this.destroyed) throw new Error('视频背景已销毁')
    const generation = this.bumpGeneration()
    const previous = this.active
    // 保存挂起前的播放状态，用于失败回滚。
    const previousWasPlaying = previous
      ? (this.suspended ? this.suspendedWasPlaying : !previous.element.paused) : false
    this.suspended = false
    this.suspendedWasPlaying = false
    if (previous) this.pauseElement(previous)
    this.stopFrameCallback()
    this.acceptFrames = false
    this.loading = true
    this.onStatus?.('正在加载视频背景…')

    let nextVideo: HTMLVideoElement | null = null
    let nextUrl = ''
    try {
      await this.renderer.initializeBackgroundComposition()
      if (generation !== this.generation) throw new Error('视频加载已取消')

      nextVideo = this.createVideoElement()
      if (typeof source === 'string') {
        nextUrl = ''
        nextVideo.src = source
      } else {
        nextUrl = URL.createObjectURL(source)
        nextVideo.src = nextUrl
      }
      nextVideo.load()
      await this.waitForLoaded(nextVideo, generation)
      await nextVideo.play()
      if (generation !== this.generation) throw new Error('视频加载已取消')

      this.installActive(nextVideo, nextUrl, true)
      nextVideo = null
      nextUrl = ''
      this.acceptFrames = !this.suspended
      const label = typeof source === 'string' ? '视频背景' : '本地视频'
      this.onStatus?.(`${label}（静音循环）`)
    } catch (error) {
      if (nextVideo) this.disposeElement(nextVideo, nextUrl, true)
      if (previous && this.active === previous && !this.suspended && generation === this.generation) {
        this.acceptFrames = true
        if (previous.owned && previousWasPlaying) void previous.element.play().catch(() => {})
        this.startFrameCallback(previous.element, this.generation)
        this.onStatus?.('已保留原视频背景')
      } else if (!this.active) {
        this.onStatus?.('')
      }
      throw error
    } finally {
      if (generation === this.generation) this.loading = false
    }
  }

  async attach(element: HTMLVideoElement): Promise<void> {
    if (this.destroyed) throw new Error('视频背景已销毁')
    const generation = this.bumpGeneration()
    const previous = this.active
    const previousWasPlaying = previous
      ? (this.suspended ? this.suspendedWasPlaying : !previous.element.paused) : false
    this.suspended = false
    this.suspendedWasPlaying = false
    if (previous) this.pauseElement(previous)
    this.stopFrameCallback()
    this.acceptFrames = false
    this.loading = true
    this.onStatus?.('正在接入外部视频…')
    try {
      await this.renderer.initializeBackgroundComposition()
      if (generation !== this.generation) throw new Error('视频接入已取消')
      if (element.readyState < 2) await this.waitForLoaded(element, generation)
      if (generation !== this.generation) throw new Error('视频接入已取消')
      this.installActive(element, '', false)
      this.acceptFrames = !this.suspended
      this.onStatus?.('外部视频（由宿主控制播放）')
    } catch (error) {
      if (previous && this.active === previous && !this.suspended && generation === this.generation) {
        this.acceptFrames = true
        // 切换失败时恢复旧视频原有的播放状态。
        if (previous.owned && previousWasPlaying) void previous.element.play().catch(() => {})
        this.startFrameCallback(previous.element, this.generation)
        this.onStatus?.('已保留原视频背景')
      } else if (!this.active) {
        this.onStatus?.('')
      }
      throw error
    } finally {
      if (generation === this.generation) this.loading = false
    }
  }

  /** 主循环在 render 之前调用；只提交最新帧，不自己推进模拟。 */
  beforeRender(): void {
    if (this.destroyed || !this.acceptFrames || !this.active) return
    const video = this.active.element
    if (video.readyState < 2 || video.videoWidth < 1 || video.videoHeight < 1) return

    // 缺少视频帧回调时用已呈现帧数或播放时间判重。
    if (!this.supportsFrameCallback && !video.paused) {
      const quality = video.getVideoPlaybackQuality?.()
      const progress = quality ? quality.totalVideoFrames : video.currentTime
      if (progress !== this.lastFallbackTime) {
        this.lastFallbackTime = progress
        this.revision += 1
        this.pending = true
      }
    }

    const viewport = this.cssViewport()
    if (!viewport) return
    const key = `${this.revision}|${viewport[0]}x${viewport[1]}|${video.videoWidth}x${video.videoHeight}`
    if (!this.pending && key === this.lastSubmittedKey) return

    try {
      this.renderer.setBackgroundComposition({
        parameters: this.videoParameters(viewport),
        video: {
          source: video,
          width: video.videoWidth,
          height: video.videoHeight,
          revision: this.revision,
        },
      })
      this.pending = false
      this.lastSubmittedKey = key
    } catch (error) {
      this.acceptFrames = false
      this.stopFrameCallback()
      this.onError?.(error instanceof Error ? error.message : String(error))
    }
  }

  /** 用户暂停 / 页面隐藏：停帧接收；组件自建的视频同时暂停，宿主视频不动。 */
  pause(): void {
    this.acceptFrames = false
    this.stopFrameCallback()
    if (this.active?.owned) this.active.element.pause()
  }

  /** 用户继续 / 页面恢复：组件自建视频继续播放；宿主视频只恢复帧接收。 */
  resume(): void {
    if (!this.active || this.destroyed) return
    this.acceptFrames = true
    if (this.active.owned) void this.active.element.play().catch(() => {})
    this.startFrameCallback(this.active.element, this.generation)
  }

  /** 切回图片前暂时停住视频；图片加载失败时用 resumeAfterImageSwitch() 恢复。 */
  suspendForImageSwitch(): void {
    // 连续换图只记录第一次挂起前的状态。
    if (!this.suspended) this.suspendedWasPlaying = this.active ? !this.active.element.paused : false
    this.suspended = true
    this.acceptFrames = false
    this.stopFrameCallback()
    if (this.active?.owned) this.active.element.pause()
    if (this.loading) {
      this.bumpGeneration() // 取消进行中的加载等待
      this.loading = false
    }
  }

  /** 图片加载失败：恢复旧视频（如果它之前在播）。 */
  resumeAfterImageSwitch(): void {
    this.suspended = false
    if (!this.active || this.destroyed) return
    this.acceptFrames = true
    if (this.active.owned && this.suspendedWasPlaying) void this.active.element.play().catch(() => {})
    this.startFrameCallback(this.active.element, this.generation)
  }

  /** 放弃视频素材（切回图片成功或页面销毁）；不销毁共享的 renderer/compositor。 */
  clear(): void {
    this.bumpGeneration() // 取消进行中的加载等待
    this.suspended = false
    this.loading = false
    this.acceptFrames = false
    this.pending = false
    this.lastSubmittedKey = ''
    this.lastFallbackTime = -1
    this.stopFrameCallback()
    const active = this.active
    this.active = null
    if (active) this.disposeElement(active.element, active.url, active.owned)
    this.onStatus?.('')
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.clear()
  }

  private pauseElement(active: ActiveVideo): void {
    if (active.owned) active.element.pause()
  }

  private createVideoElement(): HTMLVideoElement {
    const video = document.createElement('video')
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'
    video.setAttribute('aria-hidden', 'true')
    video.tabIndex = -1
    // 用 1×1 隐藏播放器维持解码，部分浏览器会暂停 display:none 的视频。
    Object.assign(video.style, {
      position: 'fixed',
      left: '-2px',
      top: '-2px',
      width: '1px',
      height: '1px',
      opacity: '0',
      pointerEvents: 'none',
      zIndex: '-1',
    })
    document.body.appendChild(video)
    return video
  }

  private waitForLoaded(video: HTMLVideoElement, generation: number): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false
      const cleanup = (): void => {
        video.removeEventListener('loadeddata', onLoaded)
        video.removeEventListener('error', onError)
        const registered = this.loadCancels.get(generation)
        if (registered === cancel) this.loadCancels.delete(generation)
      }
      const onLoaded = (): void => {
        if (settled) return
        settled = true
        cleanup()
        if (generation !== this.generation) reject(new Error('视频加载已取消'))
        else resolve()
      }
      const onError = (): void => {
        if (settled) return
        settled = true
        cleanup()
        const detail = video.error?.message
        if (detail) console.error('[video-background] 视频解码失败：', detail)
        reject(new Error('视频无法解码或格式不受支持'))
      }
      // 中止等待，确保换源时释放临时视频资源。
      const cancel = (): void => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('视频加载已取消'))
      }
      this.loadCancels.set(generation, cancel)
      video.addEventListener('loadeddata', onLoaded)
      video.addEventListener('error', onError)
      if (video.readyState >= 2) onLoaded()
    })
  }

  private installActive(video: HTMLVideoElement, url: string, owned: boolean): void {
    const previous = this.active
    this.stopFrameCallback()
    this.active = { element: video, url, owned }
    this.revision += 1
    this.pending = true
    this.lastSubmittedKey = ''
    this.lastFallbackTime = -1
    this.startFrameCallback(video, this.generation)
    if (previous) this.disposeElement(previous.element, previous.url, previous.owned)
  }

  private disposeElement(video: HTMLVideoElement, url: string, owned: boolean): void {
    if (!owned) return  // 宿主元素：不暂停、不重置 src、不移除节点、不撤销 URL。
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
    if (url) URL.revokeObjectURL(url)
  }

  private startFrameCallback(video: HTMLVideoElement, generation: number): void {
    if (!this.supportsFrameCallback) return
    this.stopFrameCallback()
    this.frameElement = video
    const onFrame = (): void => {
      if (this.destroyed || this.generation !== generation || this.active?.element !== video) return
      this.revision += 1
      this.pending = true
      this.frameHandle = video.requestVideoFrameCallback(onFrame)
    }
    this.frameHandle = video.requestVideoFrameCallback(onFrame)
  }

  private stopFrameCallback(): void {
    if (this.frameHandle && this.frameElement) {
      this.frameElement.cancelVideoFrameCallback(this.frameHandle)
    }
    this.frameHandle = 0
    this.frameElement = null
  }

  private cssViewport(): [number, number] | null {
    const width = this.renderer.canvas.clientWidth
    const height = this.renderer.canvas.clientHeight
    if (!(width >= 1) || !(height >= 1)) return null
    return [Math.round(width), Math.round(height)]
  }

  /** 只让视频做底图：不叠加验证页的暮色，氛围 opacity=0。 */
  private videoParameters(viewport: [number, number]): BackgroundParameters {
    return {
      viewport,
      base: [0, 0, 0],
      warm: [0, 0, 0],
      sand: [0, 0, 0],
      twilight: [0, 0, 0],
      angle: 0,
      opacity: 0,
    }
  }
}
