import type { RaindropRenderer } from './renderer.js';
export interface TextureTarget {
    texture: GPUTexture;
    width: number;
    height: number;
}
export declare class BlurRenderer {
    renderer: RaindropRenderer;
    device: GPUDevice;
    steps: (TextureTarget | undefined)[];
    pipeline: GPURenderPipeline;
    constructor(renderer: RaindropRenderer, vertexModule: GPUShaderModule, fragmentModule: GPUShaderModule);
    init(texture: TextureTarget): void;
    blur(texture: TextureTarget, iteration: number | undefined, output: TextureTarget | undefined, encoder: GPUCommandEncoder): TextureTarget;
    downSample(input: TextureTarget, iteration: number, encoder: GPUCommandEncoder): void;
    upSample(iteration: number, finalOutput: TextureTarget, encoder: GPUCommandEncoder): TextureTarget;
    encodePass(encoder: GPUCommandEncoder, input: TextureTarget, output: TextureTarget): void;
    destroy(): void;
}
