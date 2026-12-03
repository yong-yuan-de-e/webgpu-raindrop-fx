import { div, mul, plus, vec2, type Vec2 } from './random.ts'
import { valueNoise } from './motion.ts'
import type { CollisionGrid, RaindropSimulator } from './simulator.ts'
import type { FrameTime, RaindropOptions } from '../types.ts'

// 低于收尾阈值时，剩余质量全部并入目标。
export const MERGE_MIN_MASS = 4

export class RainDrop {
  pos: Vec2
  density: number
  velocity: Vec2
  spread: Vec2
  destroied: boolean
  grid: CollisionGrid | undefined
  gridIdx: number | undefined
  contact = { x: 0, y: 0, order: 0 }
  _mass: number
  _size: Vec2
  simulator: RaindropSimulator
  seed = Math.random() * 1000
  seedLat = Math.random() * 1000
  slide = 0
  travel = 0
  rearFilmX = 0
  rearFilmY = 0
  // 湿痕方向使用世界坐标。
  filmContactX = 0
  filmContactY = 0
  filmSupport = 0

  constructor(simulator: RaindropSimulator, pos: Vec2, size: number, density: number = 1) {
    this.pos = pos
    this.density = density
    this.velocity = vec2(0, 0)
    this.spread = vec2(simulator.options.initialSpread)
    this.destroied = false
    this.grid = undefined
    this.gridIdx = undefined
    this._mass = 0
    this._size = vec2(0, 0)
    this.simulator = simulator
    this.mass = (size * density) ** 2
  }

  // 写入质量时同步更新两个半轴，保持密度和当前形变。
  get mass(): number { return this._mass }

  set mass(value: number) {
    this._mass = value
    const sqrtMass = Math.sqrt(value) / this.density
    this._size.x = (this.spread.x + 1) * sqrtMass
    this._size.y = (this.spread.y + 1) * sqrtMass
  }

  get size(): Vec2 { return this._size }

  get options(): RaindropOptions { return this.simulator.options }

  updateRaindrop(time: FrameTime): void {
    // 世界坐标 y 轴向上。
    const o = this.options
    // 小滴质量越接近零，蒸发加速越强。
    const boost = o.smallDropMass > 0 && o.smallDropEvaporateBoost > 0
      ? 1 + o.smallDropEvaporateBoost * (1 - Math.min(1, this.mass / o.smallDropMass)) ** 2
      : 1
    this.mass = Math.max(0, this.mass - o.evaporate * boost * time.dt)
    if (this.mass <= 0) { this.destroied = true; return }
    const g = o.gravity
    const width = Math.sqrt(this.mass) / this.density
    const angle = Math.max(0, Math.cos(o.thetaRec * Math.PI / 180) - Math.cos(o.thetaAdv * Math.PI / 180))
    const tension = o.surfaceTension * angle * width / this.mass
    // 高速运动时细分时间步，避免跨过空间钉扎区。
    const steps = Math.min(8, Math.max(1, Math.ceil(Math.abs(this.velocity.y) * time.dt * o.pinFrequency * 2)))
    const dt = time.dt / steps
    for (let i = 0; i < steps; i++) {
      const pin = o.pinAcceleration * valueNoise(this.pos.x * o.pinFrequency, -this.pos.y * o.pinFrequency + this.seed)
      const net = g * (1 - o.staticFriction) - tension - pin
      const t = Math.max(0, Math.min(1, (net + o.releaseWidth) / (2 * Math.max(1, o.releaseWidth))))
      const slide = t * t * (3 - 2 * t)
      this.slide = slide
      const relax = (1 - slide) * 40
      this.velocity.y = (this.velocity.y - dt * (slide * g * (1 - o.kineticFriction) + relax * o.creepSpeed)) / (1 + dt * relax)
      const lat = (valueNoise(this.pos.x * 0.05, -this.pos.y * 0.05 + this.seedLat) - 0.5) * o.lateralAcceleration
      this.velocity.x = (this.velocity.x + lat * (0.3 + 0.7 * slide) * dt) / (1 + 3 * dt)
      this.pos.x += this.velocity.x * dt
      this.pos.y += this.velocity.y * dt
      this.travel += Math.hypot(this.velocity.x, this.velocity.y) * dt
    }

    const spreadByVelocity = this.simulator.options.velocitySpread * 2
      * Math.atan(Math.abs(this.velocity.y * 0.005)) / Math.PI
    this.spread.y = Math.max(this.spread.y, spreadByVelocity)
    // 按经过的模拟时间衰减形变。
    this.spread.x *= Math.pow(this.simulator.options.shrinkRate, time.dt)
    this.spread.y *= Math.pow(this.simulator.options.shrinkRate, time.dt)
    this.mass = this.mass // 同步形变后的尺寸，避免滞后一帧
    this.updateRearFilm(time.dt)
  }

  private updateRearFilm(dt: number): void {
    if (!(this.options.rearFilmStrength > 0)) {
      this.rearFilmX = this.rearFilmY = 0
      return
    }
    if (dt <= 0) return
    const speed = Math.hypot(this.velocity.x, this.velocity.y)
    const t = Math.min(1, Math.max(0, (speed - 3) / 41))
    const target = t * t * (3 - 2 * t) * (0.55 + 0.45 * this.slide)
    const current = Math.hypot(this.rearFilmX, this.rearFilmY)
    // 减速后逐渐收圆，保留短时湿尾。
    const response = 1 - Math.exp(-dt / (target > current ? 0.037 : 0.15))
    const scale = -target / Math.max(speed, 1e-6)
    this.rearFilmX += (this.velocity.x * scale - this.rearFilmX) * response
    this.rearFilmY += (this.velocity.y * scale - this.rearFilmY) * response
    if (target === 0 && Math.hypot(this.rearFilmX, this.rearFilmY) < 0.002) this.rearFilmX = this.rearFilmY = 0
  }

  merge(target: RainDrop): void {
    const momentum = plus(mul(this.velocity, this.mass), mul(target.velocity, target.mass))
    this.mass += target.mass
    this.velocity = div(momentum, this.mass)
  }

  // 接触期间逐步转移质量，并将相应动量传给目标。
  drainTo(target: RainDrop, rate: number, dt: number, minMass: number = MERGE_MIN_MASS): void {
    if (rate <= 0) return
    const dm = this._mass * (1 - Math.exp(-rate * dt))
    if (dm > 0) {
      const newMass = target.mass + dm
      target.velocity = div(plus(mul(target.velocity, target.mass), mul(this.velocity, dm)), newMass)
      target.mass = newMass
      this.mass = this._mass - dm
    }
    if (this._mass < minMass) {
      target.merge(this)
      this.destroied = true
    }
  }
}
