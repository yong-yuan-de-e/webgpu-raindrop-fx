// 将平坦背景的补偿环境烘焙为半分辨率 R8 纹理，画布或环境尺度变化时更新。

struct EnvBakeUniforms {
  envScale: f32,   // virtualEnvironmentScale（画布像素）——场的基本尺度
  // 三个 f32 填满 16 字节；vec3f 在此会触发额外对齐。
  _padding0: f32,
  _padding1: f32,
  _padding2: f32,
}

@group(0) @binding(0) var<uniform> u: EnvBakeUniforms;

fn environmentHash(cell: vec2i) -> u32 {
  var h = (bitcast<u32>(cell.x) * 0x8da6b343u) ^ (bitcast<u32>(cell.y) * 0xd8163841u);
  h = (h ^ (h >> 16u)) * 0x7feb352du;
  h = (h ^ (h >> 15u)) * 0x846ca68bu;
  return h ^ (h >> 16u);
}

fn environmentCorner(cell: vec2i, delta: vec2f) -> f32 {
  let h = environmentHash(cell);
  let gradient = normalize(vec2f(f32(h & 1023u), f32((h >> 10u) & 1023u)) / 511.5 - vec2f(1.0));
  let weight = max(0.5 - dot(delta, delta), 0.0);
  return weight * weight * weight * weight * dot(gradient, delta);
}

fn environmentNoise(p: vec2f) -> f32 {
  let cell = floor(p + vec2f((p.x + p.y) * 0.3660254));
  let d0 = p - cell + vec2f((cell.x + cell.y) * 0.21132487);
  let step = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), d0.x > d0.y);
  let d1 = d0 - step + vec2f(0.21132487);
  let d2 = d0 - vec2f(1.0) + vec2f(0.42264974);
  return 70.0 * (environmentCorner(vec2i(cell), d0)
    + environmentCorner(vec2i(cell + step), d1)
    + environmentCorner(vec2i(cell + vec2f(1.0)), d2));
}

@fragment
fn main(@builtin(position) pixel: vec4f) -> @location(0) f32 {
  // 换回全分辨率画布坐标，保持噪声的像素尺度。
  let p = pixel.xy * 2.0 / max(u.envScale, 1.0);
  let warp = vec2f(environmentNoise(p * 0.53 + vec2f(19.7, -8.3)),
                   environmentNoise(p * 0.53 + vec2f(-31.1, 27.4)));
  let q = p + warp * 0.65;
  let rotated = vec2f(0.8 * q.x - 0.6 * q.y, 0.6 * q.x + 0.8 * q.y);
  let fine = vec2f(0.36 * q.x + 0.93295 * q.y, -0.93295 * q.x + 0.36 * q.y);
  let field = environmentNoise(q) * 0.57
    + environmentNoise(rotated * 2.13 + vec2f(43.2, 11.8)) * 0.28
    + environmentNoise(fine * 4.07 + vec2f(-17.6, 59.3)) * 0.15;
  return 0.5 + field * 0.5;
}
