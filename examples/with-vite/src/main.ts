import RaindropFX, { WEATHER_PRESETS, type ExportedConfig } from 'webgpu-raindrop-fx'

const canvas = document.querySelector<HTMLCanvasElement>('#rain-canvas')!
const status = document.querySelector<HTMLElement>('#status')!

function show(message: string, isError = false): void {
  status.textContent = message
  status.dataset.state = isError ? 'error' : 'ok'
}

const heavy: ExportedConfig['ui'] = { intensity: WEATHER_PRESETS.heavy.intensity, refraction: WEATHER_PRESETS.heavy.refraction, presetId: 'heavy' }
console.log('预设基准', heavy)

const rain = new RaindropFX({
  canvas,
  preset: 'light',
  background: new URL('./background.png', import.meta.url).href,
  onError: (message) => show(message, true),
})

document.querySelector<HTMLButtonElement>('#start')!.addEventListener('click', () => {
  rain.start().then(() => show(`运行中 · 预设 light · 雨量 ${rain.getUiState().intensity}`)).catch((error: unknown) => show(String(error), true))
})
document.querySelector<HTMLButtonElement>('#stop')!.addEventListener('click', () => rain.stop())
document.querySelector<HTMLButtonElement>('#heavy')!.addEventListener('click', () => {
  rain.applyPreset('heavy')
  show(`已切换大雨 · 雨量 ${rain.getUiState().intensity}`)
})
