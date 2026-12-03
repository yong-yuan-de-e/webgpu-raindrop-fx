import RaindropFX from '../src/index.ts'
import { backgroundSize } from '../src/background/background-parameters.ts'
import { checkGpuBackground } from './background-gpu-check.ts'
import { BackgroundTexture, initialBackground, hexToLab, labCss, parametersForState, type BackgroundState } from './background-model.ts'

const input = (id: string) => document.getElementById(id) as HTMLInputElement
const select = (id: string) => document.getElementById(id) as HTMLSelectElement
const canvas = document.getElementById('rain-canvas') as HTMLCanvasElement
const scene = document.getElementById('scene')!
const video = document.getElementById('scene-video') as HTMLVideoElement
const status = document.getElementById('status')!
const videoStatus = document.getElementById('video-status')!
const pauseButton = document.getElementById('pause') as HTMLButtonElement
const texture = new BackgroundTexture()
const demo = document.createElement('canvas')
demo.width = 960; demo.height = 540
const demoContext = demo.getContext('2d')!
let demoStream: MediaStream | null = null
let fileUrl = ''
let videoGeneration = 0, videoSerial = 0, videoFrameHandle = 0
let ready = false, failed = false, paused = false, handle = 0
let previous = 0, total = 0, accumulator = 0, activeTime = 0
let lastUpload = -Infinity, lastKey = '', uploads = 0, frames = 0
let meterClock = performance.now(), uploadMs = 0, prepareTotal = 0, frameCpuTotal = 0
const rain = new RaindropFX({
  canvas, background: '', transparentBackground: true, mist: false,
  mistColor: [0.01, 0.01, 0.01, 0.35], backgroundBlurSteps: 0,
  localRefraction: 28, refractBase: 0, refractScale: 0.36,
})

function resetMeter(): void {
  frames=0; uploads=0; prepareTotal=0; frameCpuTotal=0; meterClock=performance.now()
}
function reportError(error: unknown): void {
  failed = true
  status.textContent = error instanceof Error ? error.message : String(error)
  status.dataset.state = 'error'
  console.error(error)
}
function stateAt(time: number): BackgroundState {
  const animate = input('animate').checked
  return {
    ...initialBackground,
    base: input('base').value, warm: input('warm').value,
    sand: input('sand').value, twilight: input('twilight').value,
    angle: Number(input('angle').value) + (animate ? 22 * Math.sin(time / 8) : 0),
    opacity: Number(input('opacity').value) * (animate ? 0.75 + 0.25 * Math.cos(time / 6) : 1),
  }
}
function displayState(state: BackgroundState): void {
  scene.style.setProperty('--scene-base', state.base)
  scene.style.setProperty('--scene-angle', `${state.angle}deg`)
  scene.style.setProperty('--scene-opacity', String(state.opacity))
  scene.style.setProperty('--scene-warm', labCss(hexToLab(state.warm), 0.65))
  scene.style.setProperty('--scene-sand', labCss(hexToLab(state.sand), 1))
  scene.style.setProperty('--scene-twilight', labCss(hexToLab(state.twilight), 0.25))
}
function drawDemo(time: number): void {
  const ctx = demoContext
  ctx.fillStyle = '#183d54'; ctx.fillRect(0,0,960,540)
  for (let i=0;i<12;i++) {
    const x = ((i*110 + time*60)%1200)-120
    ctx.fillStyle = i%2 ? '#e4b673' : '#3c8f9c'
    ctx.fillRect(x,0,45,540)
  }
  ctx.fillStyle = '#f6e4bf'
  ctx.beginPath(); ctx.arc(480+Math.sin(time)*220,270+Math.cos(time*0.7)*130,65,0,Math.PI*2); ctx.fill()
  ctx.fillStyle = '#fff'; ctx.font = '24px sans-serif'; ctx.fillText(`VIDEO FRAME  ${time.toFixed(2)} s`,28,40)
}
function clearVideo(): void {
  if (videoFrameHandle) video.cancelVideoFrameCallback(videoFrameHandle)
  videoFrameHandle = 0
  video.pause()
  video.removeAttribute('src'); video.srcObject = null; video.load()
  demoStream?.getTracks().forEach(track => track.stop()); demoStream = null
  if (fileUrl) { URL.revokeObjectURL(fileUrl); fileUrl = '' }
  video.style.display = 'none'
}
async function changeSource(): Promise<void> {
  const generation = ++videoGeneration
  clearVideo()
  lastKey = ''; lastUpload = -Infinity
  const source = select('source').value
  if (source === 'css') { videoStatus.textContent = '仅 CSS 背景；颜色与纹理共用参数。'; return }
  if (source === 'demo') {
    drawDemo(activeTime)
    demoStream = demo.captureStream(30)
    video.srcObject = demoStream
  } else {
    const file = input('video-file').files?.[0]
    if (!file) { videoStatus.textContent = '请选择本地视频，加载前保留 CSS 背景。'; return }
    fileUrl = URL.createObjectURL(file); video.src = fileUrl
  }
  try {
    await video.play()
    if (generation !== videoGeneration) return
    video.style.display = 'block'
    videoSerial++
    const onVideoFrame = () => {
      if (generation !== videoGeneration) return
      videoSerial++
      videoFrameHandle = video.requestVideoFrameCallback(onVideoFrame)
    }
    videoFrameHandle = video.requestVideoFrameCallback(onVideoFrame)
    if (paused || document.hidden) video.pause()
    videoStatus.textContent = source === 'demo' ? '本机生成的测试视频正在参与折射。' : '本地视频正在参与折射，文件未上传。'
  } catch (error) {
    if (generation !== videoGeneration) return
    videoStatus.textContent = `视频播放失败：${error instanceof Error ? error.message : String(error)}；保留 CSS 背景。`
  }
}
video.addEventListener('error', () => {
  video.style.display = 'none'
  videoStatus.textContent = '视频无法解码；保留 CSS 背景，请换用浏览器支持的视频格式。'
})
function resize(): void {
  const ratio = Math.min(devicePixelRatio || 1,1.5)
  const w = Math.max(1,Math.round(canvas.clientWidth*ratio)), h = Math.max(1,Math.round(canvas.clientHeight*ratio))
  if (ready) {
    if (w !== rain.options.width || h !== rain.options.height) rain.resize(w,h)
  } else {
    canvas.width=w; canvas.height=h
    rain.options.width=w; rain.options.height=h
    rain.options.viewport.size.x=w; rain.options.viewport.size.y=h
    rain.renderer.width=w; rain.renderer.height=h
    rain.simulator.resize()
  }
  lastKey=''; lastUpload=-Infinity
}
function animate(now: number): void {
  handle=requestAnimationFrame(animate)
  const dt=previous ? Math.min((now-previous)/1000,0.1) : 0
  previous=now
  if (!ready || failed || paused || document.hidden) return
  const frameBegin=performance.now()
  activeTime+=dt
  if (select('source').value === 'demo') drawDemo(activeTime)
  const state=stateAt(activeTime)
  displayState(state)
  canvas.style.visibility=input('hide-rain').checked ? 'hidden' : 'visible'
  const hasVideo=video.style.display==='block' && video.readyState>=2
  const backend=select('backend').value
  const key=backend+JSON.stringify(state)+`|${innerWidth}x${innerHeight}|${hasVideo ? videoSerial : 'css'}`
  if (!input('freeze').checked && key!==lastKey && now-lastUpload>=Number(select('interval').value)) {
    const begin=performance.now()
    if (backend==='gpu') {
      rain.renderer.setBackgroundComposition({
        parameters: parametersForState(state,canvas.clientWidth,canvas.clientHeight),
        video: hasVideo ? {source:video,width:video.videoWidth,height:video.videoHeight,revision:videoSerial} : null,
      })
    } else {
      rain.renderer.setBackgroundFrame(texture.draw(state,canvas.clientWidth,canvas.clientHeight,hasVideo ? video : null))
    }
    uploadMs=performance.now()-begin
    prepareTotal+=uploadMs
    lastKey=key; lastUpload=now; uploads++
  }
  rain.options.mist=input('mist').checked
  rain.options.backgroundBlurSteps=Number(input('blur').value)
  rain.options.refractScale=0.6*Number(input('refraction').value)
  // 背景更新独立于物理；本试验按真实时间累加固定 0.03 秒模拟步。
  accumulator+=dt
  let steps=0
  while(accumulator>=0.03) {
    total+=0.03; rain.simulator.update({dt:0.03,total}); accumulator-=0.03; steps++
  }
  try { rain.render({dt:steps*0.03,total}, false) }
  catch(error) { reportError(error) }
  frameCpuTotal+=performance.now()-frameBegin
  frames++
  if (now-meterClock>=1000) {
    const duration=(now-meterClock)/1000
    document.getElementById('rate')!.textContent=`${Math.round(frames/duration)} FPS`
    const [tw,th]=backgroundSize(canvas.clientWidth,canvas.clientHeight)
    document.getElementById('metrics')!.textContent=`${backend.toUpperCase()} · 纹理 ${tw} × ${th} · ${Math.round(uploads/duration)} 次更新/秒 · 背景准备平均 ${(prepareTotal/Math.max(uploads,1)).toFixed(2)} ms · 整帧 CPU 平均 ${(frameCpuTotal/Math.max(frames,1)).toFixed(2)} ms（不含 GPU 执行）`
    frames=0; uploads=0; prepareTotal=0; frameCpuTotal=0; meterClock=now
  }
}
select('backend').addEventListener('change',()=>{
  // 冻结时保留原纹理，便于对比后端。
  lastKey=''; lastUpload=-Infinity
  resetMeter()
})
document.getElementById('verify-background')!.addEventListener('click',async()=>{
  if(!ready) return
  const button=document.getElementById('verify-background') as HTMLButtonElement
  const result=document.getElementById('verification')!
  button.disabled=true; result.textContent='正在读回离屏 GPU 纹理验证…'
  try { result.textContent=await checkGpuBackground(rain.renderer.device) }
  catch(error) { result.textContent=`GPU 背景验证失败：${error instanceof Error ? error.message : String(error)}`; console.error(error) }
  finally { button.disabled=false }
})
select('source').addEventListener('change',()=>void changeSource())
input('video-file').addEventListener('change',()=>{select('source').value='file'; void changeSource()})
pauseButton.addEventListener('click',()=>{
  paused=!paused; previous=0; accumulator=0; resetMeter()
  pauseButton.textContent=paused ? '继续动画' : '暂停动画'
  if(paused) video.pause()
  else if(video.srcObject || video.getAttribute('src')) void video.play().catch(error=>{videoStatus.textContent=String(error)})
})
document.getElementById('reset')!.addEventListener('click',()=>{if(ready) rain.reset()})
document.addEventListener('visibilitychange',()=>{
  previous=0; accumulator=0; resetMeter()
  if(document.hidden) video.pause()
  else if(!paused && (video.srcObject || video.getAttribute('src'))) void video.play().catch(error=>{videoStatus.textContent=String(error)})
})
window.addEventListener('error',event=>reportError(event.error || event.message))
window.addEventListener('unhandledrejection',event=>reportError(event.reason))
const observer=new ResizeObserver(()=>{if(ready) resize()})
observer.observe(canvas)
window.addEventListener('beforeunload',()=>{
  cancelAnimationFrame(handle); observer.disconnect(); clearVideo(); rain.destroy()
})
async function start(): Promise<void> {
  try {
    resize()
    displayState(stateAt(0))
    await rain.start(); rain.stop()
    await rain.renderer.initializeBackgroundComposition()
    ready=true
    resize()
    rain.renderer.device.addEventListener('uncapturederror',event=>reportError(event.error))
    rain.renderer.setBackgroundComposition({parameters:parametersForState(stateAt(0),canvas.clientWidth,canvas.clientHeight),video:null})
    status.textContent='透明雨层 · GPU 背景合成已启用'; status.dataset.state='ready'
    handle=requestAnimationFrame(animate)
  } catch(error) { reportError(error) }
}
void start()



