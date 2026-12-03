import type { IntensityRange, RaindropOptions, WeatherPreset } from './types.js';
export declare const RAIN_INTENSITY_RANGE: IntensityRange;
export declare const REFRACTION_RANGE: IntensityRange;
export declare const WEATHER_PRESETS: Readonly<{
    light: WeatherPreset;
    medium: WeatherPreset;
    heavy: WeatherPreset;
}>;
export type PresetId = keyof typeof WEATHER_PRESETS;
/** 雨量与折射分别保存换算基准，调节其中一项不会重置另一项。 */
export interface IntervalBase {
    /** 有效间隔 × 雨量。 */
    spawnInterval: [number, number];
    /** 有效微滴率 ÷ 雨量。 */
    dropletsPerSeconds: number;
}
/** 从生成间隔、微滴生成率和雨量倍率还原基准。 */
export declare function intervalBaseFrom(effective: Partial<Pick<RaindropOptions, 'spawnInterval' | 'dropletsPerSeconds'>>, intensity: number): IntervalBase;
/** 从有效折射值反推折射轴基准：base = effectiveScale ÷ refraction。 */
export declare function refractionBaseFrom(effective: Partial<Pick<RaindropOptions, 'refractScale'>>, refraction: number): number;
/** 出厂默认的雨量轴基准（雨量倍率 1 时的有效参数即默认参数）。 */
export declare function defaultIntervalBase(defaults: Pick<RaindropOptions, 'spawnInterval' | 'dropletsPerSeconds'>): IntervalBase;
/** 按雨量轴基准与新雨量换算生成间隔。 */
export declare function intervalAt(base: IntervalBase, intensity: number): [number, number];
/** 按雨量轴基准与新雨量换算微滴生成率。 */
export declare function microRateAt(base: IntervalBase, intensity: number): number;
/** 倍率必须为有限正数。 */
export declare function isUsableMultiplier(value: number): boolean;
/** 自定义预设须符合版本 1 且包含有效倍率。 */
export declare function validatePresetInput(candidate: unknown): WeatherPreset;
export type { WeatherPreset };
