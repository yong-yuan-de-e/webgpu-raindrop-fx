// uvRect.xy 为源纹理起点，zw 为采样范围。
struct BlitUniforms {
  color: vec4f,
  uvRect: vec4f,
}

@group(0) @binding(0) var mainSampler: sampler;
@group(0) @binding(1) var mainTexture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> uniforms: BlitUniforms;

@fragment
fn main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let sourceUV = uniforms.uvRect.xy + uv * uniforms.uvRect.zw;
  return textureSample(mainTexture, mainSampler, sourceUV) * uniforms.color;
}
