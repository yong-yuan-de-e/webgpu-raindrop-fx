/** 浏览器验收入口；只在点击按钮时读回 GPU，不进入生产/动画路径。 */
import { BackgroundCompositor } from '../src/background/background-compositor.ts'
import { coverRect } from '../src/background/background-parameters.ts'
import { parametersForState, initialBackground, sampleAmbience, gradientPosition } from './background-model.ts'
export async function checkGpuBackground(device: GPUDevice): Promise<string> {
  const compositor=await BackgroundCompositor.create(device,
    (await import('../src/shaders/index.ts')).SHADER_CODES['background-compose'])
  const source=document.createElement('canvas'); source.width=32; source.height=16
  const context=source.getContext('2d')!
  const image=context.createImageData(32,16)
  for(let y=0;y<16;y++) for(let x=0;x<32;x++) {
    const p=(y*32+x)*4
    image.data[p]=x*8; image.data[p+1]=y*16; image.data[p+2]=50; image.data[p+3]=255
  }
  context.putImageData(image,0,0)
  let cases=0,maxError=0,samples=0
  try {
    for(const [width,height] of [[13,7],[7,13]]) for(const angle of [0,90,120,270]) for(const opacity of [0,0.85,1]) for(const withVideo of [false,true]) {
      const state={...initialBackground,angle,opacity}
      const parameters=parametersForState(state,width,height)
      compositor.update({parameters,video:withVideo ? {source,width:32,height:16,revision:1} : null})
      const encoder=device.createCommandEncoder()
      compositor.encode(encoder)
      const buffer=device.createBuffer({size:256*height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
      try {
        encoder.copyTextureToBuffer({texture:compositor.output!.texture},{buffer,bytesPerRow:256},[width,height])
        device.queue.submit([encoder.finish()])
        await buffer.mapAsync(GPUMapMode.READ)
        const bytes=new Uint8Array(buffer.getMappedRange())
        const crop=coverRect(width,height,32,16)
        for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
          const rgba=sampleAmbience(state,gradientPosition(x+0.5,y+0.5,width,height,angle))
          let base=parameters.base
          if(withVideo) {
            const u=crop[0]+((x+0.5)/width)*crop[2], v=crop[1]+((y+0.5)/height)*crop[3]
            // textureSample 的双线性像素中心约定，源图 R/G 是已知线性坡度。
            base=[Math.max(0,Math.min(31,u*32-0.5))*8/255,Math.max(0,Math.min(15,v*16-0.5))*16/255,50/255]
          }
          const expected=[...base.map((v,i)=>(v*(1-rgba[3])+rgba[i]*rgba[3])*255),255]
          expected.forEach((v,i)=>{
            const error=Math.abs(bytes[y*256+x*4+i]-Math.round(v))
            maxError=Math.max(maxError,error); samples++
            if(error>2) throw new Error(`像素偏差 ${error}/255：${width}x${height}, angle=${angle}, opacity=${opacity}, video=${withVideo}, (${x},${y}), channel=${i}`)
          })
        }
        buffer.unmap()
      } finally { buffer.destroy() }
      cases++
    }
    return `GPU 验证通过：${cases} 组颜色/方向/透明度/视频裁切，${samples} 通道样本，最大误差 ${maxError}/255。`
  } finally { compositor.destroy(); compositor.destroy() }
}
