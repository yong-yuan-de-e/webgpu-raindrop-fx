@group(0) @binding(1) var stampSampler: sampler;
@group(0) @binding(2) var stampTexture: texture_2d<f32>;

@fragment
fn main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let stamp = textureSample(stampTexture, stampSampler, uv);
  return vec4f(stamp.rg * stamp.a, 0.0, stamp.a);
}
