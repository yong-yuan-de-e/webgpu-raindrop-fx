// 主滴 RG 是预乘覆盖率的偏折图，B 是软 alpha，A 是实际轮廓。
// 微滴使用独立持久层。水膜、雾气和折射背景在同一遍全屏绘制中合成。
struct ComposeUniforms {
  backgroundSize: vec4f,
  smoothRaindrop: vec2f,
  refractParams: vec2f,
  lightPos: vec4f,
  diffuseColor: vec4f,
  // 折射位移上限、色散、平坦背景透射补偿、膜可见度
  optics: vec4f,
  // 膜纹理 UV 比例 xy、消隐阈值、单元尺寸倒数
  film: vec4f,
  mistColor: vec4f,
  sceneParams: vec4f,
}
@group(0) @binding(0) var backgroundSampler: sampler;
@group(0) @binding(1) var surfaceSampler: sampler;
@group(0) @binding(2) var backgroundTexture: texture_2d<f32>;
@group(0) @binding(3) var raindropTexture: texture_2d<f32>;
@group(0) @binding(4) var dropletTexture: texture_2d<f32>;
@group(0) @binding(5) var envTexture: texture_2d<f32>;
@group(0) @binding(6) var<uniform> uniforms: ComposeUniforms;
@group(0) @binding(9) var waterFilmTexture: texture_2d<f32>;
@group(0) @binding(10) var mistBackgroundTexture: texture_2d<f32>;
@group(0) @binding(11) var mistTexture: texture_2d<f32>;
fn colorDistance(a: vec3f, b: vec3f) -> f32 {
  let delta = abs(a - b);
  return max(delta.r, max(delta.g, delta.b));
}

fn sampleTransmission(uv0: vec2f, uv: vec2f) -> vec4f {
  let dispersion = uniforms.optics.y;
  if (dispersion > 0.0) {
    let shift = uv0 - uv;
    let red = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 - shift * (1.0 - dispersion), 0.0);
    let green = textureSampleLevel(backgroundTexture, backgroundSampler, uv, 0.0);
    let blue = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 - shift * (1.0 + dispersion), 0.0);
    return vec4f(red.r, green.g, blue.b, green.a);
  }
  return textureSampleLevel(backgroundTexture, backgroundSampler, uv, 0.0);
}

fn shadeDrops(uv0: vec2f) -> vec4f {
  let raindrop = textureSample(raindropTexture, surfaceSampler, uv0);
  let droplet = textureSample(dropletTexture, surfaceSampler, uv0);
  let microMask = smoothstep(uniforms.smoothRaindrop.x, uniforms.smoothRaindrop.y, droplet.a);
  let mask = max(raindrop.a, microMask);
  if (mask <= 0.0) { return vec4f(0.0); }
  let compose = raindrop.rgb + droplet.rgb - 2.0 * raindrop.rgb * droplet.rgb;
  var offset = compose.xy - 0.5 * max(raindrop.a, droplet.a);
  if (raindrop.a > 0.0) {
    let stampOffset = (raindrop.rg - vec2f(128.0 / 255.0) * raindrop.a) * vec2f(1,-1);
    offset = stampOffset + (droplet.rg - vec2f(0.5) * droplet.a) * microMask * (1.0 - raindrop.a);
  }
  let coeff = compose.b * uniforms.refractParams.y + uniforms.refractParams.x;
  var offsetPx = offset * coeff * uniforms.backgroundSize.xy;
  let cap = uniforms.optics.x;
  offsetPx *= select(1.0, min(1.0, cap/max(length(offsetPx), 1e-4)), cap > 0.0);
  let uv = uv0 - offsetPx * uniforms.backgroundSize.zw;
  var color = sampleTransmission(uv0, uv);
  if (uniforms.optics.z > 0.0) {
    let base = textureSampleLevel(backgroundTexture, backgroundSampler, uv0, 0.0).rgb;
    let radius = vec2f(12.0) * uniforms.backgroundSize.zw;
    let left = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 - vec2f(radius.x, 0.0), 0.0).rgb;
    let right = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 + vec2f(radius.x, 0.0), 0.0).rgb;
    let up = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 - vec2f(0.0, radius.y), 0.0).rgb;
    let down = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 + vec2f(0.0, radius.y), 0.0).rgb;
    let contrast = max(colorDistance(base, color.rgb), max(
      max(colorDistance(base, left), colorDistance(base, right)),
      max(colorDistance(base, up), colorDistance(base, down))));
    let flatness = 1.0 - smoothstep(0.025, 0.12, contrast);

    // 使用折射前后的环境差值，使零偏折处的补偿也归零。
    let envAt = textureSampleLevel(envTexture, surfaceSampler, uv, 0.0).r;
    let envAt0 = textureSampleLevel(envTexture, surfaceSampler, uv0, 0.0).r;
    let transmission = (envAt - envAt0) * 1.4;
    let signal = clamp(transmission, -1.0, 1.0);
    // 双向明暗映射：白底能显暗部，黑底能显亮部，保持背景的原有色相。
    let luminance = dot(base, vec3f(0.2126, 0.7152, 0.0722));
    // 极白/极黑没有额外亮/暗空间，留少量对比底线，避免半颗水滴被裁到背景色。
    let dark = color.rgb * 0.48 + vec3f(0.025 * (1.0 - luminance));
    let bright = mix(color.rgb, vec3f(1.0), 0.65) * (1.0 - 0.08 * luminance);
    let environmentColor = select(dark, bright, signal >= 0.0);
    color = vec4f(mix(color.rgb, environmentColor,
      abs(signal) * flatness * clamp(uniforms.optics.z, 0.0, 1.0)), color.a);
  }
  let normal = normalize(vec3f(offset * 2.0, 1.0));
  let light = normalize(uniforms.lightPos.xyz - uniforms.lightPos.w * vec3f(uv0, 0.0));
  let diffuse = (clamp(dot(light, normal), 0.0, 1.0) - light.z) * uniforms.diffuseColor.rgb;
  return vec4f(color.rgb + diffuse, mask);
}

fn shadeWaterFilm(uv: vec2f, height: f32, slope: vec2f) -> vec4f {
  let fadeThreshold = max(0.1, uniforms.film.z);
  let wet = smoothstep(0.025 * fadeThreshold, 0.60 * fadeThreshold, height);
  if (wet <= 0.0) { return vec4f(0.0); }
  let normal = normalize(vec3f(-slope, 1.0));
  let ray = refract(vec3f(0.0, 0.0, -1.0), normal, 1.0 / 1.333);
  let offset = ray.xy * (38.0 / -ray.z);
  let offsetPx = offset * min(1.0, 2.6 / max(length(offset), 1e-4));
  let bent = uv + offsetPx * uniforms.backgroundSize.zw;
  let color = textureSampleLevel(backgroundTexture, backgroundSampler, bent, 0.0).rgb;
  return vec4f(color, wet * clamp(uniforms.optics.w, 0.0, 1.0));
}

fn shadeWaterLayer(uv: vec2f) -> vec4f {
  let drops = shadeDrops(uv);
  if (uniforms.optics.w <= 0.0 || drops.a >= 1.0) { return drops; }
  let surface = textureSampleLevel(waterFilmTexture, surfaceSampler, uv * uniforms.film.xy, 0.0);
  let film = shadeWaterFilm(uv, surface.b, surface.rg * uniforms.film.w);
  let filmWeight = film.a * (1.0 - drops.a);
  if (filmWeight <= 0.0) { return drops; }
  let alpha = drops.a + filmWeight;
  return vec4f((drops.rgb * drops.a + film.rgb * filmWeight) / alpha, alpha);
}

@fragment
fn mainMerged(@location(0) uv: vec2f, @builtin(position) position: vec4f) -> @location(0) vec4f {
  let water = clamp(shadeWaterLayer(uv), vec4f(0.0), vec4f(1.0));
  if (water.a >= 1.0) { return water; }

  let pixel = vec2i(position.xy);
  var mistAlpha = 0.0;
  if (uniforms.sceneParams.x > 0.5) {
    mistAlpha = clamp(textureLoad(mistTexture, pixel, 0).r * uniforms.mistColor.a, 0.0, 1.0);
  }
  var under = vec4f(0.0);
  if (uniforms.sceneParams.y < 0.5 && mistAlpha < 1.0) {
    // 这些纹理与画布同尺寸，整数像素直接取色等同于像素中心的线性采样。
    under = textureLoad(backgroundTexture, pixel, 0);
  }
  if (mistAlpha > 0.0) {
    let mist = clamp(textureLoad(mistBackgroundTexture, pixel, 0).rgb + uniforms.mistColor.rgb,
      vec3f(0.0), vec3f(1.0));
    under = vec4f(mist * mistAlpha + under.rgb * (1.0 - mistAlpha),
      mistAlpha + under.a * (1.0 - mistAlpha));
  }
  return vec4f(water.rgb * water.a + under.rgb * (1.0 - water.a),
    water.a + under.a * (1.0 - water.a));
}
