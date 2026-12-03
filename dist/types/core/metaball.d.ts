import type { RainDrop } from './raindrop.js';
import type { RaindropOptions } from '../types.js';
import { METABALL_DEFAULTS } from '../settings.js';
export { METABALL_DEFAULTS } from '../settings.js';
export type MetaballOptions = typeof METABALL_DEFAULTS;
/** 把模拟尺寸换成 SDF 椭圆半轴。轮廓阈值随后由渲染与碰撞分别使用。 */
export declare function writeMetaballAxes(drop: RainDrop, options: MetaballOptions, axes: {
    x: number;
    y: number;
}, speed?: number): void;
/** CPU 分桶 + CSR 索引；无固定每格容量，不会密集时静默丢滴。 */
export declare class MetaballRenderer {
    pipeline: GPURenderPipeline;
    private stampRamp?;
    private stampField?;
    private stampGroup?;
    private resolvePipeline;
    uniform: GPUBuffer;
    device: GPUDevice;
    sampler: GPUSampler;
    dataBuffer: GPUBuffer;
    tileBuffer: GPUBuffer;
    indexBuffer: GPUBuffer;
    group?: GPUBindGroup;
    data: Float32Array<ArrayBuffer>;
    bounds: Int32Array<ArrayBuffer>;
    counts: Uint32Array<ArrayBuffer>;
    offsets: Uint32Array<ArrayBuffer>;
    cursor: Uint32Array<ArrayBuffer>;
    indices: Uint32Array<ArrayBuffer>;
    uniforms: Float32Array<ArrayBuffer>;
    stats: {
        drops: number;
        references: number;
        maxPerTile: number;
        activeTiles: number;
    };
    constructor(device: GPUDevice, code: string, sampler: GPUSampler);
    storage(size: number): GPUBuffer;
    draw(encoder: GPUCommandEncoder, target: GPUTexture, drops: RainDrop[], width: number, height: number, o: RaindropOptions): void;
    destroy(): void;
}
