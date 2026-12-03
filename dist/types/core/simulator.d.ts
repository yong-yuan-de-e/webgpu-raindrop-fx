import { Spawner } from './spawner.js';
import { WaterFilm } from './water-film.js';
import type { RainDrop } from './raindrop.js';
import type { FrameTime, RaindropOptions } from '../types.js';
export declare class CollisionGrid extends Array<RainDrop> {
    add(raindrop: RainDrop): void;
    delete(raindrop: RainDrop): void;
}
export declare class RaindropSimulator {
    options: RaindropOptions;
    spawner: Spawner;
    raindrops: RainDrop[];
    grid: CollisionGrid[];
    readonly waterFilm: WaterFilm;
    readonly dropWater: {
        rainfall: number;
        evaporated: number;
        drained: number;
    };
    private pendingFilmTime;
    constructor(options: RaindropOptions);
    get gridSize(): number;
    resize(): void;
    gridAt(gridX: number, gridY: number): CollisionGrid | undefined;
    gridAtWorldPos(x: number, y: number): CollisionGrid | undefined;
    worldToGrid(x: number, y: number): [number, number];
    add(raindrop: RainDrop): void;
    update(time: FrameTime): void;
    raindropUpdate(time: FrameTime): void;
    exchangeWaterFilm(drop: RainDrop, previousX: number, previousY: number, axes?: {
        x: number;
        y: number;
    }): void;
    /** 先用后缘接触区标记保湿，再推进蒸发、流动和成滴。 */
    advanceWaterFilm(dt: number): void;
    collisionUpdate(dt: number): void;
}
