export function clamp(x: number, low: number, high: number): number {
  return Math.min(Math.max(x, low), high)
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}
