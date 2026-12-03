import type { RenderOptions } from './core/renderer.js';
import type { WaterFilmOptions } from './core/water-film.js';
import type { Rect } from './core/random.js';
export type { Rect };
/** 每帧的时间包：dt 是本次推进的模拟秒数，total 是累计模拟时间。 */
export interface FrameTime {
    dt: number;
    total: number;
}
export interface SimulationOptions extends WaterFilmOptions {
    /** 新生主滴的平均质量；尺寸由 sqrt(mass) 推导。 */
    averageMass: number;
    massVariation: number;
    surfaceTension: number;
    thetaAdv: number;
    thetaRec: number;
    staticFriction: number;
    kineticFriction: number;
    pinAcceleration: number;
    pinFrequency: number;
    releaseWidth: number;
    creepSpeed: number;
    lateralAcceleration: number;
    spawnInterval: [number, number];
    spawnSize: [number, number];
    spawnLimit: number;
    gravity: number;
    slipRate: number;
    motionInterval: [number, number];
    colliderSize: number;
    /** 重叠水滴的质量转移速率（指数抽干，单位 1/秒）。0=不转移，越大越快。 */
    mergeRate: number;
    initialSpread: number;
    shrinkRate: number;
    velocitySpread: number;
    evaporate: number;
    /** 小滴蒸发加速：质量低于 smallDropMass 的主滴蒸发速率最高提升 (1+boost) 倍。 */
    smallDropMass: number;
    smallDropEvaporateBoost: number;
    xShifting: [number, number];
}
/** 实例运行时的完整参数表：模拟 + 渲染 + 宿主运行字段。 */
export interface RaindropOptions extends SimulationOptions, RenderOptions {
    viewport: Rect;
    background: string | Blob;
    canvas: HTMLCanvasElement;
    width: number;
    height: number;
}
/** 构造入参：canvas 必填，其余按需覆盖。 */
export type RaindropFXConfig = Partial<RaindropOptions> & {
    canvas: HTMLCanvasElement;
};
/** 裸字符串表示图片；视频 URL 须显式指定类型。宿主视频由宿主管理，Canvas 在每帧渲染前读取。 */
export type BackgroundSourceInput = string | Blob | HTMLVideoElement | HTMLCanvasElement | {
    type: 'image';
    source: string | Blob;
} | {
    type: 'video';
    source: string | Blob | HTMLVideoElement;
} | {
    type: 'canvas';
    source: HTMLCanvasElement;
};
/** 版本 1 预设保存有效参数和对应的雨量、折射倍率。 */
export interface WeatherPreset {
    readonly schemaVersion: 1;
    readonly id?: string;
    readonly label: string;
    readonly intensity: number;
    readonly refraction: number;
    readonly options: Partial<RaindropOptions>;
}
/** 雨量滑杆的合法范围（0.05～10，步进 0.05）。 */
export interface IntensityRange {
    min: number;
    max: number;
    step: number;
}
/** 配置快照包含 UI 倍率、有效参数和仅供记录的宿主尺寸。 */
export interface ExportedConfig {
    readonly schemaVersion: 1;
    readonly ui: {
        readonly intensity: number;
        readonly refraction: number;
        readonly presetId: string | null;
    };
    readonly effective: DeepReadonly<Omit<RaindropOptions, 'viewport' | 'background' | 'canvas' | 'width' | 'height'>>;
    readonly host: {
        readonly width: number;
        readonly height: number;
    };
}
/** 深只读包装：导出的快照不允许外部直接修改。 */
export type DeepReadonly<T> = T extends (infer U)[] ? readonly DeepReadonly<U>[] : T extends object ? {
    readonly [K in keyof T]: DeepReadonly<T[K]>;
} : T;
/** 内部使用的矩形结构见 random.ts 的 Rect（xMin/yMin/xMax/yMax，画布像素）。 */
