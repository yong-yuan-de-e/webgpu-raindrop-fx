export declare const FILM_CELL_SIZE = 4;
export declare const FILM_STEP_SECONDS = 0.06;
import type { WATER_FILM_DEFAULTS } from '../settings.js';
export { WATER_FILM_DEFAULTS } from '../settings.js';
export type WaterFilmOptions = typeof WATER_FILM_DEFAULTS;
/** 网格原点固定在玻璃左上角。每格存质量，渲染时才转换为厚度。 */
export declare class WaterFilm {
    width: number;
    height: number;
    columns: number;
    rows: number;
    revision: number;
    surfaceRevision: number;
    private mass;
    private next;
    private poolAge;
    private beadAfter;
    private shelter;
    private elapsed;
    private active;
    private nextActive;
    private candidates;
    private candidateCount;
    private downFactor;
    private neighbors;
    private pixels;
    private dirtyPixels;
    private encodedRevision;
    readonly totals: {
        deposited: number;
        absorbed: number;
        evaporated: number;
        condensed: number;
        drained: number;
        beaded: number;
        drops: number;
    };
    get wet(): boolean;
    get totalMass(): number;
    resize(width: number, height: number): void;
    private stamp;
    /** 把给定质量分摊到扫过的连续路径。画布外的份额退给调用方。 */
    depositTrail(x0: number, y0: number, x1: number, y1: number, halfWidth: number, mass: number): number;
    /** 沿运动前缘吸收经过的薄水，每格在一次扫过中只结算一次。 */
    absorbTrail(x0: number, y0: number, x1: number, y1: number, radius: number, fraction: number): number;
    private forward;
    /** 标记本步贴近滴身的湿格，并返回接触区的加权平均厚度。 */
    shelterNear(x: number, y: number, radius: number, strength: number): number;
    step(dt: number, options: WaterFilmOptions, emitDrop: (x: number, y: number, mass: number) => boolean): void;
    private formDrops;
    /** R8 只给着色器读取，水量和蒸发一直在浮点网格里计算。 */
    encodedThickness(): Uint8Array<ArrayBuffer>;
}
