import { DEFAULT_OPTIONS } from './settings.ts'
import type { IntensityRange, RaindropOptions, WeatherPreset } from './types.ts'

export const RAIN_INTENSITY_RANGE: IntensityRange = Object.freeze({ min: 0.05, max: 10, step: 0.05 })

export const REFRACTION_RANGE: IntensityRange = Object.freeze({ min: 0.35, max: 1.8, step: 0.05 })

// 三档预设共享中雨的基线参数。
const COMMON = {
  mist: true,
  spawnInterval: [0.1, 0.1],
  dropletsPerSeconds: 500,
  refractBase: 0.4,
  refractScale: 0.75,
  backgroundBlurSteps: 3,
  averageMass: 2400,
  massVariation: 0.4,
  mergeRate: 5,
  smallDropMass: 1000,
  smallDropEvaporateBoost: 4,
  bodyBlend: 2,

  localRefraction: 400,
  chromaticAberration: 0.1,

  gravity: 1850,
  surfaceTension: 35000,
  pinAcceleration: 1050,
  pinFrequency: 0.07,
  releaseWidth: 260,
  creepSpeed: 0.5,
  rearFilmStrength: 1,
  waterFilmDeposit: 0.00055,
  waterFilmEvaporation: 0.32,
  waterFilmRearRetention: 0.75,
  waterFilmCondensation: 0.012,
  waterFilmFlow: 3,
  waterFilmPickup: 0.32,
  waterFilmDropMass: 60,
  waterFilmOpacity: 0.85,
  waterFilmFadeThreshold: 1,
  lateralAcceleration: 15,
  fusionRadius: 16,
  surfaceNoise: 0.5,
  surfaceFrequency: 0.06,
  ellipseScale: 1,
  ellipseAspect: 1.13,
  velocityEllipse: 0.25,
  noiseFlow: 0.1,
  frontAngle: 43,
  frontReduce: 0.45,

  flatBackgroundStrength: 0.7,
  virtualEnvironmentScale: 160,
  dropletEvaporateTime: 10,
  metaballEraserSize: [0.5, 0.95],
} satisfies Partial<RaindropOptions>

function preset(id: string, label: string, intensity: number, refraction: number, overrides: Partial<typeof COMMON> = {}): WeatherPreset {
  const options = { ...structuredClone(COMMON), ...overrides }
  Object.freeze(options.spawnInterval)
  Object.freeze(options.metaballEraserSize)
  return Object.freeze({
    schemaVersion: 1 as const,
    id,
    label,
    intensity,
    refraction,
    options: Object.freeze(options) as WeatherPreset['options'],
  })
}

export const WEATHER_PRESETS = Object.freeze({
  light: preset('light', '小雨', 0.4, 1.25, {
    spawnInterval: [0.25, 0.25],
    dropletsPerSeconds: 200,
    averageMass: 1900,
    massVariation: 0.5,

    gravity: 2150,
    waterFilmEvaporation: 0.2,
    waterFilmOpacity: 0.8,
  }),
  medium: preset('medium', '中雨', 1, 1.25),
  // 预设保存已换算的引擎值，其倍率仅作为后续调节基准。
  heavy: preset('heavy', '大雨', 3, 1.35, {
    spawnInterval: [0.05, 0.05],
    dropletsPerSeconds: 1000,
    refractScale: 0.81,
    averageMass: 3000,
    massVariation: 0.5,
    mergeRate: 9,
    smallDropMass: 1700,

    gravity: 2150,
    waterFilmEvaporation: 0.8,
    waterFilmOpacity: 0.8,
  }),
})

export type PresetId = keyof typeof WEATHER_PRESETS

/** 雨量与折射分别保存换算基准，调节其中一项不会重置另一项。 */
export interface IntervalBase {
  /** 有效间隔 × 雨量。 */
  spawnInterval: [number, number]
  /** 有效微滴率 ÷ 雨量。 */
  dropletsPerSeconds: number
}

/** 从生成间隔、微滴生成率和雨量倍率还原基准。 */
export function intervalBaseFrom(
  effective: Partial<Pick<RaindropOptions, 'spawnInterval' | 'dropletsPerSeconds'>>,
  intensity: number,
): IntervalBase {
  const { spawnInterval, dropletsPerSeconds } = effective
  if (!spawnInterval || dropletsPerSeconds === undefined) {
    throw new Error('预设缺少 spawnInterval / dropletsPerSeconds，无法建立雨量换算基准')
  }
  return {
    spawnInterval: [spawnInterval[0] * intensity, spawnInterval[1] * intensity],
    dropletsPerSeconds: dropletsPerSeconds / intensity,
  }
}

/** 从有效折射值反推折射轴基准：base = effectiveScale ÷ refraction。 */
export function refractionBaseFrom(
  effective: Partial<Pick<RaindropOptions, 'refractScale'>>,
  refraction: number,
): number {
  const { refractScale } = effective
  if (refractScale === undefined) {
    throw new Error('预设缺少 refractScale，无法建立折射换算基准')
  }
  return refractScale / refraction
}

/** 出厂默认的雨量轴基准（雨量倍率 1 时的有效参数即默认参数）。 */
export function defaultIntervalBase(defaults: Pick<RaindropOptions, 'spawnInterval' | 'dropletsPerSeconds'>): IntervalBase {
  return {
    spawnInterval: [...defaults.spawnInterval],
    dropletsPerSeconds: defaults.dropletsPerSeconds,
  }
}

/** 按雨量轴基准与新雨量换算生成间隔。 */
export function intervalAt(base: IntervalBase, intensity: number): [number, number] {
  return [base.spawnInterval[0] / intensity, base.spawnInterval[1] / intensity]
}

/** 按雨量轴基准与新雨量换算微滴生成率。 */
export function microRateAt(base: IntervalBase, intensity: number): number {
  return base.dropletsPerSeconds * intensity
}

/** 倍率必须为有限正数。 */
export function isUsableMultiplier(value: number): boolean {
  return Number.isFinite(value) && value > 0
}

/** 自定义预设须符合版本 1 且包含有效倍率。 */
export function validatePresetInput(candidate: unknown): WeatherPreset {
  if (typeof candidate !== 'object' || candidate === null) throw new Error('预设必须是对象')
  const candidatePreset = candidate as Partial<WeatherPreset> & { schemaVersion?: unknown }
  if (candidatePreset.schemaVersion !== 1) {
    throw new Error(`预设 schemaVersion 必须为 1（收到 ${String(candidatePreset.schemaVersion)}）；历史快照不能直接导入`)
  }
  if (typeof candidatePreset.label !== 'string' || !candidatePreset.label) throw new Error('预设缺少 label')
  if (!isUsableMultiplier(candidatePreset.intensity as number) || !isUsableMultiplier(candidatePreset.refraction as number)) {
    throw new Error('预设的 intensity / refraction 必须为有限正数')
  }
  if (typeof candidatePreset.options !== 'object' || candidatePreset.options === null) throw new Error('预设缺少 options')
  // 仅导入当前引擎支持的字段。
  const options = Object.fromEntries(Object.entries(candidatePreset.options)
    .filter(([key]) => Object.hasOwn(DEFAULT_OPTIONS, key)))
  return { ...candidatePreset, options } as WeatherPreset
}

export type { WeatherPreset }
