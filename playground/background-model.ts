import { srgbToOklab, type BackgroundParameters } from '../src/background/background-parameters.ts'
/** CSS 与折射纹理共用的背景模型。 */
export type Lab = [number, number, number]
export interface BackgroundState {
  base: string
  warm: string
  sand: string
  twilight: string
  angle: number
  opacity: number
}
export const initialBackground: BackgroundState = {
  base: '#bfc5ce', warm: '#ffab79', sand: '#ead7b0', twilight: '#575377',
  angle: 120, opacity: 0.85,
}
const clamp = (v: number) => Math.max(0, Math.min(1, v))
const encoded = (v: number) => clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
export function hexToLab(hex: string): Lab {
  return srgbToOklab([1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255) as Lab)
}
export function labToRgb([L, a, b]: Lab): number[] {
  const l = (L + 0.3963377774*a + 0.2158037573*b) ** 3
  const m = (L - 0.1055613458*a - 0.0638541728*b) ** 3
  const s = (L - 0.0894841775*a - 1.291485548*b) ** 3
  return [encoded(4.0767416621*l - 3.3077115913*m + 0.2309699292*s),
    encoded(-1.2684380046*l + 2.6097574011*m - 0.3413193965*s),
    encoded(-0.0041960863*l - 0.7034186147*m + 1.707614701*s)]
}
export function labCss(lab: Lab, alpha = 1): string {
  return `oklab(${lab[0]} ${lab[1]} ${lab[2]} / ${alpha})`
}
/** CSS 角度：0°向上，90°向右；端点遵循 linear-gradient 的矩形投影长度。 */
export function gradientPosition(x: number, y: number, width: number, height: number, angle: number): number {
  const rad = angle * Math.PI / 180
  const dx = Math.sin(rad), dy = -Math.cos(rad)
  const length = Math.abs(width * dx) + Math.abs(height * dy)
  return clamp(0.5 + ((x - width/2)*dx + (y - height/2)*dy) / Math.max(length, 1e-9))
}
/** 与主项目的 0/60/100% 色标、65/100/25% alpha 相同，Oklab 按预乘 alpha 插值。 */
export function sampleAmbience(state: BackgroundState, t: number): [number, number, number, number] {
  return sampleStops([hexToLab(state.warm), hexToLab(state.sand), hexToLab(state.twilight)], state.opacity, t)
}
function sampleStops(labs: Lab[], opacity: number, t: number): [number, number, number, number] {
  const i = t <= 0.6 ? 0 : 1
  const u = clamp(i === 0 ? t / 0.6 : (t - 0.6) / 0.4)
  const alphas = [0.65, 1, 0.25]
  const alpha = alphas[i]*(1-u) + alphas[i+1]*u
  const lab = labs[i].map((v,j) => (v*alphas[i]*(1-u) + labs[i+1][j]*alphas[i+1]*u) / alpha) as Lab
  const rgb = labToRgb(lab)
  return [rgb[0], rgb[1], rgb[2], alpha * opacity]
}
export function parametersForState(state: BackgroundState, width: number, height: number): BackgroundParameters {
  return {
    viewport: [width,height],
    base: [1,3,5].map(i=>parseInt(state.base.slice(i,i+2),16)/255) as Lab,
    warm: hexToLab(state.warm), sand: hexToLab(state.sand), twilight: hexToLab(state.twilight),
    angle: state.angle, opacity: state.opacity,
  }
}
/** 供 GPU 对照验证的 CPU 实现。 */
export class BackgroundTexture {
  readonly canvas = document.createElement('canvas')
  private readonly context = this.canvas.getContext('2d')!
  private readonly overlay = document.createElement('canvas')
  private readonly overlayContext = this.overlay.getContext('2d')!
  private overlayKey = ''
  /** 纹理按视口比例，长边封顶 960；视频与 CSS 层均在同一个坐标系合成。 */
  draw(state: BackgroundState, width: number, height: number, video: HTMLVideoElement | null): HTMLCanvasElement {
    const scale = Math.min(1, 960 / Math.max(width, height))
    const w = Math.max(1, Math.round(width*scale)), h = Math.max(1, Math.round(height*scale))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h
      this.overlay.width = w; this.overlay.height = h
      this.overlayKey = ''
    }
    this.context.fillStyle = state.base
    this.context.fillRect(0, 0, w, h)
    if (video && video.readyState >= 2) {
      const factor = Math.max(w/video.videoWidth, h/video.videoHeight)
      const vw = video.videoWidth*factor, vh = video.videoHeight*factor
      this.context.drawImage(video, (w-vw)/2, (h-vh)/2, vw, vh)
    }
    const key = JSON.stringify(state)
    if (key !== this.overlayKey) {
      const labs = [hexToLab(state.warm), hexToLab(state.sand), hexToLab(state.twilight)]
      // 颜色转换只在 2048 项查找表执行，避免为每个像素做立方/幂运算。
      const lut = Array.from({length: 2048}, (_, i) => sampleStops(labs, state.opacity, i/2047))
      const pixels = this.overlayContext.createImageData(w, h)
      const rad=state.angle*Math.PI/180, dx=Math.sin(rad), dy=-Math.cos(rad)
      const length=Math.max(Math.abs(w*dx)+Math.abs(h*dy),1e-9)
      const step=dx/length, data=pixels.data
      for (let y=0; y<h; y++) {
        let t=0.5+((0.5-w/2)*dx+(y+0.5-h/2)*dy)/length
        for (let x=0; x<w; x++, t+=step) {
          const color=lut[Math.round(clamp(t)*2047)], p=(y*w+x)*4
          data[p]=Math.round(color[0]*255); data[p+1]=Math.round(color[1]*255)
          data[p+2]=Math.round(color[2]*255); data[p+3]=Math.round(color[3]*255)
        }
      }
      this.overlayContext.putImageData(pixels,0,0)
      this.overlayKey = key
    }
    this.context.drawImage(this.overlay,0,0)
    return this.canvas
  }
}



