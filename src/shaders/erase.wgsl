struct EraseUniforms {
  eraserSmooth: vec2f,  // 主滴覆盖率的擦除阈值
  retention: f32,       // 每帧保留率，1 关闭衰减
  seed: f32,            // 逐帧衰减种子
}

@group(0) @binding(0) var mainSampler: sampler;
@group(0) @binding(1) var mainTexture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> uniforms: EraseUniforms;

const PHI: f32 = 1.61803398874989484820459;

fn goldNoise(xy: vec2f, seed: f32) -> f32 {
  return fract(tan(distance(xy * PHI, xy) * seed) * xy.x);
}

@fragment
fn main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var color = textureSample(mainTexture, mainSampler, uv);
  var erase = smoothstep(uniforms.eraserSmooth.x, uniforms.eraserSmooth.y, color.a);

  // 小于 8 位纹理量化步长的衰减采用随机命中，保持期望蒸发速率。
  let rate = -log(clamp(uniforms.retention, 1e-6, 1.0));
  if (rate > 0.0) {
    let hitStep = 0.004;  // ≈ 1/255 略大：满量程 255 处一次命中必掉 1 LSB
    let p = rate / -log(1.0 - hitStep);
    var decay = 0.0;
    if (p < 1.0) {
      if (goldNoise(uv * 1024.0, uniforms.seed) < p) { decay = hitStep; }
    } else {
      decay = 1.0 - uniforms.retention;
    }
    erase = max(erase, decay);
  }
  color.a = erase;
  return color;
}
