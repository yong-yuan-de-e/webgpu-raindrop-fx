import { distortionRamp } from './distortion-ramp.ts'
import type { RainDrop } from './raindrop.ts'
import type { RaindropOptions } from '../types.ts'

import { METABALL_DEFAULTS } from '../settings.ts'
export { METABALL_DEFAULTS } from '../settings.ts'
export type MetaballOptions = typeof METABALL_DEFAULTS

const TILE = 32
const DROP_FLOATS = 12
// 贴图经 alpha 阈值处理后的可见半宽约为模拟尺寸的 0.081 倍。
const INSTANCED_VISIBLE_HALF = 0.081

/** 把模拟尺寸换成 SDF 椭圆半轴。轮廓阈值随后由渲染与碰撞分别使用。 */
export function writeMetaballAxes(
  drop: RainDrop, options: MetaballOptions, axes: { x: number; y: number },
  speed = Math.hypot(drop.velocity.x, drop.velocity.y),
): void {
  const aspect = options.ellipseAspect + options.velocityEllipse * 2 / Math.PI * Math.atan(speed * 0.004)
  const scale = INSTANCED_VISIBLE_HALF * options.ellipseScale
  axes.x = Math.max(0.6, drop.size.x * scale / aspect - options.surfaceThreshold)
  axes.y = Math.max(0.6, drop.size.y * scale * aspect - options.surfaceThreshold)
}

function rearFilmAmount(radius: number, strength: number): number {
  const t = Math.min(1, Math.max(0, (radius - 1.5) / 4))
  return t * t * (3 - 2 * t) * Math.min(1, Math.max(0, strength))
}

/** CPU 分桶 + CSR 索引；无固定每格容量，不会密集时静默丢滴。 */
export class MetaballRenderer {
  pipeline: GPURenderPipeline
  private stampRamp?: GPUTexture
  private stampField?: GPUTexture
  private stampGroup?: GPUBindGroup
  private resolvePipeline: GPURenderPipeline
  uniform: GPUBuffer
  device: GPUDevice
  sampler: GPUSampler
  dataBuffer!: GPUBuffer
  tileBuffer!: GPUBuffer
  indexBuffer!: GPUBuffer
  group?: GPUBindGroup
  data = new Float32Array(0)
  bounds = new Int32Array(0)
  counts = new Uint32Array(0)
  offsets = new Uint32Array(0)
  cursor = new Uint32Array(0)
  indices = new Uint32Array(0)
  uniforms = new Float32Array(16)
  stats = { drops: 0, references: 0, maxPerTile: 0, activeTiles: 0 }

  constructor(device: GPUDevice, code: string, sampler: GPUSampler) {
    this.device = device; this.sampler = sampler
    const module = device.createShaderModule({label:'metaball.wgsl',code})
    const visibility = GPUShaderStage.FRAGMENT
    const bindGroupLayout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility, buffer: { type: 'uniform' } },
      { binding: 1, visibility, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility, sampler: { type: 'filtering' } },
      { binding: 5, visibility, texture: { sampleType: 'float' } },
    ] })
    const layout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] })
    const vertex = { module, entryPoint: 'vertexMain' }
    const target = { format: 'rgba8unorm' } as const
    this.pipeline = device.createRenderPipeline({ label: 'Tiled metaball', layout, vertex,
      fragment: { module, entryPoint: 'main', targets: [target] } })
    this.resolvePipeline = device.createRenderPipeline({ label: 'Radial alpha and distortion map', layout: 'auto',
      vertex, fragment: { module, entryPoint: 'resolveStamp', targets: [target] } })
    this.uniform = device.createBuffer({size:this.uniforms.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  }
  storage(size: number): GPUBuffer {
    this.group = undefined
    return this.device.createBuffer({size:Math.max(16,size),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
  }
  draw(encoder: GPUCommandEncoder, target: GPUTexture, drops: RainDrop[], width: number, height: number,
    o: RaindropOptions,
  ): void {
    const cols = Math.ceil(width/TILE), rows = Math.ceil(height/TILE), tiles = cols*rows
    if (this.data.length < Math.max(1, drops.length) * DROP_FLOATS) {
      const capacity = Math.max(256, drops.length * 2)
      this.data = new Float32Array(capacity * DROP_FLOATS)
      this.bounds = new Int32Array(capacity * 4)
      this.dataBuffer?.destroy(); this.dataBuffer = this.storage(this.data.byteLength)
    }
    if (this.counts.length !== tiles) {
      this.counts = new Uint32Array(tiles); this.offsets = new Uint32Array(tiles*2)
      this.cursor = new Uint32Array(tiles)
      this.tileBuffer?.destroy(); this.tileBuffer = this.storage(this.offsets.byteLength)
    }
    this.counts.fill(0)
    let n=0
    const margin = o.surfaceNoise + o.fusionRadius*Math.max(2,o.bodyBlend) + Math.abs(o.surfaceThreshold)+4
    const contour = Math.max(0, o.surfaceThreshold - 0.5)
    const filmStrength = o.rearFilmStrength ?? 0
    const holdFilm = o.waterFilmRearRetention > 0
    let hasFilm = false
    const axes = { x: 0, y: 0 }
    for (const drop of drops) {
      if (drop.destroied || !(drop.mass>0)) continue
      const speed = Math.hypot(drop.velocity.x,drop.velocity.y)
      writeMetaballAxes(drop, o, axes, speed)
      const { x: rx, y: ry } = axes
      const cx=drop.pos.x, cy=height-drop.pos.y
      if (!Number.isFinite(cx+cy+rx+ry) || rx<0.01 || ry<0.01) continue
      const axisWidth = rx + contour
      const axisHeight = ry + contour
      const film = filmStrength > 0 ? rearFilmAmount(Math.min(axisWidth, axisHeight), filmStrength) : 0
      let filmAmount = 0
      let filmAxisX = 0
      let filmAxisY = 0
      if (film > 0) {
        // 静止后由后缘残留水膜支撑湿痕。
        const support = holdFilm ? Math.max(0, drop.filmSupport - Math.hypot(drop.rearFilmX, drop.rearFilmY)) : 0
        const rearX = drop.rearFilmX + drop.filmContactX * support
        const rearY = drop.rearFilmY + drop.filmContactY * support
        const filmX = rearX / axisWidth
        const filmY = -rearY / axisHeight
        const length = Math.hypot(filmX, filmY)
        if (length > 0) {
          filmAmount = film * Math.min(1, Math.hypot(rearX, rearY))
          filmAxisX = filmX / length
          filmAxisY = filmY / length
        }
      }
      // 包围盒需覆盖 WGSL 湿痕的侧偏与尾长。
      const filmExtentX = 1.34 * filmAmount * filmAxisX * axisWidth
      const filmExtentY = 1.34 * filmAmount * filmAxisY * axisHeight
      const filmMarginX = 0.35 * filmAmount * Math.abs(filmAxisY) * axisWidth
      const filmMarginY = 0.35 * filmAmount * Math.abs(filmAxisX) * axisHeight
      const x0 = Math.max(0, Math.floor((cx - rx - margin - filmMarginX + Math.min(0, filmExtentX)) / TILE))
      const x1 = Math.min(cols - 1, Math.floor((cx + rx + margin + filmMarginX + Math.max(0, filmExtentX)) / TILE))
      const y0 = Math.max(0, Math.floor((cy - ry - margin - filmMarginY + Math.min(0, filmExtentY)) / TILE))
      const y1 = Math.min(rows - 1, Math.floor((cy + ry + margin + filmMarginY + Math.max(0, filmExtentY)) / TILE))
      if(x0>x1 || y0>y1) continue
      const a = n * DROP_FLOATS, b = n * 4
      this.data[a]=cx;this.data[a+1]=cy;this.data[a+2]=rx;this.data[a+3]=ry
      this.data[a+4]=speed>0.001?drop.velocity.x/speed:0;this.data[a+5]=speed>0.001?-drop.velocity.y/speed:1
      this.data[a+6]=drop.seed;this.data[a+7]=drop.seedLat;this.data[a+8]=drop.travel;this.data[a+9]=drop.size.x
      this.data[a + 10] = filmAmount * filmAxisX
      this.data[a + 11] = filmAmount * filmAxisY
      this.bounds[b]=x0;this.bounds[b+1]=x1;this.bounds[b+2]=y0;this.bounds[b+3]=y1
      for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) this.counts[y*cols+x]++
      hasFilm ||= filmAmount > 0
      n++
    }
    let refs=0,max=0,active=0
    for(let t=0;t<tiles;t++) {
      this.offsets[t*2]=refs; this.offsets[t*2+1]=this.counts[t]; this.cursor[t]=refs
      refs+=this.counts[t]; max=Math.max(max,this.counts[t]); if(this.counts[t]) active++
    }
    if(this.indices.length<Math.max(1,refs)) {
      this.indices=new Uint32Array(Math.max(256,refs*2)); this.indexBuffer?.destroy(); this.indexBuffer=this.storage(this.indices.byteLength)
    }
    for(let i=0;i<n;i++) {
      const b=i*4
      for(let y=this.bounds[b+2];y<=this.bounds[b+3];y++) for(let x=this.bounds[b];x<=this.bounds[b+1];x++) this.indices[this.cursor[y*cols+x]++]=i
    }
    const rad=o.frontAngle*Math.PI/180
    if (!this.stampRamp) {
      const { size, pixels } = distortionRamp()
      this.stampRamp = this.device.createTexture({ label: 'Stylized RG ramp', size: [size, size],
        format: 'rgba8unorm', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING })
      this.device.queue.writeTexture({ texture: this.stampRamp }, pixels, { bytesPerRow: size * 4 }, [size, size])
    }
    this.uniforms.set([width,height,cols,TILE,o.fusionRadius,o.surfaceThreshold,o.surfaceNoise,o.surfaceFrequency,
      Math.cos(rad),Math.cos(Math.min(Math.PI,rad+20*Math.PI/180)),o.frontReduce,o.noiseFlow,
      o.bodyBlend, Number(hasFilm), 0, 0])
    const q=this.device.queue
    q.writeBuffer(this.uniform,0,this.uniforms)
    if (n) q.writeBuffer(this.dataBuffer, 0, this.data.buffer, 0, n * DROP_FLOATS * Float32Array.BYTES_PER_ELEMENT)
    q.writeBuffer(this.tileBuffer,0,this.offsets)
    if(refs) q.writeBuffer(this.indexBuffer,0,this.indices.buffer,0,refs*4)
    if(!this.group) this.group=this.device.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[
      {binding:0,resource:{buffer:this.uniform}},{binding:1,resource:{buffer:this.dataBuffer}},
      {binding:2,resource:{buffer:this.tileBuffer}},{binding:3,resource:{buffer:this.indexBuffer}},
      {binding:4,resource:this.sampler},{binding:5,resource:this.stampRamp.createView()}]})
    const attachment = (texture: GPUTexture): GPURenderPassColorAttachment => ({
      view: texture.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0],
    })
    if (this.stampField?.width !== width || this.stampField.height !== height) {
      this.stampField?.destroy()
      this.stampField = this.device.createTexture({ label: 'Actual drop silhouettes and RG ramp', size: [width, height],
        format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
      this.stampGroup = undefined
    }
    const pass = encoder.beginRenderPass({label: 'Tiled metaball', colorAttachments: [attachment(this.stampField)]})
    pass.setPipeline(this.pipeline)
    pass.setBindGroup(0, this.group)
    pass.draw(3)
    pass.end()
    this.stampGroup ??= this.device.createBindGroup({layout: this.resolvePipeline.getBindGroupLayout(0), entries: [
      { binding: 4, resource: this.sampler }, { binding: 6, resource: this.stampField.createView() },
    ]})
    const resolve = encoder.beginRenderPass({label:'Radial alpha and distortion map', colorAttachments:[attachment(target)]})
    resolve.setPipeline(this.resolvePipeline)
    resolve.setBindGroup(0, this.stampGroup)
    resolve.draw(3)
    resolve.end()
    this.stats={drops:n,references:refs,maxPerTile:max,activeTiles:active}
  }
  destroy(): void {
    this.stampRamp?.destroy()
    this.stampField?.destroy()
    for (const b of [this.uniform, this.dataBuffer, this.tileBuffer, this.indexBuffer]) b?.destroy()
  }
}
