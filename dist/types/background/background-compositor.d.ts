import type { TextureTarget } from '../core/blur.js';
import { type BackgroundParameters } from './background-parameters.js';
export interface BackgroundVideoFrame {
    source: HTMLVideoElement | HTMLCanvasElement;
    width: number;
    height: number;
    revision: number;
}
export interface BackgroundCompositionFrame {
    parameters: BackgroundParameters;
    video: BackgroundVideoFrame | null;
}
/** 单独拥有合成资源；共享 renderer.device，绝不销毁设备或页面视频。 */
export declare class BackgroundCompositor {
    output: TextureTarget | null;
    private videoTexture;
    private readonly uniforms;
    private readonly sampler;
    private bindGroup;
    private previousSource;
    private previousRevision;
    private dirty;
    private destroyed;
    private readonly device;
    private readonly pipeline;
    private constructor();
    static create(device: GPUDevice, code: string): Promise<BackgroundCompositor>;
    private makeVideoTexture;
    private makeBindGroup;
    update(frame: BackgroundCompositionFrame): void;
    /** 与雨滴同一 encoder：先合成背景，再裁切/模糊，最后折射。 */
    encode(encoder: GPUCommandEncoder): void;
    destroy(): void;
}
