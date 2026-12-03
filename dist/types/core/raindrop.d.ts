import { type Vec2 } from './random.js';
import type { CollisionGrid, RaindropSimulator } from './simulator.js';
import type { FrameTime, RaindropOptions } from '../types.js';
export declare const MERGE_MIN_MASS = 4;
export declare class RainDrop {
    pos: Vec2;
    density: number;
    velocity: Vec2;
    spread: Vec2;
    destroied: boolean;
    grid: CollisionGrid | undefined;
    gridIdx: number | undefined;
    contact: {
        x: number;
        y: number;
        order: number;
    };
    _mass: number;
    _size: Vec2;
    simulator: RaindropSimulator;
    seed: number;
    seedLat: number;
    slide: number;
    travel: number;
    rearFilmX: number;
    rearFilmY: number;
    filmContactX: number;
    filmContactY: number;
    filmSupport: number;
    constructor(simulator: RaindropSimulator, pos: Vec2, size: number, density?: number);
    get mass(): number;
    set mass(value: number);
    get size(): Vec2;
    get options(): RaindropOptions;
    updateRaindrop(time: FrameTime): void;
    private updateRearFilm;
    merge(target: RainDrop): void;
    drainTo(target: RainDrop, rate: number, dt: number, minMass?: number): void;
}
