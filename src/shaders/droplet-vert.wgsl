// 从实例序号和帧种子生成微滴位置与大小。

struct DropletUniforms {
  screenSize: vec2f,   // 画布尺寸（宽、高，单位像素）
  seed: f32,           // 每帧更新的随机种子
  _padding0: f32,      // 对齐至 16 字节
  spawnRect: vec4f,    // .xy = 撒点矩形起点（0,0）；.zw = 矩形宽高（=画布尺寸）
  sizeRange: vec2f,    // 微滴尺寸范围（默认 [10, 30]）
  _padding1: vec2f,    // 对齐占位
}

struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@group(0) @binding(0) var<uniform> uniforms: DropletUniforms;

const PHI: f32 = 1.61803398874989484820459;

fn goldNoise(xy: vec2f, seed: f32) -> f32 {
  return fract(tan(distance(xy * PHI, xy) * seed) * xy.x);
}

@vertex
fn main(
  @location(0) vertex: vec4f,
  @builtin(instance_index) instanceIndex: u32,
) -> VertexOutput {
  let id = f32(instanceIndex + 1u);
  let pos = uniforms.spawnRect.xy + uniforms.spawnRect.zw * vec2f(
    goldNoise(vec2f(1.0, id), uniforms.seed + 1.0),
    goldNoise(vec2f(id, 1.0), uniforms.seed + 2.0),
  );
  let noiseSize = vec2f(
    goldNoise(vec2f(1.0, id), uniforms.seed + 3.0),
    goldNoise(vec2f(id, 1.0), uniforms.seed + 4.0),
  );
  let size = mix(vec2f(uniforms.sizeRange.x), vec2f(uniforms.sizeRange.y), noiseSize);
  let world = pos + vertex.xy * size.x;

  var output: VertexOutput;
  output.position = vec4f(world / uniforms.screenSize * 2.0 - vec2f(1.0), 0.0, 1.0);
  output.uv = vertex.zw;
  return output;
}
