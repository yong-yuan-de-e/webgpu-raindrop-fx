import { Spawner } from './spawner.ts'
import { writeMetaballAxes } from './metaball.ts'
import { vec2 } from './random.ts'
import { FILM_STEP_SECONDS, WaterFilm } from './water-film.ts'
import type { RainDrop } from './raindrop.ts'
import type { FrameTime, RaindropOptions } from '../types.ts'

function contactOverlaps(first: RainDrop, second: RainDrop): boolean {
  const a = first.contact
  const b = second.contact
  const dx = Math.abs(first.pos.x - second.pos.x)
  const dy = Math.abs(first.pos.y - second.pos.y)
  const spanX = a.x + b.x
  const spanY = a.y + b.y
  if (dx >= spanX || dy >= spanY) return false
  if ((dx / spanX) ** 2 + (dy / spanY) ** 2 < 1) return true
  if (a.x * b.y === a.y * b.x) return false

  // 等比例椭圆可直接相加半轴，其余情况进一步求接触。
  const dxSquared = dx * dx
  const dySquared = dy * dy
  const axSquared = a.x * a.x
  const aySquared = a.y * a.y
  const bxSquared = b.x * b.x
  const bySquared = b.y * b.y
  const separation = (t: number) => {
    const inverse = 1 - t
    return t * inverse * (dxSquared / (inverse * axSquared + t * bxSquared)
      + dySquared / (inverse * aySquared + t * bySquared))
  }
  let lo = 0
  let hi = 1
  for (let i = 0; i < 16; i += 1) {
    const left = (2 * lo + hi) / 3
    const right = (lo + 2 * hi) / 3
    const leftValue = separation(left)
    const rightValue = separation(right)
    if (leftValue >= 1 || rightValue >= 1) return false
    if (leftValue < rightValue) lo = left
    else hi = right
  }
  return separation((lo + hi) / 2) < 1
}

export class CollisionGrid extends Array<RainDrop> {
  add(raindrop: RainDrop): void {
    const length = super.push(raindrop)
    raindrop.gridIdx = length - 1
    raindrop.grid = this
  }

  delete(raindrop: RainDrop): void {
    const index = raindrop.gridIdx!
    // 交换删除后同步末位雨滴的网格下标。
    this[index] = this[this.length - 1]
    this[index].gridIdx = index
    this.length -= 1
    raindrop.gridIdx = -1
    raindrop.grid = undefined
  }
}

export class RaindropSimulator {
  options: RaindropOptions
  spawner: Spawner
  raindrops: RainDrop[]
  grid: CollisionGrid[]
  readonly waterFilm = new WaterFilm()
  readonly dropWater = { rainfall: 0, evaporated: 0, drained: 0 }
  private pendingFilmTime = 0

  constructor(options: RaindropOptions) {
    this.options = Object.assign(options, { surfaceTension: options.surfaceTension ?? 35000, thetaAdv: options.thetaAdv ?? 110, thetaRec: options.thetaRec ?? 70, staticFriction: options.staticFriction ?? 0.45, kineticFriction: options.kineticFriction ?? 0.1, pinAcceleration: options.pinAcceleration ?? 1050, pinFrequency: options.pinFrequency ?? 0.07, releaseWidth: options.releaseWidth ?? 260, creepSpeed: options.creepSpeed ?? 6, lateralAcceleration: options.lateralAcceleration ?? 15 })
    this.spawner = new Spawner(this)
    this.raindrops = []
    this.grid = []
    this.resize()
  }

  get gridSize(): number { return this.options.spawnSize[1] * 0.3 }

  resize(): void {
    const { x: width, y: height } = this.options.viewport.size
    const shiftY = height - this.waterFilm.height
    this.waterFilm.resize(width, height)
    // 玻璃以左上角为原点，缩放时补偿世界 y 坐标。
    const columns = Math.ceil(width / this.gridSize)
    const rows = Math.ceil(height / this.gridSize)
    this.grid = Array.from({ length: columns * rows }, () => new CollisionGrid())
    for (const drop of this.raindrops) {
      drop.pos.y += shiftY
      drop.grid = undefined
      drop.gridIdx = undefined
      if (!drop.destroied) this.gridAtWorldPos(drop.pos.x, drop.pos.y)?.add(drop)
    }
  }

  gridAt(gridX: number, gridY: number): CollisionGrid | undefined {
    if (gridX < 0 || gridY < 0 || gridX >= Math.ceil(this.options.viewport.size.x / this.gridSize) || gridY >= Math.ceil(this.options.viewport.size.y / this.gridSize)) return undefined
    const gridWidth = Math.ceil(
      (this.options.viewport.xMax - this.options.viewport.xMin) / this.gridSize,
    )
    const index = gridY * gridWidth + gridX
    if (index >= this.grid.length) return undefined
    return this.grid[index]
  }

  gridAtWorldPos(x: number, y: number): CollisionGrid | undefined {
    return this.gridAt(...this.worldToGrid(x, y))
  }

  worldToGrid(x: number, y: number): [number, number] {
    return [Math.floor(x / this.gridSize), Math.floor(y / this.gridSize)]
  }

  add(raindrop: RainDrop): void {
    this.raindrops.push(raindrop)
    const grid = this.gridAtWorldPos(raindrop.pos.x, raindrop.pos.y)
    if (grid) grid.add(raindrop)
  }

  update(time: FrameTime): void {
    if (this.raindrops.length < this.options.spawnLimit) {
      for (const newDrop of this.spawner.update(time.dt).trySpawn()) {
        if (this.raindrops.length >= this.options.spawnLimit) break
        this.raindrops.push(newDrop)
        this.dropWater.rainfall += newDrop.mass
      }
    }

    this.raindropUpdate(time)
    this.collisionUpdate(time.dt)

    // 延迟清扫，以免移动或碰撞中途改变迭代下标。
    for (let index = 0; index < this.raindrops.length; index += 1) {
      if (this.raindrops[index].destroied) {
        this.raindrops[index].grid?.delete(this.raindrops[index])
        this.raindrops[index] = this.raindrops[this.raindrops.length - 1]
        this.raindrops.length -= 1
        index -= 1
      }
    }
    this.pendingFilmTime += time.dt
    while (this.pendingFilmTime + 1e-9 >= FILM_STEP_SECONDS) {
      this.pendingFilmTime = Math.max(0, this.pendingFilmTime - FILM_STEP_SECONDS)
      this.advanceWaterFilm(FILM_STEP_SECONDS)
    }
  }

  raindropUpdate(time: FrameTime): void {
    const axes = { x: 0, y: 0 }
    for (const raindrop of this.raindrops) {
      if (raindrop.destroied) continue
      // 按实际扫过的路径结算滴膜质量交换。
      const previousX = raindrop.pos.x
      const previousY = raindrop.pos.y
      const before = raindrop.mass
      raindrop.updateRaindrop(time)
      this.dropWater.evaporated += Math.max(0, before - raindrop.mass)
      if (!raindrop.destroied && time.dt > 0) this.exchangeWaterFilm(raindrop, previousX, previousY, axes)
      if (!raindrop.destroied && raindrop.pos.y < -100) {
        this.dropWater.drained += raindrop.mass
        raindrop.destroied = true
      }
      if (raindrop.destroied) continue

      const [gridX, gridY] = this.worldToGrid(raindrop.pos.x, raindrop.pos.y)
      const grid = this.gridAt(gridX, gridY)
      if (grid !== raindrop.grid) {
        raindrop.grid?.delete(raindrop)
        grid?.add(raindrop)
        raindrop.grid = grid
      }
    }
  }

  exchangeWaterFilm(drop: RainDrop, previousX: number, previousY: number, axes = { x: 0, y: 0 }): void {
    const options = this.options
    const film = this.waterFilm
    if (options.waterFilmDeposit <= 0 && (!film.wet || options.waterFilmPickup <= 0)) return
    const dx = drop.pos.x - previousX
    const dy = previousY - drop.pos.y
    const travel = Math.hypot(dx, dy)
    if (travel < 0.02) return
    const ux = dx / travel
    const uy = dy / travel
    writeMetaballAxes(drop, options, axes)
    const contour = Math.max(0, options.surfaceThreshold - 0.5)
    const rx = axes.x + contour
    const ry = axes.y + contour
    const reach = 1 / Math.hypot(ux / rx, uy / ry)
    const halfWidth = Math.hypot(uy * rx, ux * ry)
    const y0 = film.height - previousY
    const y1 = film.height - drop.pos.y

    const front = 0.55 * reach
    const pickup = options.waterFilmPickup * (1 - Math.exp(-travel / Math.max(1, reach)))
    const absorbed = film.absorbTrail(previousX + ux * front, y0 + uy * front,
      drop.pos.x + ux * front, y1 + uy * front, halfWidth * 0.58, pickup)
    const rear = 0.85 * reach
    const budget = drop.mass * -Math.expm1(-Math.max(0, options.waterFilmDeposit) * travel)
    const deposited = film.depositTrail(previousX - ux * rear, y0 - uy * rear,
      drop.pos.x - ux * rear, y1 - uy * rear, halfWidth * 0.63, budget)
    if (deposited > 0 && Math.hypot(drop.velocity.x, drop.velocity.y) >= 3) {
      drop.filmContactX = -ux
      drop.filmContactY = uy
    }
    if (absorbed > 0 || deposited > 0) drop.mass += absorbed - deposited
  }

  /** 先用后缘接触区标记保湿，再推进蒸发、流动和成滴。 */
  advanceWaterFilm(dt: number): void {
    if (dt <= 0) return
    const axes = { x: 0, y: 0 }
    const options = this.options
    const contour = Math.max(0, options.surfaceThreshold - 0.5)
    const retention = Math.max(0, Math.min(0.9, options.waterFilmRearRetention))
    const response = -Math.expm1(-dt / 0.18)
    for (const drop of this.raindrops) {
      const { filmContactX: x, filmContactY: y } = drop
      if (drop.destroied || (x === 0 && y === 0)) continue
      let target = 0
      if (retention > 0 && this.waterFilm.wet) {
        writeMetaballAxes(drop, options, axes)
        const reach = 1 / Math.hypot(x / (axes.x + contour), y / (axes.y + contour))
        const radius = Math.max(6, Math.min(32, reach * 0.7))
        const thickness = this.waterFilm.shelterNear(drop.pos.x + x * 0.95 * reach,
          this.waterFilm.height - drop.pos.y - y * 0.95 * reach, radius, retention)
        const wet = Math.min(1, Math.max(0, (thickness - 0.012) / 0.14))
        target = retention * wet * wet * (3 - 2 * wet)
      }
      drop.filmSupport += (target - drop.filmSupport) * response
      if (target === 0 && drop.filmSupport < 0.002) drop.filmSupport = 0
    }
    this.waterFilm.step(dt, options, (x, screenY, mass) => {
      if (this.raindrops.length >= options.spawnLimit) return false
      const y = this.waterFilm.height - screenY
      for (const drop of this.raindrops) {
        if (drop.destroied) continue
        const dx = Math.abs(x - drop.pos.x)
        const dy = Math.abs(y - drop.pos.y)
        if (dx > drop.size.x * 0.2 + 4 || dy > drop.size.y * 0.35 + 4) continue
        writeMetaballAxes(drop, options, axes)
        if ((dx / (axes.x + contour + 2)) ** 2 + (dy / (axes.y + contour + 2)) ** 2 < 1) return false
      }
      this.add(this.spawner.spawn(vec2(x, y), Math.sqrt(mass)))
      return true
    })
  }

  collisionUpdate(dt: number): void {
    const options = this.options
    if (dt <= 0 || options.mergeRate <= 0 || options.colliderSize <= 0) return
    let maxX = 0
    let maxY = 0
    // 两滴间的融合桥最多延伸半个融合半径。
    const contourOffset = options.surfaceThreshold - 0.5 + Math.max(0, options.fusionRadius) / 4
    for (const [order, drop] of this.raindrops.entries()) {
      if (drop.destroied) continue
      const contact = drop.contact
      contact.order = order
      writeMetaballAxes(drop, options, contact)
      contact.x = Math.max(0, contact.x + contourOffset) * options.colliderSize
      contact.y = Math.max(0, contact.y + contourOffset) * options.colliderSize
      maxX = Math.max(maxX, contact.x)
      maxY = Math.max(maxY, contact.y)
    }

    const cell = this.gridSize
    const cols = Math.ceil(options.viewport.size.x / cell)
    const rows = Math.ceil(options.viewport.size.y / cell)
    for (const drop of this.raindrops) {
      if (drop.destroied || drop.contact.x <= 0 || drop.contact.y <= 0) continue
      const reachX = drop.contact.x + maxX
      const reachY = drop.contact.y + maxY
      const x0 = Math.max(0, Math.floor((drop.pos.x - reachX) / cell))
      const x1 = Math.min(cols - 1, Math.floor((drop.pos.x + reachX) / cell))
      const y0 = Math.max(0, Math.floor((drop.pos.y - reachY) / cell))
      const y1 = Math.min(rows - 1, Math.floor((drop.pos.y + reachY) / cell))
      for (let y = y0; y <= y1 && !drop.destroied; y += 1) {
        for (let x = x0; x <= x1 && !drop.destroied; x += 1) {
          const grid = this.grid[y * cols + x]
          if (!grid) continue
          for (const other of grid) {
            if (other.destroied || other === drop || other.contact.x <= 0 || other.contact.y <= 0) continue
            // 每对每步只结算一次，未登记的边缘雨滴仍可查询邻格。
            if (drop.grid && other.contact.order <= drop.contact.order) continue
            if (!contactOverlaps(drop, other)) continue

            const dropReceives = drop.mass > other.mass
              || (drop.mass === other.mass && drop.seed >= other.seed)
            if (dropReceives) other.drainTo(drop, options.mergeRate, dt)
            else drop.drainTo(other, options.mergeRate, dt)
            if (drop.destroied) break
          }
        }
      }
    }
  }
}
