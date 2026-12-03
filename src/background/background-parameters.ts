/** 纯数值契约：由外壳解析主题/CSS，GPU 层不读取 DOM 或主题 store。 */
export type Triple = [number, number, number]
export interface BackgroundParameters {
  viewport: [number, number]
  base: Triple // encoded sRGB，0..1
  warm: Triple // Oklab
  sand: Triple
  twilight: Triple
  angle: number // CSS degrees
  opacity: number
}
/** 供主项目已有 CSS 颜色解析器复用：输入 encoded sRGB，而非线性 RGB。 */
export function srgbToOklab(rgb: Triple): Triple {
  const [r,g,b]=rgb.map(v=>v<=0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4)
  const l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b)
  const m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b)
  const s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b)
  return [0.2104542553*l+0.793617785*m-0.0040720468*s,
    1.9779984951*l-2.428592205*m+0.4505937099*s,
    0.0259040371*l+0.7827717662*m-0.808675766*s]
}
export const BACKGROUND_UNIFORM_BYTES = 112 // 7 * vec4<f32>，与 background-compose.wgsl 一致
export function coverRect(viewWidth: number, viewHeight: number, sourceWidth: number, sourceHeight: number): [number,number,number,number] {
  const viewAspect=viewWidth/viewHeight, sourceAspect=sourceWidth/sourceHeight
  if (sourceAspect>viewAspect) {
    const width=viewAspect/sourceAspect
    return [(1-width)/2,0,width,1]
  }
  const height=sourceAspect/viewAspect
  return [0,(1-height)/2,1,height]
}
export function backgroundSize(width: number, height: number, cap=960): [number,number] {
  const scale=Math.min(1,cap/Math.max(width,height))
  return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))]
}
export function packBackgroundUniforms(p: BackgroundParameters, videoSize: [number,number] | null): Float32Array {
  const [width,height]=p.viewport
  if (!Number.isFinite(width) || !Number.isFinite(height) || width<=0 || height<=0) throw new Error('背景视口尺寸必须为有限正数')
  const radians=p.angle*Math.PI/180
  return new Float32Array([
    width,height,Math.sin(radians),-Math.cos(radians),
    ...p.base,Math.max(0,Math.min(1,p.opacity)),
    ...p.warm,0.65, ...p.sand,1, ...p.twilight,0.25,
    ...(videoSize ? coverRect(width,height,...videoSize) : [0,0,1,1]),
    Number(videoSize!==null),0.6,0,0,
  ])
}

