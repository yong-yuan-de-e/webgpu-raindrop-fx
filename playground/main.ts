
import RaindropFX, { DEFAULT_OPTIONS, RAIN_INTENSITY_RANGE, REFRACTION_RANGE, isVideoFile } from '../src/index.ts'
import { stampInspector } from './stamp-inspector.ts'
import { experimentControls } from './experiment-controls.ts'

const canvas = document.querySelector('#rain-canvas') as HTMLCanvasElement
const status = document.querySelector('#status') as HTMLElement
const fpsOutput = document.querySelector('#fps') as HTMLElement
const countOutput = document.querySelector('#drop-count') as HTMLElement
const pauseButton = document.querySelector('#pause') as HTMLButtonElement
const resetButton = document.querySelector('#reset') as HTMLButtonElement
const mistInput = document.querySelector('#mist') as HTMLInputElement
const intensityInput = document.querySelector('#intensity') as HTMLInputElement
const intensityValue = document.querySelector('#intensity-value') as HTMLInputElement
const refractionInput = document.querySelector('#refraction') as HTMLInputElement
const blurInput = document.querySelector('#blur') as HTMLInputElement
const uploadInput = document.querySelector('#background-upload') as HTMLInputElement
const materialStatus = document.querySelector('#material-status') as HTMLElement

let paused = false
let cancelValidation = () => {}
let monitorHandle = 0
let fpsClock = performance.now()
let fpsFrames = 0
let lastDpr = Math.min(window.devicePixelRatio || 1, 1.5)

for (const input of [intensityInput, intensityValue]) {
  input.min = String(RAIN_INTENSITY_RANGE.min)
  input.max = String(RAIN_INTENSITY_RANGE.max)
  input.step = String(RAIN_INTENSITY_RANGE.step)
}
refractionInput.min = String(REFRACTION_RANGE.min)
refractionInput.max = String(REFRACTION_RANGE.max)
refractionInput.step = String(REFRACTION_RANGE.step)

// 预设切换后按组件的倍率回显。
function syncSlidersFromComponent(): void {
  const ui = rain.getUiState()
  intensityInput.value = String(ui.intensity)
  intensityValue.value = String(ui.intensity)
  refractionInput.value = String(ui.refraction)
  blurInput.value = String(rain.options.backgroundBlurSteps)
  mistInput.checked = rain.options.mist
}

// 限制画布 DPR，控制全屏合成的像素开销。
const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio))
canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio))
const rain = new RaindropFX({
  canvas,
  background: new URL('../examples/with-vite/src/background.png', import.meta.url).href,
  onError: (message, error) => {
    reportError(error ?? message)
  },
  onStatus: (message) => {
    if (message) materialStatus.textContent = message
  },
})

const inspectStamp = stampInspector(rain, canvas)

function reportError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  status.textContent = message
  status.dataset.state = 'error'
  console.error(error)
}

function updateControlValues(): void {
  const intensity = Number(intensityInput.value)
  const refraction = Number(refractionInput.value)
  const ui = rain.getUiState()
  const patch: { intensity?: number; refraction?: number; backgroundBlurSteps?: number; mist?: boolean } = {}
  if (intensity !== ui.intensity) patch.intensity = intensity
  if (refraction !== ui.refraction) patch.refraction = refraction
  patch.backgroundBlurSteps = Number(blurInput.value)
  patch.mist = mistInput.checked
  rain.setOptions(patch)
  intensityValue.value = intensityInput.value
}

function resize(): void {
  if (!rain.assetsLoaded) return
  const nextRatio = Math.min(window.devicePixelRatio || 1, 1.5)
  const width = Math.max(1, Math.round(canvas.clientWidth * nextRatio))
  const height = Math.max(1, Math.round(canvas.clientHeight * nextRatio))
  if (width !== rain.options.width || height !== rain.options.height) rain.resize(width, height)
}

function reset(): void {
  rain.reset()
  if (rain.assetsLoaded && !rain.animHandle) rain.render({ dt: 0, total: 0 })
}

// 跨屏或缩放时，CSS 尺寸可能不变，监控循环补查 DPR。
function monitor(now: number): void {
  monitorHandle = requestAnimationFrame(monitor)
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
  if (dpr !== lastDpr) {
    lastDpr = dpr
    resize()
  }
  fpsFrames += 1
  if (now - fpsClock >= 500) {
    fpsOutput.textContent = String(Math.round((fpsFrames * 1000) / (now - fpsClock)))
    // 计数仅含 CPU 主滴，GPU 微滴另行生成。
    countOutput.textContent = `${rain.simulator.raindrops.length} 主滴 · 微滴由 GPU 实例管线生成`
    void inspectStamp()
    fpsClock = now
    fpsFrames = 0
  }
}

async function start(): Promise<void> {
  try {
    intensityInput.value = '1'
    intensityValue.value = '1'
    refractionInput.value = '1'
    blurInput.value = String(DEFAULT_OPTIONS.backgroundBlurSteps)
    mistInput.checked = DEFAULT_OPTIONS.mist
    status.textContent = '正在初始化 WebGPU…'
    updateControlValues()
    await rain.start()
    cancelValidation = experimentControls(rain, setPaused, syncSlidersFromComponent)
    status.textContent = `WebGPU 已启用 · ${rain.renderer.format}`
    status.dataset.state = 'ready'
    materialStatus.textContent = '素材：内置照片（可换图片或本地视频）'
    fpsClock = performance.now()
    monitorHandle = requestAnimationFrame(monitor)
  } catch (error) {
    reportError(error)
  }
}

function setPaused(value: boolean): void {
  paused = value
  if (paused) {
    rain.stop()
  } else {
    cancelValidation()
    rain.start().catch(reportError)
  }
  pauseButton.textContent = paused ? '继续动画' : '暂停动画'
}
pauseButton.addEventListener('click', () => setPaused(!paused))
resetButton.addEventListener('click', reset)
for (const input of [mistInput, intensityInput, refractionInput, blurInput]) {
  input.addEventListener('input', updateControlValues)
}
intensityValue.addEventListener('input', () => {
  if (!Number.isFinite(intensityValue.valueAsNumber) || !intensityValue.checkValidity()) return
  intensityInput.value = intensityValue.value
  intensityInput.dispatchEvent(new Event('input', { bubbles: true }))
})
intensityValue.addEventListener('change', () => { intensityValue.value = intensityInput.value })
uploadInput.addEventListener('change', async () => {
  const [file] = uploadInput.files!
  if (!file) return
  try {
    if (!rain.assetsLoaded) {
      materialStatus.textContent = 'WebGPU 尚未初始化完成，请稍后再试'
      return
    }
    if (isVideoFile(file)) {
      materialStatus.textContent = '正在加载视频背景…'
      await rain.setBackground({ type: 'video', source: file })
      materialStatus.textContent = `视频背景：${file.name}（静音循环）`
      status.textContent = 'WebGPU 已启用 · 视频背景'
    } else {
      await rain.setBackground(file)
      materialStatus.textContent = `图片背景：${file.name}`
      status.textContent = `WebGPU 已启用 · 自定义背景 ${file.name}`
    }
    if (paused || document.hidden) rain.stop()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    materialStatus.textContent = `素材加载失败：${message}；已保留原背景`
    console.error(error)
  } finally {
    // 清空后再次选择同一文件也会触发 change。
    uploadInput.value = ''
  }
})

const observer = new ResizeObserver(resize)
observer.observe(canvas)
// DPR 变化可能不触发 ResizeObserver。
function watchDevicePixelRatio(): void {
  const query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
  query.addEventListener('change', () => {
    resize()
    watchDevicePixelRatio()
  }, { once: true })
}
watchDevicePixelRatio()
// 返回页面时保留用户的手动暂停状态。
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelValidation()
    rain.stop()
  } else if (!paused) {
    rain.start().catch(reportError)
  }
})
window.addEventListener('beforeunload', () => {
  cancelValidation()
  cancelAnimationFrame(monitorHandle)
  observer.disconnect()
  rain.destroy()
})

start()
