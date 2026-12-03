// 背景模糊使用可复用的降采样与升采样金字塔。

import type { RaindropRenderer } from './renderer.ts'

export interface TextureTarget {
  texture: GPUTexture
  width: number
  height: number
}

function makeTarget(device: GPUDevice, label: string, width: number, height: number): TextureTarget {
  const texture = device.createTexture({
    label,
    size: [Math.max(1, width), Math.max(1, height)],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  return { texture, width: Math.max(1, width), height: Math.max(1, height) }
}

export class BlurRenderer {
  renderer: RaindropRenderer
  device: GPUDevice
  steps: (TextureTarget | undefined)[]
  pipeline: GPURenderPipeline

  constructor(renderer: RaindropRenderer, vertexModule: GPUShaderModule, fragmentModule: GPUShaderModule) {
    this.renderer = renderer
    this.device = renderer.device
    this.steps = []
    this.pipeline = this.device.createRenderPipeline({
      label: 'blur.glsl -> blur.wgsl',
      layout: 'auto',
      vertex: { module: vertexModule, entryPoint: 'main' },
      fragment: {
        module: fragmentModule,
        entryPoint: 'main',
        targets: [{ format: 'rgba8unorm' }],
      },
      primitive: { topology: 'triangle-list' },
    })
  }

  init(texture: TextureTarget): void {
    const current = this.steps[0]
    if (!current || current.width !== texture.width || current.height !== texture.height) {
      current?.texture.destroy()
      this.steps[0] = makeTarget(this.device, 'Blur step 0', texture.width, texture.height)
    }
  }

  // 零级模糊直接拷贝输入。
  blur(
    texture: TextureTarget,
    iteration: number = 4,
    output: TextureTarget = this.steps[0]!,
    encoder: GPUCommandEncoder,
  ): TextureTarget {
    this.init(texture)
    const count = Math.max(0, Math.floor(iteration))
    if (count === 0) {
      this.renderer.encodeBlit(encoder, texture, output)
      return output
    }
    this.downSample(texture, count, encoder)
    return this.upSample(count, output, encoder)
  }

  downSample(input: TextureTarget, iteration: number, encoder: GPUCommandEncoder): void {
    for (let index = 1; index <= iteration; index += 1) {
      const width = Math.max(1, Math.floor(input.width / 2))
      const height = Math.max(1, Math.floor(input.height / 2))
      const current = this.steps[index]
      if (!current || current.width !== width || current.height !== height) {
        current?.texture.destroy()
        this.steps[index] = makeTarget(this.device, `Blur step ${index}`, width, height)
      }
      const output = this.steps[index]!
      this.encodePass(encoder, input, output)
      input = output
    }
  }

  // 最后一级写入调用方的输出纹理。
  upSample(iteration: number, finalOutput: TextureTarget, encoder: GPUCommandEncoder): TextureTarget {
    let input = this.steps[iteration]!
    for (let index = iteration - 1; index >= 0; index -= 1) {
      const output = index === 0 ? finalOutput : this.steps[index]!
      this.encodePass(encoder, input, output)
      input = output
    }
    return input
  }

  encodePass(encoder: GPUCommandEncoder, input: TextureTarget, output: TextureTarget): void {
    const uniformBuffer = this.renderer.blitUniform(
      [input.width, input.height, 1 / input.width, 1 / input.height], [1, 0, 0, 0],
    )
    const bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.renderer.clampSampler },
        { binding: 1, resource: input.texture.createView() },
        { binding: 2, resource: { buffer: uniformBuffer } },
      ],
    })
    const pass = encoder.beginRenderPass({
      label: `${input.width}x${input.height} -> ${output.width}x${output.height}`,
      colorAttachments: [{
        view: output.texture.createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    })
    pass.setPipeline(this.pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
  }

  destroy(): void {
    for (const step of this.steps) step?.texture.destroy()
    this.steps.length = 0
  }
}
