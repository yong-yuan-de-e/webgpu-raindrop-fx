import type { TextureTarget } from '../core/blur.ts'
import { backgroundSize, packBackgroundUniforms, BACKGROUND_UNIFORM_BYTES, type BackgroundParameters } from './background-parameters.ts'
export interface BackgroundVideoFrame {
  source: HTMLVideoElement | HTMLCanvasElement
  width: number
  height: number
  revision: number // 由外壳的新视频帧回调递增；不按 CSS 动画重复复制视频
}
export interface BackgroundCompositionFrame {
  parameters: BackgroundParameters
  video: BackgroundVideoFrame | null
}
/** 单独拥有合成资源；共享 renderer.device，绝不销毁设备或页面视频。 */
export class BackgroundCompositor {
  output: TextureTarget | null = null
  private videoTexture: TextureTarget
  private readonly uniforms: GPUBuffer
  private readonly sampler: GPUSampler
  private bindGroup: GPUBindGroup
  private previousSource: BackgroundVideoFrame['source'] | null = null
  private previousRevision = -1
  private dirty = false
  private destroyed = false
  private readonly device: GPUDevice
  private readonly pipeline: GPURenderPipeline
  private constructor(device: GPUDevice, pipeline: GPURenderPipeline) {
    this.device=device; this.pipeline=pipeline
    this.uniforms=device.createBuffer({label:'Background uniforms',size:BACKGROUND_UNIFORM_BYTES,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
    this.sampler=device.createSampler({magFilter:'linear',minFilter:'linear'})
    this.videoTexture=this.makeVideoTexture(1,1)
    device.queue.writeTexture({texture:this.videoTexture.texture},new Uint8Array([0,0,0,255]),{bytesPerRow:4},[1,1])
    this.bindGroup=this.makeBindGroup()
  }
  static async create(device: GPUDevice, code: string): Promise<BackgroundCompositor> {
    const shader=device.createShaderModule({label:'background-compose.wgsl',code})
    const info=await shader.getCompilationInfo()
    const errors=info.messages.filter(message=>message.type==='error')
    if(errors.length) throw new Error(errors.map(message=>`background-compose.wgsl:${message.lineNum}: ${message.message}`).join('\n'))
    const pipeline=await device.createRenderPipelineAsync({
      label:'GPU CSS/video background compose',layout:'auto',
      vertex:{module:shader,entryPoint:'vertexMain'},
      fragment:{module:shader,entryPoint:'fragmentMain',targets:[{format:'rgba8unorm'}]},
      primitive:{topology:'triangle-list'},
    })
    return new BackgroundCompositor(device,pipeline)
  }
  private makeVideoTexture(width: number,height: number): TextureTarget {
    return {width,height,texture:this.device.createTexture({label:'Background video frame',size:[width,height],format:'rgba8unorm',usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT})}
  }
  private makeBindGroup(): GPUBindGroup {
    return this.device.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[
      {binding:0,resource:{buffer:this.uniforms}},
      {binding:1,resource:this.sampler},
      {binding:2,resource:this.videoTexture.texture.createView()},
    ]})
  }
  update(frame: BackgroundCompositionFrame): void {
    if(this.destroyed) throw new Error('BackgroundCompositor 已销毁')
    const [width,height]=backgroundSize(...frame.parameters.viewport)
    if(!this.output || this.output.width!==width || this.output.height!==height) {
      this.output?.texture.destroy()
      this.output={width,height,texture:this.device.createTexture({label:'Composed background',size:[width,height],format:'rgba8unorm',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_SRC})}
    }
    const video=frame.video
    if(video && (video.source!==this.previousSource || video.revision!==this.previousRevision)) {
      if(video.width<1 || video.height<1 || video.width>this.device.limits.maxTextureDimension2D || video.height>this.device.limits.maxTextureDimension2D) throw new Error('视频尺寸超出 GPU 纹理限制')
      if(video.width!==this.videoTexture.width || video.height!==this.videoTexture.height) {
        this.videoTexture.texture.destroy(); this.videoTexture=this.makeVideoTexture(video.width,video.height)
        this.bindGroup=this.makeBindGroup()
      }
      this.device.queue.copyExternalImageToTexture({source:video.source},{texture:this.videoTexture.texture},[video.width,video.height])
      this.previousSource=video.source; this.previousRevision=video.revision
    }
    if(!video) { this.previousSource=null; this.previousRevision=-1 }
    this.device.queue.writeBuffer(this.uniforms,0,packBackgroundUniforms(frame.parameters,video ? [video.width,video.height] : null))
    this.dirty=true
  }
  /** 与雨滴同一 encoder：先合成背景，再裁切/模糊，最后折射。 */
  encode(encoder: GPUCommandEncoder): void {
    if(!this.dirty || !this.output) return
    const pass=encoder.beginRenderPass({label:'Compose CSS/video background',colorAttachments:[{view:this.output.texture.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:0,b:0,a:1}}]})
    pass.setPipeline(this.pipeline); pass.setBindGroup(0,this.bindGroup); pass.draw(3); pass.end()
    this.dirty=false
  }
  destroy(): void {
    if(this.destroyed) return
    this.destroyed=true
    this.output?.texture.destroy(); this.output=null
    this.videoTexture.texture.destroy(); this.uniforms.destroy()
    this.previousSource=null
  }
}

