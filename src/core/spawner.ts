import { randomInRect, randomRange, type Rect, type Vec2 } from './random.ts'
import { RainDrop } from './raindrop.ts'
import type { RaindropSimulator } from './simulator.ts'

export class Spawner {
  currentTime: number
  nextSpawn: number
  simulator: RaindropSimulator

  constructor(simulator: RaindropSimulator) {
    this.currentTime = 0
    // 以模拟时间累计生成间隔。
    this.nextSpawn = 0
    this.simulator = simulator
  }

  get interval(): [number, number] { return this.simulator.options.spawnInterval }
  get size(): [number, number] { return this.simulator.options.spawnSize }
  get spawnRect(): Rect { return this.simulator.options.viewport }

  update(dt: number): this {
    this.currentTime += dt
    return this
  }

  *trySpawn(): Generator<RainDrop> {
    while (this.currentTime >= this.nextSpawn) {
      const [lo, hi] = this.size
      // 旧配置按均匀尺寸分布的 E[size²] 换算平均质量。
      const mean = Math.max(1, this.simulator.options.averageMass ?? (lo*lo + lo*hi + hi*hi)/3)
      const variation = Math.max(0, Math.min(0.95, this.simulator.options.massVariation ?? 0.4))
      const mass = mean * randomRange(1-variation, 1+variation)
      const size = Math.sqrt(mass)
      const pos = randomInRect(this.spawnRect)
      this.nextSpawn += randomRange(...this.interval)
      yield new RainDrop(this.simulator, pos, size)
    }
  }

  spawn(pos: Vec2, size: number, density: number = 1): RainDrop {
    return new RainDrop(this.simulator, pos, size, density)
  }
}
