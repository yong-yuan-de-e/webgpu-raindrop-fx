export interface Vec2 {
    x: number;
    y: number;
    clone(): Vec2;
}
export interface Rect {
    min: Vec2;
    size: Vec2;
    readonly xMin: number;
    readonly yMin: number;
    readonly xMax: number;
    readonly yMax: number;
}
export declare function randomJittered(option: {
    base: number;
    jitter: number;
} | {
    base: [number, number];
    jitter: [number, number];
}): number | Vec2;
export declare function vec2(x?: number, y?: number): Vec2;
export declare function plus(a: Vec2, b: Vec2): Vec2;
export declare function mul(a: Vec2, value: number | Vec2): Vec2;
export declare function div(a: Vec2, value: number): Vec2;
export declare function distanceSquared(a: Vec2, b: Vec2): number;
export declare function rect(width: number, height: number): Rect;
export declare function randomInRect(bounds: Rect): Vec2;
export declare function random(): number;
export declare function randomRange(min: number, max: number): number;
