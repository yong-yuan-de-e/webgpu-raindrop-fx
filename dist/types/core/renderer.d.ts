import { BlurRenderer, type TextureTarget } from './blur.js';
import { type BackgroundCompositionFrame } from '../background/background-compositor.js';
import { MetaballRenderer, type MetaballOptions } from './metaball.js';
import { type WaterFilm } from './water-film.js';
import type { RainDrop } from './raindrop.js';
import type { FrameTime, RaindropOptions } from '../types.js';
export interface RenderOptions extends MetaballOptions {
    /** 透明模式只输出水珠与雾气，不铺底。 */
    transparentBackground: boolean;
    backgroundBlurSteps: number;
    backgroundWrapMode: 'clamp' | 'repeat' | 'mirror';
    mist: boolean;
    mistColor: [number, number, number, number];
    mistTime: number;
    mistBlurStep: number;
    dropletsPerSeconds: number;
    dropletSize: [number, number];
    /** 微滴可见寿命（模拟秒，0=关闭衰减）：饱和微滴衰减到 smoothRaindrop[0] 可见下阈的时间。 */
    dropletEvaporateTime: number;
    waterFilmOpacity: number;
    waterFilmFadeThreshold: number;
    smoothRaindrop: [number, number];
    refractBase: number;
    refractScale: number;
    raindropLightPos: [number, number, number, number];
    raindropDiffuseLight: [number, number, number];
    /** metaball 模式擦除带（微滴层+雾气层共用）：低阈=实心体 alpha 下沿。 */
    metaballEraserSize: [number, number];
    flatBackgroundStrength: number;
    virtualEnvironmentScale: number;
    /** 微色散强度——R/B 通道折射偏移的相对增减比例（0=关闭）。 */
    chromaticAberration: number;
}
export { RENDER_DEFAULTS } from '../settings.js';
export declare function dropletRetention(lifeTime: number, visibleLow: number, dt: number): number;
export interface RenderTarget extends TextureTarget {
    format: GPUTextureFormat;
}
export declare class RaindropRenderer {
    blitBuffers: GPUBuffer[];
    blitCursor: number;
    metaball: MetaballRenderer;
    canvas: HTMLCanvasElement;
    options: RaindropOptions;
    width: number;
    height: number;
    /** 设备丢失回调：由门面接到实例级 onError；不派发全局事件。 */
    onDeviceLost?: (message: string) => void;
    backgroundDirty: boolean;
    backgroundBlurKey: string;
    wrapModeKey: string;
    device: GPUDevice;
    context: GPUCanvasContext;
    format: GPUTextureFormat;
    clampSampler: GPUSampler;
    backgroundSampler: GPUSampler;
    blitPipeline: GPURenderPipeline;
    mistAccumulatePipeline: GPURenderPipeline;
    dropletPipeline: GPURenderPipeline;
    erasePipeline: GPURenderPipeline;
    eraseMistPipeline: GPURenderPipeline;
    envBakePipeline: GPURenderPipeline;
    mergedComposePipeline: GPURenderPipeline;
    waterFilmPipeline: GPURenderPipeline;
    blurRenderer: BlurRenderer;
    quadBuffer: GPUBuffer;
    dropletUniformBuffer: GPUBuffer;
    eraseUniformBuffer: GPUBuffer;
    mistEraseUniformBuffer: GPUBuffer;
    composeUniformBuffer: GPUBuffer;
    envBakeUniformBuffer: GPUBuffer;
    defaultTexture: TextureTarget;
    private microdropStamp;
    originalBackground: TextureTarget;
    private backgroundCompositor;
    private backgroundCompositorLoading;
    private compositionActive;
    private compositionGeneration;
    background: RenderTarget;
    raindropComposeTex: RenderTarget;
    private waterFilmThickness?;
    private waterFilmSurface?;
    private waterFilmSurfaceTexture?;
    private waterFilmBakeGroup?;
    private waterFilmSource?;
    private waterFilmRevision;
    private waterFilmSurfaceRevision;
    dropletTexture: RenderTarget;
    mistTexture: RenderTarget;
    blurryBackground: RenderTarget;
    mistBackground: RenderTarget;
    envTexture: RenderTarget;
    envBakeKey: string;
    constructor(options: RaindropOptions);
    loadAssets(): Promise<void>;
    createPipelines(): Promise<void>;
    createBuffers(): void;
    uniformBuffer(label: string, size: number): GPUBuffer;
    createDefaultTexture(): void;
    private loadMicrodropStamp;
    createSizedTargets(): void;
    reloadBackground(): Promise<void>;
    /** 首次使用动态合成时再分配 GPU 资源。 */
    initializeBackgroundComposition(): Promise<void>;
    setBackgroundComposition(frame: BackgroundCompositionFrame): void;
    /** 动态背景入口：同尺寸复用纹理，仅新背景帧触发裁切/模糊。 */
    setBackgroundFrame(source: HTMLCanvasElement | HTMLVideoElement): void;
    /** 解码后仅允许当前换源事务提交纹理。 */
    setBackground(source: string | Blob, isCurrent?: () => boolean, signal?: AbortSignal): Promise<void>;
    resize(width?: number, height?: number): void;
    resizeToDisplaySize(): boolean;
    createBackgroundSampler(): void;
    blitUniform(color?: number[], uvRect?: number[]): GPUBuffer;
    encodeBlit(encoder: GPUCommandEncoder, input: TextureTarget, output: TextureTarget, color?: number[], uvRect?: number[]): void;
    coverUVRect(): number[];
    blurBackground(encoder: GPUCommandEncoder): void;
    bakeEnvironment(encoder: GPUCommandEncoder): void;
    drawDroplet(encoder: GPUCommandEncoder, time: FrameTime): void;
    drawMist(encoder: GPUCommandEncoder, dt: number): void;
    drawRaindrops(encoder: GPUCommandEncoder, raindrops: RainDrop[], dt: number): void;
    erase(encoder: GPUCommandEncoder, output: RenderTarget, pipeline: GPURenderPipeline, uniforms: GPUBuffer): void;
    drawBackgroundAndCompose(encoder: GPUCommandEncoder): void;
    private bakeWaterFilm;
    render(raindrops: RainDrop[], time: FrameTime, film?: WaterFilm, refreshFilm?: boolean): void;
    clearPersistent(): void;
    destroy(): void;
}
