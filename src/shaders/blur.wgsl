// 沿四个对角偏移采样，偏移量以源纹理像素为单位。

struct BlurUniforms {
  textureSize: vec4f,              // .xy = 输入纹理的宽、高（像素）；.zw = 1/宽、1/高
  sampleOffsetAndPadding: vec4f,   // .x = 采样偏移（像素），其余分量保留。
}

@group(0) @binding(0) var mainSampler: sampler;
@group(0) @binding(1) var mainTexture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> uniforms: BlurUniforms;

@fragment
fn main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let delta = vec2f(-uniforms.sampleOffsetAndPadding.x, uniforms.sampleOffsetAndPadding.x);
  let texel = uniforms.textureSize.zw;
  var color = textureSample(mainTexture, mainSampler, clamp(uv + texel * delta.xx, vec2f(0.0), vec2f(1.0)));
  color += textureSample(mainTexture, mainSampler, clamp(uv + texel * delta.yx, vec2f(0.0), vec2f(1.0)));
  color += textureSample(mainTexture, mainSampler, clamp(uv + texel * delta.yy, vec2f(0.0), vec2f(1.0)));
  color += textureSample(mainTexture, mainSampler, clamp(uv + texel * delta.xy, vec2f(0.0), vec2f(1.0)));
  return color / 4.0;
}
