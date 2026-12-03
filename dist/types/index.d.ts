import { RaindropRenderer } from './core/renderer.js';
import { RaindropSimulator } from './core/simulator.js';
import type { BackgroundSourceInput, ExportedConfig, FrameTime, RaindropOptions, WeatherPreset } from './types.js';
/** 构造入参：canvas 必填；其余字段见类型文件与 README。 */
export type RaindropFXConfig = Partial<RaindropOptions> & {
    canvas: HTMLCanvasElement;
    /** 可选预设：内置 ID（light / medium / heavy）或符合 schemaVersion 1 的自定义预设。 */
    preset?: string | WeatherPreset;
    /** 初始雨量倍率。缺省时跟随预设自带倍率（未选预设则为 1）。 */
    intensity?: number;
    /** 初始折射倍率。缺省时跟随预设自带倍率（未选预设则为 1）。 */
    refraction?: number;
    /** 实例级错误回调：设备丢失、视频运行期失败等。不经过任何全局事件。 */
    onError?: (message: string, error?: unknown) => void;
    /** 素材加载状态回调。 */
    onStatus?: (message: string) => void;
};
/** setOptions 接受的补丁：高级参数任选，另加两个 UI 倍率。 */
export type RaindropOptionsPatch = Partial<Omit<RaindropOptions, 'canvas' | 'width' | 'height' | 'viewport'>> & {
    intensity?: number;
    refraction?: number;
};
export { DEFAULT_OPTIONS } from './settings.js';
export { WEATHER_PRESETS, RAIN_INTENSITY_RANGE, REFRACTION_RANGE } from './presets.js';
export { isVideoFile } from './background/video-background.js';
export type { BackgroundSourceInput, ExportedConfig, FrameTime, RaindropOptions, SimulationOptions, WeatherPreset, IntensityRange, } from './types.js';
export type { RenderOptions } from './core/renderer.js';
export type { WaterFilmOptions } from './core/water-film.js';
export default class RaindropFX {
    options: RaindropOptions;
    simulator: RaindropSimulator;
    renderer: RaindropRenderer;
    animHandle: number;
    assetsLoaded: boolean;
    /** 背景帧提交后、渲染前执行的宿主回调。 */
    private beforeRenderHost?;
    private simulationTime;
    private loadingAssets?;
    private runGeneration;
    private destroyed;
    private readonly videoBackground;
    private readonly onError?;
    private readonly onStatus?;
    /** 当前 UI 雨量 / 折射倍率与预设选择（getOptions 的 ui 段）。 */
    private uiIntensity;
    private uiRefraction;
    private presetId;
    /** 背景种类标记：setBackground 成功后更新。 */
    private backgroundKind;
    /** 公开 Canvas 背景源：非空时每个渲染帧前重新提交。 */
    private canvasBackground;
    /** 换源事务编号：任何一次 setBackground（含失败的）都会递增；提交前比对，过时结果一律丢弃。 */
    private backgroundTx;
    /** 当前换源的图片加载：换源或销毁时同时取消网络与解码等待。 */
    private backgroundLoad?;
    /** 统一换算基准（分轴）：从预设（或默认值/显式有效值）反推，见 presets.ts。 */
    private intervalBase;
    private refractionBase;
    constructor(config: RaindropFXConfig);
    /** 浏览器是否具备 WebGPU 入口（不含设备创建，实际能力以 start() 结果为准）。 */
    static isSupported(): boolean;
    /** 首次启动加载资源，重复调用共享启动过程。 */
    start(): Promise<void>;
    /** 暂停动画及自建视频，保留当前画面。 */
    stop(): void;
    /** 传入画布像素尺寸。暂停时也重绘一帧。 */
    resize(width: number, height: number): void;
    /** 换源成功才替换，失败保留原背景；宿主视频只读帧。 */
    setBackground(source: BackgroundSourceInput): Promise<void>;
    /** 内部视频先提交最新帧，再执行宿主回调。 */
    setBeforeRender(callback: ((time: FrameTime) => void) | undefined): void;
    /** 仅更新给定字段，每个倍率轴维护独立基准。 */
    setOptions(patch: RaindropOptionsPatch): void;
    /** 设置雨量倍率（有限正数）。 */
    setIntensity(value: number): void;
    /** 设置折射倍率（有限正数）。 */
    setRefraction(value: number): void;
    /** 当前 UI 倍率与预设选择。 */
    getUiState(): {
        intensity: number;
        refraction: number;
        presetId: string | null;
        backgroundKind: 'image' | 'video' | 'canvas' | 'none';
    };
    /** 预设只覆盖已记录的字段；keepSimulation 可保留当前雨滴和水膜。 */
    applyPreset(idOrPreset: string | WeatherPreset, applyOptions?: {
        keepSimulation?: boolean;
    }): void;
    /** 返回包含 UI 倍率、有效参数和宿主尺寸的独立快照。 */
    getOptions(): ExportedConfig;
    /** 清空模拟与雨层，保留配置和背景。 */
    reset(): void;
    /** 恢复出厂参数，保留宿主尺寸与背景。 */
    resetOptions(): void;
    /** 释放实例资源，宿主提供的画布与视频仍归宿主管理。 */
    destroy(): void;
    update(time: FrameTime): void;
    render(time: FrameTime, refreshFilm?: boolean): void;
    private runBeforeRender;
}
