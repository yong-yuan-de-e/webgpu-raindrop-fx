import type RaindropFX from '../src/index.ts'
import { distortionRamp } from '../src/core/distortion-ramp.ts'
import { writeMetaballAxes } from '../src/core/metaball.ts'

/** 仅在检查器中低频读回局部 GPU 纹理。 */
export function stampInspector(rain: RaindropFX, scene: HTMLCanvasElement) {
  const panel = document.querySelector<HTMLElement>('#stamp-inspector')!
  const [base, alpha, map, final] = panel.querySelectorAll('canvas')
  const ramp = distortionRamp()
  base.width = base.height = ramp.size
  base.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(ramp.pixels), ramp.size), 0, 0)
  const toggle = document.querySelector<HTMLInputElement>('#inspect-stamp')!
  let pending = false
  const message = panel.querySelector('output')!
  return async () => {
    panel.hidden = !toggle.checked
    if (panel.hidden || pending) return
    const w = scene.width, h = scene.height
    const drop = rain.simulator.raindrops.reduce<(typeof rain.simulator.raindrops)[number] | undefined>((best, d) =>
      !d.destroied && d.pos.x >= 0 && d.pos.x < w && d.pos.y >= 0 && d.pos.y < h
        && (!best || d.mass > best.mass) ? d : best, undefined)
    if (!drop) {
      for (const view of [alpha, map, final]) view.getContext('2d')!.clearRect(0, 0, view.width, view.height)
      message.textContent = '等待主滴'
      return
    }
    const axes = { x: 0, y: 0 }
    writeMetaballAxes(drop, rain.options, axes)
    const size = Math.min(w, h, 320, Math.max(20, Math.ceil(3.6 * (Math.max(axes.x, axes.y) + Math.abs(rain.options.surfaceThreshold)))))
    const x = Math.max(0, Math.min(w-size, Math.round(drop.pos.x-size/2)))
    const y = Math.max(0, Math.min(h-size, Math.round(h-drop.pos.y-size/2)))
    const stride = Math.ceil(size * 4 / 256) * 256
    const { device } = rain.renderer
    let buffer: GPUBuffer | undefined
    pending = true
    try {
      rain.render({ dt: 0, total: 0 }, false)
      const rendered = document.createElement('canvas')
      rendered.width = rendered.height = size
      rendered.getContext('2d')!.drawImage(scene, x, y, size, size, 0, 0, size, size)
      buffer = device.createBuffer({ size: stride * size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
      const commands = device.createCommandEncoder()
      commands.copyTextureToBuffer({ texture: rain.renderer.raindropComposeTex.texture, origin: [x,y] },
        { buffer, bytesPerRow: stride }, [size,size])
      device.queue.submit([commands.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const bytes = new Uint8Array(buffer.getMappedRange())
      const mask = new ImageData(size,size), distortion = new ImageData(size,size)
      for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
        const i = (row*size+col)*4, s = row*stride+col*4
        const coverage = bytes[s+3] / 255, soft = bytes[s+2]
        mask.data.fill(soft, i, i+3)
        mask.data[i+3] = 255
        // 转回直通 RG 和透明度，在棋盘底上显示与截图一致的 RG × alpha。
        if (soft > 0) for (let c=0; c<2; c++) {
          distortion.data[i+c] = 128 + (bytes[s+c] - 128*coverage) * 255 / soft
        }
        distortion.data[i+3] = soft
      }
      for (const view of [alpha,map,final]) view.width = view.height = size
      alpha.getContext('2d')!.putImageData(mask,0,0)
      map.getContext('2d')!.putImageData(distortion,0,0)
      final.getContext('2d')!.drawImage(rendered,0,0)
      message.textContent = '同帧主滴裁切 · ' + size + ' × ' + size + ' px'
    } catch (error) {
      message.textContent = '取样失败 · ' + String(error)
    } finally {
      buffer?.destroy()
      pending = false
    }
  }
}
