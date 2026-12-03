struct Uniforms { screen:vec4f, shape:vec4f, noise:vec4f, blendFilm:vec4f }
struct Drop { ellipse:vec4f, motion:vec4f, extra:vec4f }
@group(0) @binding(0) var<uniform> u:Uniforms;
@group(0) @binding(1) var<storage,read> drops:array<Drop>;
@group(0) @binding(2) var<storage,read> tiles:array<vec2u>;
@group(0) @binding(3) var<storage,read> indices:array<u32>;
@group(0) @binding(4) var surfaceSampler:sampler;
@group(0) @binding(5) var normalTexture:texture_2d<f32>;
@vertex fn vertexMain(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
  let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));
  return vec4f(p[i],0,1);
}
// 多项式 hash 避免每片元噪声里的多次 sin。
fn hash(p:vec2f)->f32 {
  var p3=fract(vec3f(p.x,p.y,p.x)*0.1031);
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
fn noise(p:vec2f)->f32 {
  let i=floor(p);let f=fract(p);let w=f*f*(3-2*f);
  return mix(mix(hash(i),hash(i+vec2f(1,0)),w.x),mix(hash(i+vec2f(0,1)),hash(i+vec2f(1,1)),w.x),w.y);
}

// 第一遍绘制实际轮廓、基础 RG 与径向采样距离。
@fragment fn main(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let p=pixel.xy;
  let tile=vec2u(p/u.screen.w);
  let range=tiles[tile.y*u32(u.screen.z)+tile.x];
  if (range.y == 0u) { return vec4f(0); }
  var d=1e6;
  var bodyDistance=1e6;
  var stampReach = 0.0;
  var texDetail=vec2f(0);
  let useFilm = u.blendFilm.y > 0.5;
  var contourOpacity = 1.0;
  var strongestCoverage = 0.0;
  let k=max(0.0001,u.shape.x);
  let bodyK=max(0.0001,k*u.blendFilm.x);
  for(var j=0u;j<range.y;j++) {
    let drop=drops[indices[range.x+j]];
    let rel=p-drop.ellipse.xy;let ab=drop.ellipse.zw;
    let contour = max(u.shape.y - 0.5, 0.0);
    let footprint = min(ab.x, ab.y) + contour;
    var shapeRel = rel;
    var opacity = 1.0;
    var filmAlong = 0.0;
    if (useFilm && any(drop.extra.zw != vec2f(0.0))) {
      let axes = ab + contour;
      let amount = length(drop.extra.zw);
      let axis = drop.extra.zw / amount;
      let local = rel / axes;
      filmAlong = max(0.0, dot(local, axis));
      if (filmAlong > 0.0) {
        // 前半边的变形严格为零。后半边整体延展，略向一侧偏移，保留宽湿痕。
        let tangent = vec2f(-axis.y, axis.x);
        let lean = 0.16 * (2.0 * fract(drop.motion.w) - 1.0);
        let denominator = filmAlong + 0.45;
        let warp = filmAlong * filmAlong / denominator;
        let filmPx = (0.67 * axis + lean * tangent) * amount * axes;
        shapeRel -= filmPx * warp;
        // 让两侧的摊薄位置略有错开，避免沿整个滴宽出现一条横线。
        let side = dot(local, tangent);
        let stagger = 1.0 + lean * clamp(side, -1.0, 1.0);
        let rear = smoothstep(0.08, 1.08, filmAlong * stagger);
        let end = smoothstep(1.20, 2.16, filmAlong);
        opacity = 1.0 - amount * (0.54 * rear + 0.46 * end);
      }
    }
    let q=shapeRel/ab;let k0=length(q);
    // 中心退化单独处理，避免原型 sdEllipse 在中心错误返回 0。
    var di=select(k0*(k0-1)/max(length(shapeRel/(ab*ab)),1e-6),-min(ab.x,ab.y),k0<0.0001);
    if (filmAlong > 0.0) {
      // 尾部淡出后封住距离场，避免长尾影响更远的融合分块。
      di = max(di, u.shape.y + (filmAlong - 2.20) * footprint);
    }
    let bodyH = clamp(0.5 + 0.5 * (di-bodyDistance)/bodyK, 0, 1);
    if (bodyH < 1) {
      let local = shapeRel / (ab + contour);
      let rg = textureSampleLevel(normalTexture, surfaceSampler, local * 0.5 + 0.5, 0).rg;
      stampReach = mix(length(rel), stampReach, bodyH);
      texDetail = mix(rg, texDetail, bodyH);
    }
    bodyDistance = mix(di, bodyDistance, bodyH) - bodyK * bodyH * (1-bodyH);
    if(u.shape.z>0 && di<u.shape.z+u.shape.x+abs(u.shape.y)+3) {
      let front=smoothstep(u.noise.y,u.noise.x,dot(rel/max(length(rel),0.0001),drop.motion.xy));
      di+=(noise(rel*u.shape.w+drop.motion.zw+drop.motion.xy*drop.extra.x*u.noise.w)-0.5)*2*u.shape.z*(1-u.noise.z*front);
    }
    let h=clamp(0.5+0.5*(di-d)/k,0,1);
    if (useFilm) {
      contourOpacity = mix(opacity, contourOpacity, h);
      // 单滴可见度作为下限，防止薄湿痕盖住相邻实心滴。
      strongestCoverage = max(strongestCoverage, opacity * smoothstep(-1.5, 2.5, u.shape.y - di));
    }
    d=mix(di,d,h)-k*h*(1-h);
  }
  let depth = u.shape.y - d;
  let alpha = max(strongestCoverage, smoothstep(-1.5, 2.5, depth) * contourOpacity);
  return vec4f(texDetail, sqrt(clamp(stampReach / 1024.0, 0.0, 1.0)), alpha);
}

@group(0) @binding(6) var dropCoverage: texture_2d<f32>;

// 沿实际滴心向外采样融合后的覆盖率。重叠处射线会读到相邻滴或水桥。
@fragment fn resolveStamp(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let coord = vec2i(pixel.xy);
  let raw = textureLoad(dropCoverage, coord, 0);
  if (raw.a == 0.0) { return vec4f(0); }
  let texel = 1.0 / vec2f(textureDimensions(dropCoverage));
  let direction = (raw.rg - vec2f(128.0 / 255.0)) * vec2f(1,-1);
  let ray = direction / max(length(direction), 0.001) * (raw.b * raw.b * 1024.0);
  let deltaUV = ray * (1.65 / 8.0) * texel;
  var startUV = pixel.xy * texel;
  var left = raw.a;
  var soft = 0.0;
  for (var i = 0; i < 8; i++) {
    let endUV = startUV + deltaUV;
    let right = textureSampleLevel(dropCoverage, surfaceSampler, endUV, 0).a;
    var mean = 0.5 * (left + right);
    // 大滴的一步可能跨过几十个像素。细分轮廓穿越点，避免把采样次数画成同心环。
    if (abs(right - left) > 0.15) {
      var lo = 0.0;
      var hi = 1.0;
      var a = left;
      var b = right;
      for (var j = 0; j < 5; j++) {
        let mid = (lo + hi) * 0.5;
        let m = textureSampleLevel(dropCoverage, surfaceSampler, startUV + deltaUV * mid, 0).a;
        // 在变化更剧烈的一半继续细分，同时累计对整个区间梯形积分的修正。
        mean += (hi - lo) * (2.0 * m - a - b) * 0.25;
        if (abs(m-a) > abs(b-m)) { hi = mid; b = m; } else { lo = mid; a = m; }
      }
    }
    soft += mean;
    startUV = endUV;
    left = right;
  }
  soft *= 0.125;
  // RG 保存软遮罩加权后的偏折；B 单存软 alpha，A 保存实际覆盖率，供合成和擦雾读取。
  let rg = mix(vec2f(128.0 / 255.0), raw.rg, soft);
  return vec4f(rg * raw.a, soft * raw.a, raw.a);
}
