// GPU 背景合成：CSS Oklab 渐变 + 居中 cover 视频，输出 encoded sRGB rgba8unorm。
// 透明雨画布读取这张离屏纹理；页面 CSS/视频显示仍由浏览器负责。
struct Parameters {
  viewport: vec4f, // CSS width, height, direction.x, direction.y
  base: vec4f, // sRGB + atmosphere opacity
  warm: vec4f, // Oklab + stop alpha
  sand: vec4f,
  twilight: vec4f,
  videoUV: vec4f,
  flags: vec4f, // hasVideo, middle stop, reserved, reserved
}
@group(0) @binding(0) var<uniform> p: Parameters;
@group(0) @binding(1) var backgroundSampler: sampler;
@group(0) @binding(2) var videoTexture: texture_2d<f32>;
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn vertexMain(@builtin(vertex_index) index: u32) -> VertexOutput {
  let positions=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));
  let pos=positions[index];
  var output: VertexOutput;
  output.position=vec4f(pos,0,1);
  output.uv=vec2f(pos.x*0.5+0.5,0.5-pos.y*0.5);
  return output;
}
fn encodeChannel(v: f32) -> f32 {
  if(v<=0.0031308) { return clamp(v*12.92,0.0,1.0); }
  return clamp(1.055*pow(v,1.0/2.4)-0.055,0.0,1.0);
}
fn labToSrgb(lab: vec3f) -> vec3f {
  let roots=vec3f(
    lab.x+0.3963377774*lab.y+0.2158037573*lab.z,
    lab.x-0.1055613458*lab.y-0.0638541728*lab.z,
    lab.x-0.0894841775*lab.y-1.291485548*lab.z);
  let lms=roots*roots*roots;
  let rgb=vec3f(
    dot(vec3f(4.0767416621,-3.3077115913,0.2309699292),lms),
    dot(vec3f(-1.2684380046,2.6097574011,-0.3413193965),lms),
    dot(vec3f(-0.0041960863,-0.7034186147,1.707614701),lms));
  return vec3f(encodeChannel(rgb.x),encodeChannel(rgb.y),encodeChannel(rgb.z));
}
@fragment fn fragmentMain(@location(0) uv: vec2f) -> @location(0) vec4f {
  let direction=p.viewport.zw;
  let length=max(dot(abs(direction),p.viewport.xy),0.000001);
  let t=clamp(0.5+dot((uv-0.5)*p.viewport.xy,direction)/length,0.0,1.0);
  var a=p.warm; var b=p.sand; var u=t/p.flags.y;
  if(t>p.flags.y) { a=p.sand; b=p.twilight; u=(t-p.flags.y)/(1.0-p.flags.y); }
  let alpha=mix(a.w,b.w,u);
  let lab=mix(a.xyz*a.w,b.xyz*b.w,u)/max(alpha,0.000001);
  let overlay=labToSrgb(lab);
  // 无条件采样保持导数一致性；无视频时使用 1x1 黑纹理，由 flags 选择底色。
  let frame=textureSample(videoTexture,backgroundSampler,p.videoUV.xy+uv*p.videoUV.zw);
  let base=mix(p.base.rgb,frame.rgb,p.flags.x);
  return vec4f(mix(base,overlay,alpha*p.base.a),1);
}
