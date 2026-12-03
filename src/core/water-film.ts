export const FILM_CELL_SIZE = 4
export const FILM_STEP_SECONDS = 0.06
const CELL_AREA = FILM_CELL_SIZE ** 2
const DRY_MASS = 0.0001
const POOL_TIME = 0.24
const BEAD_COOLDOWN = 0.45

import type { WATER_FILM_DEFAULTS } from '../settings.ts'
export { WATER_FILM_DEFAULTS } from '../settings.ts'

export type WaterFilmOptions = typeof WATER_FILM_DEFAULTS

/** 连续索引表保持首次加入的顺序，标记数组负责去重；容量只在 resize 时分配。 */
class FilmCells {
  readonly indices: Uint32Array
  readonly present: Uint8Array
  size = 0

  constructor(capacity: number) {
    this.indices = new Uint32Array(capacity)
    this.present = new Uint8Array(capacity)
  }

  add(index: number): void {
    if (this.present[index]) return
    this.present[index] = 1
    this.indices[this.size++] = index
  }

  clear(): void {
    for (let i = 0; i < this.size; i += 1) this.present[this.indices[i]] = 0
    this.size = 0
  }
}

/** 网格原点固定在玻璃左上角。每格存质量，渲染时才转换为厚度。 */
export class WaterFilm {
  width = 0
  height = 0
  columns = 0
  rows = 0
  revision = 0
  // 每次推进完成后发布一版膜面。留水与回吸仍即时入账。
  surfaceRevision = 0
  private mass = new Float64Array(0)
  private next = new Float64Array(0)
  private poolAge = new Float32Array(0)
  private beadAfter = new Float32Array(0)
  private shelter = new Float32Array(0)
  private elapsed = 0
  private active = new FilmCells(0)
  private nextActive = new FilmCells(0)
  private candidates = new Uint32Array(0)
  private candidateCount = 0
  private downFactor = new Float64Array(0)
  private neighbors = new Uint8Array(0) // 有效邻格的位标记：1 左，2 右，4 下。
  private pixels = new Uint8Array(0)
  private dirtyPixels = new FilmCells(0)
  private encodedRevision = -1
  readonly totals = { deposited: 0, absorbed: 0, evaporated: 0, condensed: 0, drained: 0, beaded: 0, drops: 0 }

  get wet(): boolean { return this.active.size > 0 }

  get totalMass(): number {
    let mass = 0
    for (let i = 0; i < this.active.size; i += 1) mass += this.mass[this.active.indices[i]]
    return mass
  }

  resize(width: number, height: number): void {
    this.width = width
    this.height = height
    const columns = Math.max(1, Math.ceil(width / FILM_CELL_SIZE))
    const rows = Math.max(1, Math.ceil(height / FILM_CELL_SIZE))
    if (columns === this.columns && rows === this.rows) return
    const mass = new Float64Array(columns * rows)
    const poolAge = new Float32Array(mass.length)
    const beadAfter = new Float32Array(mass.length)
    const active = new FilmCells(mass.length)
    for (let i = 0; i < this.active.size; i += 1) {
      const index = this.active.indices[i]
      const x = index % this.columns
      const y = Math.floor(index / this.columns)
      if (x < columns && y < rows) {
        const newIndex = y * columns + x
        mass[newIndex] = this.mass[index]
        poolAge[newIndex] = this.poolAge[index]
        beadAfter[newIndex] = this.beadAfter[index]
        active.add(newIndex)
      } else {
        this.totals.drained += this.mass[index]
      }
    }
    this.columns = columns
    this.rows = rows
    this.mass = mass
    this.next = new Float64Array(mass.length)
    this.poolAge = poolAge
    this.beadAfter = beadAfter
    this.shelter = new Float32Array(mass.length)
    this.active = active
    this.nextActive = new FilmCells(mass.length)
    this.candidates = new Uint32Array(mass.length)
    this.candidateCount = 0
    this.downFactor = new Float64Array(mass.length)
    this.neighbors = new Uint8Array(mass.length)
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < columns; x += 1) {
        const index = y * columns + x
        // 空间阻力不随时间变化，缓存同一双精度结果，不改变原来的流量公式。
        const pin = ((Math.imul(x ^ (y >> 1), 2654435761) ^ Math.imul(y, 1597334677)) >>> 24) / 255
        this.downFactor[index] = 0.24 + 0.76 * pin
        this.neighbors[index] = Number(x > 0) | (Number(x + 1 < columns) << 1) | (Number(y + 1 < rows) << 2)
      }
    }
    this.pixels = new Uint8Array(mass.length)
    this.dirtyPixels = new FilmCells(mass.length)
    this.encodedRevision = -1
    this.revision += 1
    this.surfaceRevision += 1
  }

  private stamp(x: number, y: number, mass: number): number {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0
    const gx = x / FILM_CELL_SIZE - 0.5
    const gy = y / FILM_CELL_SIZE - 0.5
    const x0 = Math.floor(gx)
    const y0 = Math.floor(gy)
    const fx = gx - x0
    const fy = gy - y0
    let accepted = 0
    for (let oy = 0; oy <= 1; oy += 1) {
      const row = y0 + oy
      if (row < 0 || row >= this.rows) continue
      for (let ox = 0; ox <= 1; ox += 1) {
        const col = x0 + ox
        if (col < 0 || col >= this.columns) continue
        const share = mass * (ox ? fx : 1 - fx) * (oy ? fy : 1 - fy)
        if (share <= 0) continue
        const index = row * this.columns + col
        this.mass[index] += share
        this.active.add(index)
        if (this.encodedRevision >= 0) this.dirtyPixels.add(index)
        accepted += share
      }
    }
    return accepted
  }

  /** 把给定质量分摊到扫过的连续路径。画布外的份额退给调用方。 */
  depositTrail(x0: number, y0: number, x1: number, y1: number, halfWidth: number, mass: number): number {
    if (!(mass > 0)) return 0
    const dx = x1 - x0
    const dy = y1 - y0
    const length = Math.hypot(dx, dy)
    const samples = Math.max(1, Math.ceil(length / (FILM_CELL_SIZE * 0.5)))
    const share = mass / samples
    const sideX = length > 0 ? -dy / length * halfWidth : halfWidth
    const sideY = length > 0 ? dx / length * halfWidth : 0
    const taps = Math.max(1, Math.ceil(2 * halfWidth / (FILM_CELL_SIZE * 0.65)))
    let weightSum = 0
    for (let tap = 0; tap < taps; tap += 1) {
      const u = 2 * (tap + 0.5) / taps - 1
      weightSum += (1 - u * u) ** 2
    }
    let accepted = 0
    for (let i = 0; i < samples; i += 1) {
      const t = (i + 0.5) / samples
      const x = x0 + dx * t
      const y = y0 + dy * t
      for (let tap = 0; tap < taps; tap += 1) {
        const u = 2 * (tap + 0.5) / taps - 1
        const weight = (1 - u * u) ** 2 / weightSum
        accepted += this.stamp(x + u * sideX, y + u * sideY, weight * share)
      }
    }
    if (accepted > 0) {
      this.totals.deposited += accepted
      this.revision += 1
    }
    return accepted
  }

  /** 沿运动前缘吸收经过的薄水，每格在一次扫过中只结算一次。 */
  absorbTrail(x0: number, y0: number, x1: number, y1: number, radius: number, fraction: number): number {
    if (!this.wet || !(fraction > 0)) return 0
    const dx = x1 - x0
    const dy = y1 - y0
    const lengthSquared = dx * dx + dy * dy
    const reach = radius + FILM_CELL_SIZE * 0.5
    const left = Math.max(0, Math.floor((Math.min(x0, x1) - reach) / FILM_CELL_SIZE))
    const right = Math.min(this.columns - 1, Math.floor((Math.max(x0, x1) + reach) / FILM_CELL_SIZE))
    const top = Math.max(0, Math.floor((Math.min(y0, y1) - reach) / FILM_CELL_SIZE))
    const bottom = Math.min(this.rows - 1, Math.floor((Math.max(y0, y1) + reach) / FILM_CELL_SIZE))
    let absorbed = 0
    for (let row = top; row <= bottom; row += 1) {
      for (let col = left; col <= right; col += 1) {
        const index = row * this.columns + col
        if (this.mass[index] <= 0) continue
        const x = (col + 0.5) * FILM_CELL_SIZE - x0
        const y = (row + 0.5) * FILM_CELL_SIZE - y0
        const t = Math.min(1, Math.max(0, (x * dx + y * dy) / Math.max(lengthSquared, 1e-6)))
        const weight = Math.max(0, 1 - ((x - dx * t) ** 2 + (y - dy * t) ** 2) / reach ** 2)
        const removed = this.mass[index] * Math.min(1, fraction) * weight
        this.mass[index] -= removed
        if (removed > 0 && this.encodedRevision >= 0) this.dirtyPixels.add(index)
        absorbed += removed
      }
    }
    if (absorbed > 0) {
      this.totals.absorbed += absorbed
      this.revision += 1
    }
    return absorbed
  }

  private forward(index: number, mass: number): void {
    if (mass <= 0) return
    this.next[index] += mass
    this.nextActive.add(index)
  }

  /** 标记本步贴近滴身的湿格，并返回接触区的加权平均厚度。 */
  shelterNear(x: number, y: number, radius: number, strength: number): number {
    const left = Math.max(0, Math.floor((x - radius) / FILM_CELL_SIZE))
    const right = Math.min(this.columns - 1, Math.floor((x + radius) / FILM_CELL_SIZE))
    const top = Math.max(0, Math.floor((y - radius) / FILM_CELL_SIZE))
    const bottom = Math.min(this.rows - 1, Math.floor((y + radius) / FILM_CELL_SIZE))
    let weightedMass = 0
    let weightSum = 0
    for (let row = top; row <= bottom; row += 1) {
      const dy = (row + 0.5) * FILM_CELL_SIZE - y
      for (let col = left; col <= right; col += 1) {
        const dx = (col + 0.5) * FILM_CELL_SIZE - x
        const weight = Math.max(0, 1 - (dx * dx + dy * dy) / (radius * radius)) ** 2
        if (weight === 0) continue
        const index = row * this.columns + col
        weightSum += weight
        weightedMass += this.mass[index] * weight
        if (this.mass[index] > 0) this.shelter[index] = Math.max(this.shelter[index], strength * weight)
      }
    }
    return weightedMass / (Math.max(weightSum, 1e-6) * CELL_AREA)
  }

  step(dt: number, options: WaterFilmOptions, emitDrop: (x: number, y: number, mass: number) => boolean): void {
    if (dt <= 0) return
    this.elapsed += dt
    if (!this.wet) return
    const evaporationExponent = -Math.max(0, options.waterFilmEvaporation) * dt
    const evaporation = -Math.expm1(evaporationExponent)
    const condensation = Math.max(0, options.waterFilmCondensation) * CELL_AREA * dt
    const flow = Math.max(0, options.waterFilmFlow) * dt
    for (let i = 0; i < this.active.size; i += 1) {
      const index = this.active.indices[i]
      const old = this.mass[index]
      const thickness = old / CELL_AREA
      // 贴近滴身的水与空气交换较慢。蒸发和凝结一起减缓，避免保护区凭空维持厚膜。
      const airExchange = 1 - this.shelter[index]
      this.shelter[index] = 0
      const evaporated = old * (airExchange === 1 ? evaporation : -Math.expm1(evaporationExponent * airExchange))
      // 空白玻璃不凭空刷满水。现有湿面吸收凝结水，厚膜接近饱和时停止补水。
      const condensed = condensation * airExchange * Math.min(1, thickness / 0.12) * Math.max(0, 1 - thickness / 2)
      this.totals.evaporated += evaporated
      this.totals.condensed += condensed
      const available = old - evaporated + condensed
      const mobility = thickness / (thickness + 0.18)
      const neighbors = this.neighbors[index]
      const rawDown = available * Math.min(0.42, flow * mobility ** 2 * this.downFactor[index])
      const down = rawDown > DRY_MASS ? rawDown : 0
      if (neighbors & 4) this.forward(index + this.columns, down)
      else this.totals.drained += down
      const side = Math.min(0.16, flow * 0.13 * mobility)
      const rawLeft = neighbors & 1 ? Math.min(available * side, Math.max(0, old - this.mass[index - 1]) * side) : 0
      const rawRight = neighbors & 2 ? Math.min(available * side, Math.max(0, old - this.mass[index + 1]) * side) : 0
      const left = rawLeft > DRY_MASS ? rawLeft : 0
      const right = rawRight > DRY_MASS ? rawRight : 0
      if (left > 0) this.forward(index - 1, left)
      if (right > 0) this.forward(index + 1, right)
      this.forward(index, available - down - left - right)
    }
    const oldMass = this.mass
    this.mass = this.next
    this.next = oldMass
    const oldActive = this.active
    this.active = this.nextActive
    this.nextActive = oldActive
    for (let i = 0; i < oldActive.size; i += 1) {
      const index = oldActive.indices[i]
      this.next[index] = 0
      oldActive.present[index] = 0
      if (!this.active.present[index]) this.pixels[index] = 0
    }
    oldActive.size = 0

    // 已请求过膜面时，把编码并入本来就要执行的清理循环。两次解算之间
    // 的留水、回吸只登记少量脏格，强制重画时仍能读取最新质量。
    const encode = this.encodedRevision >= 0
    if (encode) this.dirtyPixels.clear()
    const threshold = options.waterFilmDropMass
    const minimumPeak = Math.max(threshold * 0.12, CELL_AREA * 0.18)
    this.candidateCount = 0
    let retained = 0
    for (let i = 0; i < this.active.size; i += 1) {
      const index = this.active.indices[i]
      const mass = this.mass[index]
      if (mass <= 0 || (evaporation > 0 && mass <= DRY_MASS)) {
        this.totals.evaporated += mass
        this.mass[index] = 0
        this.poolAge[index] = 0
        this.active.present[index] = 0
        this.pixels[index] = 0
        continue
      }
      this.active.indices[retained++] = index
      if (threshold > 0 && this.beadAfter[index] <= this.elapsed) {
        if (mass >= minimumPeak) this.candidates[this.candidateCount++] = index
        else this.poolAge[index] = 0
      }
      if (encode) this.pixels[index] = Math.round(255 * Math.sqrt(Math.min(1, mass / (CELL_AREA * 1.2))))
    }
    this.active.size = retained
    if (threshold > 0) this.formDrops(dt, threshold, emitDrop)
    this.revision += 1
    this.surfaceRevision += 1
    if (encode) this.encodedRevision = this.revision
  }

  private formDrops(dt: number, threshold: number, emitDrop: (x: number, y: number, mass: number) => boolean): void {
    const minimumPeak = Math.max(threshold * 0.12, CELL_AREA * 0.18)
    const reserve = CELL_AREA * 0.03
    let spawned = 0
    let attempts = 0
    for (let i = 0; i < this.candidateCount; i += 1) {
      const index = this.candidates[i]
      if (this.beadAfter[index] > this.elapsed) continue
      const peak = this.mass[index]
      if (peak < minimumPeak) {
        this.poolAge[index] = 0
        continue
      }
      const x = index % this.columns
      const y = Math.floor(index / this.columns)
      const left = Math.max(0, x - 1), right = Math.min(this.columns - 1, x + 1)
      const top = Math.max(0, y - 1), bottom = Math.min(this.rows - 1, y + 1)
      let isPeak = true
      let pool = 0
      for (let row = top; row <= bottom; row += 1) {
        for (let col = left; col <= right; col += 1) {
          const neighbor = row * this.columns + col
          const local = this.mass[neighbor]
          if (local > peak || (local === peak && neighbor < index)) isPeak = false
          pool += Math.max(0, local - reserve)
        }
      }
      if (!isPeak || pool < threshold) {
        this.poolAge[index] = 0
        continue
      }
      this.poolAge[index] = Math.min(POOL_TIME, this.poolAge[index] + dt)
      if (this.poolAge[index] < POOL_TIME - 1e-6 || spawned >= 4 || attempts >= 12) continue
      attempts += 1
      const px = Math.min(this.width - 0.01, (x + 0.5) * FILM_CELL_SIZE)
      const py = Math.min(this.height - 0.01, (y + 0.5) * FILM_CELL_SIZE)
      if (!emitDrop(px, py, threshold)) continue
      const fraction = threshold / pool
      for (let row = top; row <= bottom; row += 1) {
        for (let col = left; col <= right; col += 1) {
          const neighbor = row * this.columns + col
          this.mass[neighbor] -= Math.max(0, this.mass[neighbor] - reserve) * fraction
          if (this.encodedRevision >= 0) {
            this.pixels[neighbor] = Math.round(255 * Math.sqrt(Math.min(1, this.mass[neighbor] / (CELL_AREA * 1.2))))
          }
          this.poolAge[neighbor] = 0
        }
      }
      for (let row = Math.max(0, y - 3); row <= Math.min(this.rows - 1, y + 3); row += 1) {
        for (let col = Math.max(0, x - 3); col <= Math.min(this.columns - 1, x + 3); col += 1) {
          const neighbor = row * this.columns + col
          this.beadAfter[neighbor] = this.elapsed + BEAD_COOLDOWN
          this.poolAge[neighbor] = 0
        }
      }
      this.totals.beaded += threshold
      this.totals.drops += 1
      spawned += 1
    }
  }

  /** R8 只给着色器读取，水量和蒸发一直在浮点网格里计算。 */
  encodedThickness(): Uint8Array<ArrayBuffer> {
    if (this.encodedRevision === this.revision) return this.pixels
    const cells = this.encodedRevision < 0 ? this.active : this.dirtyPixels
    for (let i = 0; i < cells.size; i += 1) {
      const index = cells.indices[i]
      this.pixels[index] = Math.round(255 * Math.sqrt(Math.min(1, this.mass[index] / (CELL_AREA * 1.2))))
    }
    this.dirtyPixels.clear()
    this.encodedRevision = this.revision
    return this.pixels
  }
}
