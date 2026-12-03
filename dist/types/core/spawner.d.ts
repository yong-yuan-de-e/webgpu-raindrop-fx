import { type Rect, type Vec2 } from './random.js';
import { RainDrop } from './raindrop.js';
import type { RaindropSimulator } from './simulator.js';
export declare class Spawner {
    currentTime: number;
    nextSpawn: number;
    simulator: RaindropSimulator;
    constructor(simulator: RaindropSimulator);
    get interval(): [number, number];
    get size(): [number, number];
    get spawnRect(): Rect;
    update(dt: number): this;
    trySpawn(): Generator<RainDrop>;
    spawn(pos: Vec2, size: number, density?: number): RainDrop;
}
