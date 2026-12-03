/** 纯数值契约：由外壳解析主题/CSS，GPU 层不读取 DOM 或主题 store。 */
export type Triple = [number, number, number];
export interface BackgroundParameters {
    viewport: [number, number];
    base: Triple;
    warm: Triple;
    sand: Triple;
    twilight: Triple;
    angle: number;
    opacity: number;
}
/** 供主项目已有 CSS 颜色解析器复用：输入 encoded sRGB，而非线性 RGB。 */
export declare function srgbToOklab(rgb: Triple): Triple;
export declare const BACKGROUND_UNIFORM_BYTES = 112;
export declare function coverRect(viewWidth: number, viewHeight: number, sourceWidth: number, sourceHeight: number): [number, number, number, number];
export declare function backgroundSize(width: number, height: number, cap?: number): [number, number];
export declare function packBackgroundUniforms(p: BackgroundParameters, videoSize: [number, number] | null): Float32Array;
