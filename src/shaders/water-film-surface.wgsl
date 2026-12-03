@group(0) @binding(0) var thickness: texture_2d<f32>;

fn rowAt(center: vec2i, limit: vec2i) -> vec3f {
  let left = clamp(center - vec2i(1, 0), vec2i(0), limit);
  let middle = clamp(center, vec2i(0), limit);
  let right = clamp(center + vec2i(1, 0), vec2i(0), limit);
  return vec3f(textureLoad(thickness, left, 0).r, textureLoad(thickness, middle, 0).r,
    textureLoad(thickness, right, 0).r);
}

@fragment
fn main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let center = vec2i(position.xy);
  let limit = vec2i(textureDimensions(thickness)) - 1;
  let top = rowAt(center - vec2i(0, 1), limit);
  let middle = rowAt(center, limit);
  let bottom = rowAt(center + vec2i(0, 1), limit);
  // 在格点中心取三次 B 样条的值和解析导数。斜率用每格为单位，合成再转为像素单位。
  let weights = vec3f(1.0, 4.0, 1.0) / 6.0;
  let rows = vec3f(dot(top, weights), dot(middle, weights), dot(bottom, weights));
  let encoded = dot(rows, weights);
  let gradient = 0.5 * vec2f(dot(vec3f(top.z - top.x, middle.z - middle.x, bottom.z - bottom.x),
    weights), rows.z - rows.x);
  let depth = encoded * encoded;
  let denominator = 0.36 + depth;
  let height = 3.0 * depth / denominator;
  let slope = gradient * (2.16 * encoded / (denominator * denominator));
  return vec4f(slope, height, 0.0);
}
