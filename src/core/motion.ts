// 每滴使用固定种子，噪声随实际位移变化。
export function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y)
  const fx = x - ix, fy = y - iy
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
  return (hash(ix, iy) * (1-u) + hash(ix+1, iy) * u) * (1-v)
    + (hash(ix, iy+1) * (1-u) + hash(ix+1, iy+1) * u) * v
}
function hash(x: number, y: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return h - Math.floor(h)
}
