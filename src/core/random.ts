export interface Vec2 {
  x: number
  y: number
  clone(): Vec2
}

export interface Rect {
  min: Vec2
  size: Vec2
  readonly xMin: number
  readonly yMin: number
  readonly xMax: number
  readonly yMax: number
}

export function randomJittered(
  option: { base: number; jitter: number } | { base: [number, number]; jitter: [number, number] },
): number | Vec2 {
  if (typeof option.base === 'number') {
    return option.base + (option.jitter as number) * (Math.random() * 2 - 1)
  }
  const jitter = option.jitter as [number, number]
  return vec2(
    option.base[0] + jitter[0] * (Math.random() * 2 - 1),
    option.base[1] + jitter[1] * (Math.random() * 2 - 1),
  )
}

export function vec2(x: number = 0, y: number = x): Vec2 {
  return {
    x,
    y,
    clone() { return vec2(this.x, this.y) },
  }
}

export function plus(a: Vec2, b: Vec2): Vec2 {
  return vec2(a.x + b.x, a.y + b.y)
}

export function mul(a: Vec2, value: number | Vec2): Vec2 {
  return typeof value === 'number'
    ? vec2(a.x * value, a.y * value)
    : vec2(a.x * value.x, a.y * value.y)
}

// 除数须非零。
export function div(a: Vec2, value: number): Vec2 {
  return vec2(a.x / value, a.y / value)
}

export function distanceSquared(a: Vec2, b: Vec2): number {
  const x = a.x - b.x
  const y = a.y - b.y
  return x * x + y * y
}

export function rect(width: number, height: number): Rect {  
  return {
    min: vec2(0, 0),
    size: vec2(width, height),
    get xMin() { return this.min.x },
    get yMin() { return this.min.y },
    get xMax() { return this.min.x + this.size.x },
    get yMax() { return this.min.y + this.size.y },
  }
}

export function randomInRect(bounds: Rect): Vec2 {
  return plus(mul(vec2(Math.random(), Math.random()), bounds.size), bounds.min)
}

export function random(): number {
  return Math.random() * 2 - 1
}

export function randomRange(min: number, max: number): number {
  return Math.random() * (max - min) + min
}
