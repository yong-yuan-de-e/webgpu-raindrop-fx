function F(s = 0, e = s) {
  return {
    x: s,
    y: e,
    clone() {
      return F(this.x, this.y);
    }
  };
}
function ce(s, e) {
  return F(s.x + e.x, s.y + e.y);
}
function Y(s, e) {
  return typeof e == "number" ? F(s.x * e, s.y * e) : F(s.x * e.x, s.y * e.y);
}
function xe(s, e) {
  return F(s.x / e, s.y / e);
}
function ye(s, e) {
  return {
    min: F(0, 0),
    size: F(s, e),
    get xMin() {
      return this.min.x;
    },
    get yMin() {
      return this.min.y;
    },
    get xMax() {
      return this.min.x + this.size.x;
    },
    get yMax() {
      return this.min.y + this.size.y;
    }
  };
}
function Ue(s) {
  return ce(Y(F(Math.random(), Math.random()), s.size), s.min);
}
function ge(s, e) {
  return Math.random() * (e - s) + s;
}
function Be(s, e, t, g) {
  return { texture: s.createTexture({
    label: e,
    size: [Math.max(1, t), Math.max(1, g)],
    format: "rgba8unorm",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
  }), width: Math.max(1, t), height: Math.max(1, g) };
}
class Ge {
  renderer;
  device;
  steps;
  pipeline;
  constructor(e, t, g) {
    this.renderer = e, this.device = e.device, this.steps = [], this.pipeline = this.device.createRenderPipeline({
      label: "blur.glsl -> blur.wgsl",
      layout: "auto",
      vertex: { module: t, entryPoint: "main" },
      fragment: {
        module: g,
        entryPoint: "main",
        targets: [{ format: "rgba8unorm" }]
      },
      primitive: { topology: "triangle-list" }
    });
  }
  init(e) {
    const t = this.steps[0];
    (!t || t.width !== e.width || t.height !== e.height) && (t?.texture.destroy(), this.steps[0] = Be(this.device, "Blur step 0", e.width, e.height));
  }
  // 零级模糊直接拷贝输入。
  blur(e, t = 4, g = this.steps[0], i) {
    this.init(e);
    const r = Math.max(0, Math.floor(t));
    return r === 0 ? (this.renderer.encodeBlit(i, e, g), g) : (this.downSample(e, r, i), this.upSample(r, g, i));
  }
  downSample(e, t, g) {
    for (let i = 1; i <= t; i += 1) {
      const r = Math.max(1, Math.floor(e.width / 2)), A = Math.max(1, Math.floor(e.height / 2)), I = this.steps[i];
      (!I || I.width !== r || I.height !== A) && (I?.texture.destroy(), this.steps[i] = Be(this.device, `Blur step ${i}`, r, A));
      const n = this.steps[i];
      this.encodePass(g, e, n), e = n;
    }
  }
  // 最后一级写入调用方的输出纹理。
  upSample(e, t, g) {
    let i = this.steps[e];
    for (let r = e - 1; r >= 0; r -= 1) {
      const A = r === 0 ? t : this.steps[r];
      this.encodePass(g, i, A), i = A;
    }
    return i;
  }
  encodePass(e, t, g) {
    const i = this.renderer.blitUniform(
      [t.width, t.height, 1 / t.width, 1 / t.height],
      [1, 0, 0, 0]
    ), r = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.renderer.clampSampler },
        { binding: 1, resource: t.texture.createView() },
        { binding: 2, resource: { buffer: i } }
      ]
    }), A = e.beginRenderPass({
      label: `${t.width}x${t.height} -> ${g.width}x${g.height}`,
      colorAttachments: [{
        view: g.texture.createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: "clear",
        storeOp: "store"
      }]
    });
    A.setPipeline(this.pipeline), A.setBindGroup(0, r), A.draw(3), A.end();
  }
  destroy() {
    for (const e of this.steps) e?.texture.destroy();
    this.steps.length = 0;
  }
}
const Ve = 112;
function Qe(s, e, t, g) {
  const i = s / e, r = t / g;
  if (r > i) {
    const I = i / r;
    return [(1 - I) / 2, 0, I, 1];
  }
  const A = r / i;
  return [0, (1 - A) / 2, 1, A];
}
function ze(s, e, t = 960) {
  const g = Math.min(1, t / Math.max(s, e));
  return [Math.max(1, Math.round(s * g)), Math.max(1, Math.round(e * g))];
}
function Ne(s, e) {
  const [t, g] = s.viewport;
  if (!Number.isFinite(t) || !Number.isFinite(g) || t <= 0 || g <= 0) throw new Error("背景视口尺寸必须为有限正数");
  const i = s.angle * Math.PI / 180;
  return new Float32Array([
    t,
    g,
    Math.sin(i),
    -Math.cos(i),
    ...s.base,
    Math.max(0, Math.min(1, s.opacity)),
    ...s.warm,
    0.65,
    ...s.sand,
    1,
    ...s.twilight,
    0.25,
    ...e ? Qe(t, g, ...e) : [0, 0, 1, 1],
    +(e !== null),
    0.6,
    0,
    0
  ]);
}
class he {
  output = null;
  videoTexture;
  uniforms;
  sampler;
  bindGroup;
  previousSource = null;
  previousRevision = -1;
  dirty = !1;
  destroyed = !1;
  device;
  pipeline;
  constructor(e, t) {
    this.device = e, this.pipeline = t, this.uniforms = e.createBuffer({ label: "Background uniforms", size: Ve, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), this.sampler = e.createSampler({ magFilter: "linear", minFilter: "linear" }), this.videoTexture = this.makeVideoTexture(1, 1), e.queue.writeTexture({ texture: this.videoTexture.texture }, new Uint8Array([0, 0, 0, 255]), { bytesPerRow: 4 }, [1, 1]), this.bindGroup = this.makeBindGroup();
  }
  static async create(e, t) {
    const g = e.createShaderModule({ label: "background-compose.wgsl", code: t }), r = (await g.getCompilationInfo()).messages.filter((I) => I.type === "error");
    if (r.length) throw new Error(r.map((I) => `background-compose.wgsl:${I.lineNum}: ${I.message}`).join(`
`));
    const A = await e.createRenderPipelineAsync({
      label: "GPU CSS/video background compose",
      layout: "auto",
      vertex: { module: g, entryPoint: "vertexMain" },
      fragment: { module: g, entryPoint: "fragmentMain", targets: [{ format: "rgba8unorm" }] },
      primitive: { topology: "triangle-list" }
    });
    return new he(e, A);
  }
  makeVideoTexture(e, t) {
    return { width: e, height: t, texture: this.device.createTexture({ label: "Background video frame", size: [e, t], format: "rgba8unorm", usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT }) };
  }
  makeBindGroup() {
    return this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: this.uniforms } },
      { binding: 1, resource: this.sampler },
      { binding: 2, resource: this.videoTexture.texture.createView() }
    ] });
  }
  update(e) {
    if (this.destroyed) throw new Error("BackgroundCompositor 已销毁");
    const [t, g] = ze(...e.parameters.viewport);
    (!this.output || this.output.width !== t || this.output.height !== g) && (this.output?.texture.destroy(), this.output = { width: t, height: g, texture: this.device.createTexture({ label: "Composed background", size: [t, g], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC }) });
    const i = e.video;
    if (i && (i.source !== this.previousSource || i.revision !== this.previousRevision)) {
      if (i.width < 1 || i.height < 1 || i.width > this.device.limits.maxTextureDimension2D || i.height > this.device.limits.maxTextureDimension2D) throw new Error("视频尺寸超出 GPU 纹理限制");
      (i.width !== this.videoTexture.width || i.height !== this.videoTexture.height) && (this.videoTexture.texture.destroy(), this.videoTexture = this.makeVideoTexture(i.width, i.height), this.bindGroup = this.makeBindGroup()), this.device.queue.copyExternalImageToTexture({ source: i.source }, { texture: this.videoTexture.texture }, [i.width, i.height]), this.previousSource = i.source, this.previousRevision = i.revision;
    }
    i || (this.previousSource = null, this.previousRevision = -1), this.device.queue.writeBuffer(this.uniforms, 0, Ne(e.parameters, i ? [i.width, i.height] : null)), this.dirty = !0;
  }
  /** 与雨滴同一 encoder：先合成背景，再裁切/模糊，最后折射。 */
  encode(e) {
    if (!this.dirty || !this.output) return;
    const t = e.beginRenderPass({ label: "Compose CSS/video background", colorAttachments: [{ view: this.output.texture.createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    t.setPipeline(this.pipeline), t.setBindGroup(0, this.bindGroup), t.draw(3), t.end(), this.dirty = !1;
  }
  destroy() {
    this.destroyed || (this.destroyed = !0, this.output?.texture.destroy(), this.output = null, this.videoTexture.texture.destroy(), this.uniforms.destroy(), this.previousSource = null);
  }
}
function Le() {
  const e = new Uint8Array(66564);
  for (let t = 0; t < 129; t++)
    for (let g = 0; g < 129; g++) {
      const i = (t * 129 + g) * 4;
      e[i] = Math.round(255 * g / 128), e[i + 1] = Math.round(255 * (1 - t / 128)), e[i + 3] = 255;
    }
  return { size: 129, pixels: e };
}
const Oe = {
  fusionRadius: 16,
  // 水滴靠近时形成水桥的范围，单位为画布像素。0 关闭软融合。
  surfaceThreshold: 2.5,
  // 表面轮廓的膨胀量。调大后水滴更宽，也影响接触判定。
  surfaceNoise: 0.5,
  // 轮廓噪声幅度。0 关闭轮廓扰动。
  surfaceFrequency: 0.06,
  // 轮廓噪声的空间频率。调大让轮廓起伏更密。
  ellipseScale: 1,
  // 可见滴身缩放。会同时改变水膜接触宽度与碰撞轮廓。
  ellipseAspect: 1.13,
  // 基础纵横比。调大让滴身更细长。
  velocityEllipse: 0.25,
  // 速度导致的额外细长程度。0 关闭这一路拉伸。
  noiseFlow: 0.1,
  // 轮廓噪声沿运动方向变化的速度。
  frontAngle: 43,
  // 前缘较平滑区域的半角，单位为度。
  frontReduce: 0.45,
  // 前缘噪声的抑制比例。0 让前后缘使用同样强度的噪声。
  rearFilmStrength: 1,
  // 运动后缘摊薄的强度。0 关闭，1 使用完整效果。
  bodyBlend: 2,
  // 主滴相交时基础 RG 图的融合范围倍率。
  localRefraction: 400
  // 折射采样偏移上限，单位为画布像素。0 关闭这项额外限幅。
}, Ke = {
  waterFilmDeposit: 55e-5,
  // 每像素滑行的留水率。连续滑过 100 像素约留下 5.4% 的质量。
  waterFilmEvaporation: 0.32,
  // 水膜指数蒸发速率（1/模拟秒）。0 关闭。无补水时约 2.17 秒减半。
  waterFilmRearRetention: 0.75,
  // 后缘接触区的保湿强度。0 关闭联动，0.9 为上限。
  waterFilmCondensation: 0.012,
  // 湿面凝结补水上限（质量/像素²/模拟秒）。调大让湿路更持久。
  waterFilmFlow: 3,
  // 重力排流与横向摊开的速度系数。0 关闭格间输送。
  waterFilmPickup: 0.32,
  // 移动主滴扫过时的吸收比例上限。0 关闭主滴吸水。
  waterFilmDropMass: 60
  // 附近厚膜累积到这个质量才会聚成一滴。0 关闭成滴。
}, je = Object.freeze({
  ...Oe,
  transparentBackground: !1,
  backgroundBlurSteps: 3,
  // 背景模糊层级（滑杆 1~5，越大越糊）
  backgroundWrapMode: "clamp",
  // 背景采样越界的处理：clamp/repeat/mirror
  mist: !0,
  // 雾气开关（关掉则彻底跳过雾气通路）
  mistColor: [0.01, 0.01, 0.01, 1],
  // 雾气叠加色（近黑）+ 最大不透明度
  mistTime: 10,
  // 雾气从 0 积满需要的秒数
  mistBlurStep: 4,
  // 雾气专用背景模糊层级（与上面不同则多烘一张）
  dropletsPerSeconds: 500,
  // 微滴生成率（颗/模拟秒），受雨量倍率影响
  dropletSize: [10, 30],
  // 微滴尺寸范围（像素）
  dropletEvaporateTime: 10,
  // 微滴可见寿命（模拟秒，0=关闭衰减；公式见 dropletRetention）
  waterFilmOpacity: 0.85,
  // 玻璃水膜显示强度，单独于水量和蒸发。
  waterFilmFadeThreshold: 1,
  // 膜面淡出的高度阈值倍率。越小，越薄的膜仍可见。
  smoothRaindrop: [0.96, 0.99],
  // 合成前 alpha 的 smoothstep 边缘（compose.wgsl）
  refractBase: 0.4,
  // 折射基础量（B=0 时仍有的部分）
  refractScale: 0.6,
  // 折射随 B（软遮罩）增长的部分（滑杆调这个）
  raindropLightPos: [-1, 1, 2, 0],
  // 光：xyz 是方向，w 是开关（0=平行光）
  raindropDiffuseLight: [0.2, 0.2, 0.2],
  // 漫反射颜色
  metaballEraserSize: [0.5, 0.95],
  // 主滴擦除微滴和雾气的覆盖率阈值
  flatBackgroundStrength: 0.7,
  // 低细节背景的虚拟环境补偿（0=关闭）
  virtualEnvironmentScale: 160,
  // 虚拟环境明暗结构的尺度（画布像素）
  chromaticAberration: 0.05
  // R/B 通道的相对折射偏移比例
}), G = Object.freeze({
  // 新生主滴平均质量；基础尺寸为质量的平方根。
  averageMass: 2400,
  // 新生质量在均值上下均匀浮动的比例，范围 0～0.95。
  massVariation: 0.4,
  // 生成间隔范围（模拟秒），雨量倍率越大，间隔越短。
  spawnInterval: [0.1, 0.1],
  // 第二项的 0.3 倍为碰撞格边长；旧配置缺少平均质量时用此范围推导。
  spawnSize: [60, 100],
  // 模拟主滴与水膜成滴的总数上限。
  spawnLimit: 2e3,
  // 重力加速度（像素/秒²），越大越易脱钉。
  gravity: 1850,
  // 接触角滞后的保留力系数，越大越难起滑。
  surfaceTension: 35e3,
  // 前缘推进接触角（度），增大通常提高起滑阻力。
  thetaAdv: 110,
  // 后缘后退接触角（度），减小通常提高起滑阻力。
  thetaRec: 70,
  // 静摩擦比例（0～1），越大越难起滑。
  staticFriction: 0.45,
  // 动摩擦比例（0～1），越大滑动加速越慢。
  kineticFriction: 0.1,
  // 钉扎阻力幅度（像素/秒²），0 关闭。
  pinAcceleration: 1050,
  // 钉扎场空间频率（1/像素），越高阻力变化越密。
  pinFrequency: 0.07,
  // 脱钉过渡区的半宽（像素/秒²），越大起滑越平缓。
  releaseWidth: 260,
  // 钉住时的下滑速度（像素/秒），0 时趋于静止。
  creepSpeed: 0.5,
  // 横向加速度幅度（像素/秒²），0 关闭。
  lateralAcceleration: 15,
  // 旧配置兼容字段。
  slipRate: 0,
  // 旧配置兼容字段。
  motionInterval: [0.1, 0.4],
  // 碰撞范围倍率，0 关闭接触输送。
  colliderSize: 1,
  // 接触时小滴向大滴的指数质量转移率（1/秒），0 关闭。
  mergeRate: 5,
  // 新生滴的额外横纵形变比例，随时间回缩。
  initialSpread: 0.5,
  // 每模拟秒保留的额外形变比例，越小回缩越快。
  shrinkRate: 0.01,
  // 运动产生的纵向形变强度；渲染椭圆另由 velocityEllipse 调节。
  velocitySpread: 0.3,
  // 离散水滴的基础质量损失（质量/秒），0 关闭蒸发。
  evaporate: 50,
  // 小于此质量时加速蒸发，0 关闭加速。
  smallDropMass: 1e3,
  // 额外蒸发倍率上限；小滴质量趋于 0 时总倍率趋于 1 + 此值。
  smallDropEvaporateBoost: 4,
  // 旧配置兼容字段；当前横飘由 lateralAcceleration 控制。
  xShifting: [0, 0.1],
  ...Ke,
  ...je
}), V = 32, _ = 12, Ye = 0.081;
function W(s, e, t, g = Math.hypot(s.velocity.x, s.velocity.y)) {
  const i = e.ellipseAspect + e.velocityEllipse * 2 / Math.PI * Math.atan(g * 4e-3), r = Ye * e.ellipseScale;
  t.x = Math.max(0.6, s.size.x * r / i - e.surfaceThreshold), t.y = Math.max(0.6, s.size.y * r * i - e.surfaceThreshold);
}
function We(s, e) {
  const t = Math.min(1, Math.max(0, (s - 1.5) / 4));
  return t * t * (3 - 2 * t) * Math.min(1, Math.max(0, e));
}
class He {
  pipeline;
  stampRamp;
  stampField;
  stampGroup;
  resolvePipeline;
  uniform;
  device;
  sampler;
  dataBuffer;
  tileBuffer;
  indexBuffer;
  group;
  data = new Float32Array(0);
  bounds = new Int32Array(0);
  counts = new Uint32Array(0);
  offsets = new Uint32Array(0);
  cursor = new Uint32Array(0);
  indices = new Uint32Array(0);
  uniforms = new Float32Array(16);
  stats = { drops: 0, references: 0, maxPerTile: 0, activeTiles: 0 };
  constructor(e, t, g) {
    this.device = e, this.sampler = g;
    const i = e.createShaderModule({ label: "metaball.wgsl", code: t }), r = GPUShaderStage.FRAGMENT, A = e.createBindGroupLayout({ entries: [
      { binding: 0, visibility: r, buffer: { type: "uniform" } },
      { binding: 1, visibility: r, buffer: { type: "read-only-storage" } },
      { binding: 2, visibility: r, buffer: { type: "read-only-storage" } },
      { binding: 3, visibility: r, buffer: { type: "read-only-storage" } },
      { binding: 4, visibility: r, sampler: { type: "filtering" } },
      { binding: 5, visibility: r, texture: { sampleType: "float" } }
    ] }), I = e.createPipelineLayout({ bindGroupLayouts: [A] }), n = { module: i, entryPoint: "vertexMain" }, C = { format: "rgba8unorm" };
    this.pipeline = e.createRenderPipeline({
      label: "Tiled metaball",
      layout: I,
      vertex: n,
      fragment: { module: i, entryPoint: "main", targets: [C] }
    }), this.resolvePipeline = e.createRenderPipeline({
      label: "Radial alpha and distortion map",
      layout: "auto",
      vertex: n,
      fragment: { module: i, entryPoint: "resolveStamp", targets: [C] }
    }), this.uniform = e.createBuffer({ size: this.uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }
  storage(e) {
    return this.group = void 0, this.device.createBuffer({ size: Math.max(16, e), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  }
  draw(e, t, g, i, r, A) {
    const I = Math.ceil(i / V), n = Math.ceil(r / V), C = I * n;
    if (this.data.length < Math.max(1, g.length) * _) {
      const c = Math.max(256, g.length * 2);
      this.data = new Float32Array(c * _), this.bounds = new Int32Array(c * 4), this.dataBuffer?.destroy(), this.dataBuffer = this.storage(this.data.byteLength);
    }
    this.counts.length !== C && (this.counts = new Uint32Array(C), this.offsets = new Uint32Array(C * 2), this.cursor = new Uint32Array(C), this.tileBuffer?.destroy(), this.tileBuffer = this.storage(this.offsets.byteLength)), this.counts.fill(0);
    let o = 0;
    const a = A.surfaceNoise + A.fusionRadius * Math.max(2, A.bodyBlend) + Math.abs(A.surfaceThreshold) + 4, u = Math.max(0, A.surfaceThreshold - 0.5), f = A.rearFilmStrength ?? 0, d = A.waterFilmRearRetention > 0;
    let l = !1;
    const h = { x: 0, y: 0 };
    for (const c of g) {
      if (c.destroied || !(c.mass > 0)) continue;
      const E = Math.hypot(c.velocity.x, c.velocity.y);
      W(c, A, h, E);
      const { x: k, y: S } = h, P = c.pos.x, D = r - c.pos.y;
      if (!Number.isFinite(P + D + k + S) || k < 0.01 || S < 0.01) continue;
      const H = k + u, J = S + u, de = f > 0 ? We(Math.min(H, J), f) : 0;
      let U = 0, X = 0, q = 0;
      if (de > 0) {
        const N = d ? Math.max(0, c.filmSupport - Math.hypot(c.rearFilmX, c.rearFilmY)) : 0, L = c.rearFilmX + c.filmContactX * N, ve = c.rearFilmY + c.filmContactY * N, we = L / H, be = -ve / J, Ce = Math.hypot(we, be);
        Ce > 0 && (U = de * Math.min(1, Math.hypot(L, ve)), X = we / Ce, q = be / Ce);
      }
      const ue = 1.34 * U * X * H, pe = 1.34 * U * q * J, fe = 0.35 * U * Math.abs(q) * H, me = 0.35 * U * Math.abs(X) * J, ie = Math.max(0, Math.floor((P - k - a - fe + Math.min(0, ue)) / V)), re = Math.min(I - 1, Math.floor((P + k + a + fe + Math.max(0, ue)) / V)), Ae = Math.max(0, Math.floor((D - S - a - me + Math.min(0, pe)) / V)), se = Math.min(n - 1, Math.floor((D + S + a + me + Math.max(0, pe)) / V));
      if (ie > re || Ae > se) continue;
      const T = o * _, Z = o * 4;
      this.data[T] = P, this.data[T + 1] = D, this.data[T + 2] = k, this.data[T + 3] = S, this.data[T + 4] = E > 1e-3 ? c.velocity.x / E : 0, this.data[T + 5] = E > 1e-3 ? -c.velocity.y / E : 1, this.data[T + 6] = c.seed, this.data[T + 7] = c.seedLat, this.data[T + 8] = c.travel, this.data[T + 9] = c.size.x, this.data[T + 10] = U * X, this.data[T + 11] = U * q, this.bounds[Z] = ie, this.bounds[Z + 1] = re, this.bounds[Z + 2] = Ae, this.bounds[Z + 3] = se;
      for (let N = Ae; N <= se; N++) for (let L = ie; L <= re; L++) this.counts[N * I + L]++;
      l ||= U > 0, o++;
    }
    let p = 0, m = 0, v = 0;
    for (let c = 0; c < C; c++)
      this.offsets[c * 2] = p, this.offsets[c * 2 + 1] = this.counts[c], this.cursor[c] = p, p += this.counts[c], m = Math.max(m, this.counts[c]), this.counts[c] && v++;
    this.indices.length < Math.max(1, p) && (this.indices = new Uint32Array(Math.max(256, p * 2)), this.indexBuffer?.destroy(), this.indexBuffer = this.storage(this.indices.byteLength));
    for (let c = 0; c < o; c++) {
      const E = c * 4;
      for (let k = this.bounds[E + 2]; k <= this.bounds[E + 3]; k++) for (let S = this.bounds[E]; S <= this.bounds[E + 1]; S++) this.indices[this.cursor[k * I + S]++] = c;
    }
    const M = A.frontAngle * Math.PI / 180;
    if (!this.stampRamp) {
      const { size: c, pixels: E } = Le();
      this.stampRamp = this.device.createTexture({
        label: "Stylized RG ramp",
        size: [c, c],
        format: "rgba8unorm",
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING
      }), this.device.queue.writeTexture({ texture: this.stampRamp }, E, { bytesPerRow: c * 4 }, [c, c]);
    }
    this.uniforms.set([
      i,
      r,
      I,
      V,
      A.fusionRadius,
      A.surfaceThreshold,
      A.surfaceNoise,
      A.surfaceFrequency,
      Math.cos(M),
      Math.cos(Math.min(Math.PI, M + 20 * Math.PI / 180)),
      A.frontReduce,
      A.noiseFlow,
      A.bodyBlend,
      Number(l),
      0,
      0
    ]);
    const y = this.device.queue;
    y.writeBuffer(this.uniform, 0, this.uniforms), o && y.writeBuffer(this.dataBuffer, 0, this.data.buffer, 0, o * _ * Float32Array.BYTES_PER_ELEMENT), y.writeBuffer(this.tileBuffer, 0, this.offsets), p && y.writeBuffer(this.indexBuffer, 0, this.indices.buffer, 0, p * 4), this.group || (this.group = this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: this.uniform } },
      { binding: 1, resource: { buffer: this.dataBuffer } },
      { binding: 2, resource: { buffer: this.tileBuffer } },
      { binding: 3, resource: { buffer: this.indexBuffer } },
      { binding: 4, resource: this.sampler },
      { binding: 5, resource: this.stampRamp.createView() }
    ] }));
    const w = (c) => ({
      view: c.createView(),
      loadOp: "clear",
      storeOp: "store",
      clearValue: [0, 0, 0, 0]
    });
    (this.stampField?.width !== i || this.stampField.height !== r) && (this.stampField?.destroy(), this.stampField = this.device.createTexture({
      label: "Actual drop silhouettes and RG ramp",
      size: [i, r],
      format: "rgba8unorm",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    }), this.stampGroup = void 0);
    const b = e.beginRenderPass({ label: "Tiled metaball", colorAttachments: [w(this.stampField)] });
    b.setPipeline(this.pipeline), b.setBindGroup(0, this.group), b.draw(3), b.end(), this.stampGroup ??= this.device.createBindGroup({ layout: this.resolvePipeline.getBindGroupLayout(0), entries: [
      { binding: 4, resource: this.sampler },
      { binding: 6, resource: this.stampField.createView() }
    ] });
    const B = e.beginRenderPass({ label: "Radial alpha and distortion map", colorAttachments: [w(t)] });
    B.setPipeline(this.resolvePipeline), B.setBindGroup(0, this.stampGroup), B.draw(3), B.end(), this.stats = { drops: o, references: p, maxPerTile: m, activeTiles: v };
  }
  destroy() {
    this.stampRamp?.destroy(), this.stampField?.destroy();
    for (const e of [this.uniform, this.dataBuffer, this.tileBuffer, this.indexBuffer]) e?.destroy();
  }
}
const x = 4, Ie = 0.06, R = x ** 2, $ = 1e-4, Me = 0.24, Je = 0.45;
class O {
  indices;
  present;
  size = 0;
  constructor(e) {
    this.indices = new Uint32Array(e), this.present = new Uint8Array(e);
  }
  add(e) {
    this.present[e] || (this.present[e] = 1, this.indices[this.size++] = e);
  }
  clear() {
    for (let e = 0; e < this.size; e += 1) this.present[this.indices[e]] = 0;
    this.size = 0;
  }
}
class Xe {
  width = 0;
  height = 0;
  columns = 0;
  rows = 0;
  revision = 0;
  // 每次推进完成后发布一版膜面。留水与回吸仍即时入账。
  surfaceRevision = 0;
  mass = new Float64Array(0);
  next = new Float64Array(0);
  poolAge = new Float32Array(0);
  beadAfter = new Float32Array(0);
  shelter = new Float32Array(0);
  elapsed = 0;
  active = new O(0);
  nextActive = new O(0);
  candidates = new Uint32Array(0);
  candidateCount = 0;
  downFactor = new Float64Array(0);
  neighbors = new Uint8Array(0);
  // 有效邻格的位标记：1 左，2 右，4 下。
  pixels = new Uint8Array(0);
  dirtyPixels = new O(0);
  encodedRevision = -1;
  totals = { deposited: 0, absorbed: 0, evaporated: 0, condensed: 0, drained: 0, beaded: 0, drops: 0 };
  get wet() {
    return this.active.size > 0;
  }
  get totalMass() {
    let e = 0;
    for (let t = 0; t < this.active.size; t += 1) e += this.mass[this.active.indices[t]];
    return e;
  }
  resize(e, t) {
    this.width = e, this.height = t;
    const g = Math.max(1, Math.ceil(e / x)), i = Math.max(1, Math.ceil(t / x));
    if (g === this.columns && i === this.rows) return;
    const r = new Float64Array(g * i), A = new Float32Array(r.length), I = new Float32Array(r.length), n = new O(r.length);
    for (let C = 0; C < this.active.size; C += 1) {
      const o = this.active.indices[C], a = o % this.columns, u = Math.floor(o / this.columns);
      if (a < g && u < i) {
        const f = u * g + a;
        r[f] = this.mass[o], A[f] = this.poolAge[o], I[f] = this.beadAfter[o], n.add(f);
      } else
        this.totals.drained += this.mass[o];
    }
    this.columns = g, this.rows = i, this.mass = r, this.next = new Float64Array(r.length), this.poolAge = A, this.beadAfter = I, this.shelter = new Float32Array(r.length), this.active = n, this.nextActive = new O(r.length), this.candidates = new Uint32Array(r.length), this.candidateCount = 0, this.downFactor = new Float64Array(r.length), this.neighbors = new Uint8Array(r.length);
    for (let C = 0; C < i; C += 1)
      for (let o = 0; o < g; o += 1) {
        const a = C * g + o, u = ((Math.imul(o ^ C >> 1, 2654435761) ^ Math.imul(C, 1597334677)) >>> 24) / 255;
        this.downFactor[a] = 0.24 + 0.76 * u, this.neighbors[a] = +(o > 0) | +(o + 1 < g) << 1 | +(C + 1 < i) << 2;
      }
    this.pixels = new Uint8Array(r.length), this.dirtyPixels = new O(r.length), this.encodedRevision = -1, this.revision += 1, this.surfaceRevision += 1;
  }
  stamp(e, t, g) {
    if (e < 0 || e >= this.width || t < 0 || t >= this.height) return 0;
    const i = e / x - 0.5, r = t / x - 0.5, A = Math.floor(i), I = Math.floor(r), n = i - A, C = r - I;
    let o = 0;
    for (let a = 0; a <= 1; a += 1) {
      const u = I + a;
      if (!(u < 0 || u >= this.rows))
        for (let f = 0; f <= 1; f += 1) {
          const d = A + f;
          if (d < 0 || d >= this.columns) continue;
          const l = g * (f ? n : 1 - n) * (a ? C : 1 - C);
          if (l <= 0) continue;
          const h = u * this.columns + d;
          this.mass[h] += l, this.active.add(h), this.encodedRevision >= 0 && this.dirtyPixels.add(h), o += l;
        }
    }
    return o;
  }
  /** 把给定质量分摊到扫过的连续路径。画布外的份额退给调用方。 */
  depositTrail(e, t, g, i, r, A) {
    if (!(A > 0)) return 0;
    const I = g - e, n = i - t, C = Math.hypot(I, n), o = Math.max(1, Math.ceil(C / (x * 0.5))), a = A / o, u = C > 0 ? -n / C * r : r, f = C > 0 ? I / C * r : 0, d = Math.max(1, Math.ceil(2 * r / (x * 0.65)));
    let l = 0;
    for (let p = 0; p < d; p += 1) {
      const m = 2 * (p + 0.5) / d - 1;
      l += (1 - m * m) ** 2;
    }
    let h = 0;
    for (let p = 0; p < o; p += 1) {
      const m = (p + 0.5) / o, v = e + I * m, M = t + n * m;
      for (let y = 0; y < d; y += 1) {
        const w = 2 * (y + 0.5) / d - 1, b = (1 - w * w) ** 2 / l;
        h += this.stamp(v + w * u, M + w * f, b * a);
      }
    }
    return h > 0 && (this.totals.deposited += h, this.revision += 1), h;
  }
  /** 沿运动前缘吸收经过的薄水，每格在一次扫过中只结算一次。 */
  absorbTrail(e, t, g, i, r, A) {
    if (!this.wet || !(A > 0)) return 0;
    const I = g - e, n = i - t, C = I * I + n * n, o = r + x * 0.5, a = Math.max(0, Math.floor((Math.min(e, g) - o) / x)), u = Math.min(this.columns - 1, Math.floor((Math.max(e, g) + o) / x)), f = Math.max(0, Math.floor((Math.min(t, i) - o) / x)), d = Math.min(this.rows - 1, Math.floor((Math.max(t, i) + o) / x));
    let l = 0;
    for (let h = f; h <= d; h += 1)
      for (let p = a; p <= u; p += 1) {
        const m = h * this.columns + p;
        if (this.mass[m] <= 0) continue;
        const v = (p + 0.5) * x - e, M = (h + 0.5) * x - t, y = Math.min(1, Math.max(0, (v * I + M * n) / Math.max(C, 1e-6))), w = Math.max(0, 1 - ((v - I * y) ** 2 + (M - n * y) ** 2) / o ** 2), b = this.mass[m] * Math.min(1, A) * w;
        this.mass[m] -= b, b > 0 && this.encodedRevision >= 0 && this.dirtyPixels.add(m), l += b;
      }
    return l > 0 && (this.totals.absorbed += l, this.revision += 1), l;
  }
  forward(e, t) {
    t <= 0 || (this.next[e] += t, this.nextActive.add(e));
  }
  /** 标记本步贴近滴身的湿格，并返回接触区的加权平均厚度。 */
  shelterNear(e, t, g, i) {
    const r = Math.max(0, Math.floor((e - g) / x)), A = Math.min(this.columns - 1, Math.floor((e + g) / x)), I = Math.max(0, Math.floor((t - g) / x)), n = Math.min(this.rows - 1, Math.floor((t + g) / x));
    let C = 0, o = 0;
    for (let a = I; a <= n; a += 1) {
      const u = (a + 0.5) * x - t;
      for (let f = r; f <= A; f += 1) {
        const d = (f + 0.5) * x - e, l = Math.max(0, 1 - (d * d + u * u) / (g * g)) ** 2;
        if (l === 0) continue;
        const h = a * this.columns + f;
        o += l, C += this.mass[h] * l, this.mass[h] > 0 && (this.shelter[h] = Math.max(this.shelter[h], i * l));
      }
    }
    return C / (Math.max(o, 1e-6) * R);
  }
  step(e, t, g) {
    if (e <= 0 || (this.elapsed += e, !this.wet)) return;
    const i = -Math.max(0, t.waterFilmEvaporation) * e, r = -Math.expm1(i), A = Math.max(0, t.waterFilmCondensation) * R * e, I = Math.max(0, t.waterFilmFlow) * e;
    for (let d = 0; d < this.active.size; d += 1) {
      const l = this.active.indices[d], h = this.mass[l], p = h / R, m = 1 - this.shelter[l];
      this.shelter[l] = 0;
      const v = h * (m === 1 ? r : -Math.expm1(i * m)), M = A * m * Math.min(1, p / 0.12) * Math.max(0, 1 - p / 2);
      this.totals.evaporated += v, this.totals.condensed += M;
      const y = h - v + M, w = p / (p + 0.18), b = this.neighbors[l], B = y * Math.min(0.42, I * w ** 2 * this.downFactor[l]), c = B > $ ? B : 0;
      b & 4 ? this.forward(l + this.columns, c) : this.totals.drained += c;
      const E = Math.min(0.16, I * 0.13 * w), k = b & 1 ? Math.min(y * E, Math.max(0, h - this.mass[l - 1]) * E) : 0, S = b & 2 ? Math.min(y * E, Math.max(0, h - this.mass[l + 1]) * E) : 0, P = k > $ ? k : 0, D = S > $ ? S : 0;
      P > 0 && this.forward(l - 1, P), D > 0 && this.forward(l + 1, D), this.forward(l, y - c - P - D);
    }
    const n = this.mass;
    this.mass = this.next, this.next = n;
    const C = this.active;
    this.active = this.nextActive, this.nextActive = C;
    for (let d = 0; d < C.size; d += 1) {
      const l = C.indices[d];
      this.next[l] = 0, C.present[l] = 0, this.active.present[l] || (this.pixels[l] = 0);
    }
    C.size = 0;
    const o = this.encodedRevision >= 0;
    o && this.dirtyPixels.clear();
    const a = t.waterFilmDropMass, u = Math.max(a * 0.12, R * 0.18);
    this.candidateCount = 0;
    let f = 0;
    for (let d = 0; d < this.active.size; d += 1) {
      const l = this.active.indices[d], h = this.mass[l];
      if (h <= 0 || r > 0 && h <= $) {
        this.totals.evaporated += h, this.mass[l] = 0, this.poolAge[l] = 0, this.active.present[l] = 0, this.pixels[l] = 0;
        continue;
      }
      this.active.indices[f++] = l, a > 0 && this.beadAfter[l] <= this.elapsed && (h >= u ? this.candidates[this.candidateCount++] = l : this.poolAge[l] = 0), o && (this.pixels[l] = Math.round(255 * Math.sqrt(Math.min(1, h / (R * 1.2)))));
    }
    this.active.size = f, a > 0 && this.formDrops(e, a, g), this.revision += 1, this.surfaceRevision += 1, o && (this.encodedRevision = this.revision);
  }
  formDrops(e, t, g) {
    const i = Math.max(t * 0.12, R * 0.18), r = R * 0.03;
    let A = 0, I = 0;
    for (let n = 0; n < this.candidateCount; n += 1) {
      const C = this.candidates[n];
      if (this.beadAfter[C] > this.elapsed) continue;
      const o = this.mass[C];
      if (o < i) {
        this.poolAge[C] = 0;
        continue;
      }
      const a = C % this.columns, u = Math.floor(C / this.columns), f = Math.max(0, a - 1), d = Math.min(this.columns - 1, a + 1), l = Math.max(0, u - 1), h = Math.min(this.rows - 1, u + 1);
      let p = !0, m = 0;
      for (let w = l; w <= h; w += 1)
        for (let b = f; b <= d; b += 1) {
          const B = w * this.columns + b, c = this.mass[B];
          (c > o || c === o && B < C) && (p = !1), m += Math.max(0, c - r);
        }
      if (!p || m < t) {
        this.poolAge[C] = 0;
        continue;
      }
      if (this.poolAge[C] = Math.min(Me, this.poolAge[C] + e), this.poolAge[C] < Me - 1e-6 || A >= 4 || I >= 12) continue;
      I += 1;
      const v = Math.min(this.width - 0.01, (a + 0.5) * x), M = Math.min(this.height - 0.01, (u + 0.5) * x);
      if (!g(v, M, t)) continue;
      const y = t / m;
      for (let w = l; w <= h; w += 1)
        for (let b = f; b <= d; b += 1) {
          const B = w * this.columns + b;
          this.mass[B] -= Math.max(0, this.mass[B] - r) * y, this.encodedRevision >= 0 && (this.pixels[B] = Math.round(255 * Math.sqrt(Math.min(1, this.mass[B] / (R * 1.2))))), this.poolAge[B] = 0;
        }
      for (let w = Math.max(0, u - 3); w <= Math.min(this.rows - 1, u + 3); w += 1)
        for (let b = Math.max(0, a - 3); b <= Math.min(this.columns - 1, a + 3); b += 1) {
          const B = w * this.columns + b;
          this.beadAfter[B] = this.elapsed + Je, this.poolAge[B] = 0;
        }
      this.totals.beaded += t, this.totals.drops += 1, A += 1;
    }
  }
  /** R8 只给着色器读取，水量和蒸发一直在浮点网格里计算。 */
  encodedThickness() {
    if (this.encodedRevision === this.revision) return this.pixels;
    const e = this.encodedRevision < 0 ? this.active : this.dirtyPixels;
    for (let t = 0; t < e.size; t += 1) {
      const g = e.indices[t];
      this.pixels[g] = Math.round(255 * Math.sqrt(Math.min(1, this.mass[g] / (R * 1.2))));
    }
    return this.dirtyPixels.clear(), this.encodedRevision = this.revision, this.pixels;
  }
}
async function qe(s, e) {
  e?.throwIfAborted();
  const t = (async () => {
    const g = typeof s == "string" ? await fetch(s, { signal: e }).then((i) => {
      if (!i.ok) throw new Error(`背景加载失败：HTTP ${i.status}`);
      return i.blob();
    }) : s;
    return e?.throwIfAborted(), createImageBitmap(g);
  })();
  return e ? new Promise((g, i) => {
    const r = () => {
      e.removeEventListener("abort", r), i(e.reason);
    };
    e.addEventListener("abort", r, { once: !0 }), e.aborted && r(), t.then((A) => {
      e.removeEventListener("abort", r), e.aborted ? A.close() : g(A);
    }, (A) => {
      e.removeEventListener("abort", r), i(A);
    });
  }) : t;
}
function Ze(s, e, t) {
  return s <= 0 || t <= 0 ? 1 : Math.pow(Math.min(1, Math.max(1e-4, e)), t / s);
}
function Q(s, e, t, g, i = "rgba8unorm", r = 0) {
  return { texture: s.createTexture({
    label: e,
    size: [Math.max(1, t), Math.max(1, g)],
    format: i,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | r
  }), width: Math.max(1, t), height: Math.max(1, g), format: i };
}
function Ee(s) {
  s?.texture.destroy();
}
function ne() {
  return Promise.resolve().then(() => bt).then((s) => s.SHADER_CODES);
}
class _e {
  blitBuffers = [];
  blitCursor = 0;
  metaball;
  canvas;
  options;
  width;
  height;
  /** 设备丢失回调：由门面接到实例级 onError；不派发全局事件。 */
  onDeviceLost;
  backgroundDirty;
  backgroundBlurKey;
  wrapModeKey;
  device;
  context;
  format;
  clampSampler;
  backgroundSampler;
  blitPipeline;
  mistAccumulatePipeline;
  dropletPipeline;
  erasePipeline;
  eraseMistPipeline;
  envBakePipeline;
  mergedComposePipeline;
  waterFilmPipeline;
  blurRenderer;
  quadBuffer;
  dropletUniformBuffer;
  eraseUniformBuffer;
  mistEraseUniformBuffer;
  composeUniformBuffer;
  envBakeUniformBuffer;
  defaultTexture;
  microdropStamp;
  originalBackground;
  backgroundCompositor = null;
  backgroundCompositorLoading = null;
  compositionActive = !1;
  compositionGeneration = 0;
  background;
  raindropComposeTex;
  waterFilmThickness;
  waterFilmSurface;
  waterFilmSurfaceTexture;
  waterFilmBakeGroup;
  waterFilmSource;
  waterFilmRevision = -1;
  waterFilmSurfaceRevision = -1;
  dropletTexture;
  mistTexture;
  blurryBackground;
  mistBackground;
  envTexture;
  envBakeKey = "";
  constructor(e) {
    this.canvas = e.canvas, this.options = e, this.width = Math.max(1, e.width), this.height = Math.max(1, e.height), this.backgroundDirty = !0, this.backgroundBlurKey = "", this.wrapModeKey = "";
  }
  async loadAssets() {
    if (!navigator.gpu) throw new Error("当前浏览器没有启用 WebGPU，请使用新版 Chrome 或 Edge。");
    const e = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!e) throw new Error("无法获取 WebGPU 适配器，请检查浏览器和显卡驱动。");
    this.device = await e.requestDevice(), this.device.addEventListener("uncapturederror", (g) => {
      console.error("WebGPU uncaptured error:", g.error?.message || g.error);
    }), this.device.lost.then((g) => {
      g.reason !== "destroyed" && this.onDeviceLost?.(`WebGPU device lost: ${g.message}`);
    }), this.context = this.canvas.getContext("webgpu"), this.format = navigator.gpu.getPreferredCanvasFormat(), this.context.configure({ device: this.device, format: this.format, alphaMode: this.options.transparentBackground ? "premultiplied" : "opaque" }), this.clampSampler = this.device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
      mipmapFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge"
    }), this.createBackgroundSampler(), await this.createPipelines(), this.createBuffers(), this.createDefaultTexture(), await this.loadMicrodropStamp(), this.device.pushErrorScope("validation"), this.metaball = new He(this.device, (await ne()).metaball, this.clampSampler);
    const t = await this.device.popErrorScope();
    if (t) throw new Error(t.message);
    this.createSizedTargets(), await this.reloadBackground();
  }
  async createPipelines() {
    const e = [
      "2d-vert",
      "2d-frag",
      "blur",
      "compose",
      "env-bake",
      "water-film-surface",
      "droplet-vert",
      "droplet",
      "erase"
    ], t = await ne(), g = e.map((a) => {
      const u = t[a];
      if (u === void 0) throw new Error(`WGSL 加载失败：${a} 未包含在内嵌注册表`);
      return [a, u];
    }), i = Object.fromEntries(
      g.map(([a, u]) => [
        a,
        this.device.createShaderModule({ label: `${a}.wgsl`, code: u })
      ])
    );
    this.device.pushErrorScope("validation");
    const r = { module: i["2d-vert"], entryPoint: "main" }, A = { topology: "triangle-list" }, I = (a) => ({
      module: a,
      entryPoint: "main",
      buffers: [{
        arrayStride: 16,
        attributes: [{ shaderLocation: 0, offset: 0, format: "float32x4" }]
      }]
    }), n = (a, u, f, d, l, h = "main") => this.device.createRenderPipeline({
      label: a,
      layout: "auto",
      vertex: u,
      fragment: {
        module: f,
        entryPoint: h,
        targets: [{ format: d, ...l ? { blend: l } : {} }]
      },
      primitive: A
    });
    this.blitPipeline = n("2d-frag RGBA", r, i["2d-frag"], "rgba8unorm"), this.mistAccumulatePipeline = n(
      "MistAccumulate",
      r,
      i["2d-frag"],
      "r8unorm",
      {
        color: { srcFactor: "one", dstFactor: "one" },
        alpha: { srcFactor: "one", dstFactor: "one" }
      }
    ), this.dropletPipeline = n("Microdrops", I(i["droplet-vert"]), i.droplet, "rgba8unorm", {
      color: { srcFactor: "one-minus-dst", dstFactor: "one-minus-src" },
      alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" }
    });
    const C = {
      color: { srcFactor: "zero", dstFactor: "one-minus-src-alpha" },
      alpha: { srcFactor: "zero", dstFactor: "one-minus-src-alpha" }
    };
    this.erasePipeline = n("RaindropErase RGBA", r, i.erase, "rgba8unorm", C), this.eraseMistPipeline = n("RaindropErase mist", r, i.erase, "r8unorm", C), this.envBakePipeline = n("EnvBake", r, i["env-bake"], "r8unorm"), this.waterFilmPipeline = n("Water film surface", r, i["water-film-surface"], "rgba16float"), this.mergedComposePipeline = n(
      "MergedBackgroundMistDrops",
      r,
      i.compose,
      this.format,
      void 0,
      "mainMerged"
    ), this.blurRenderer = new Ge(this, i["2d-vert"], i.blur);
    const o = await this.device.popErrorScope();
    if (o) throw new Error(`WebGPU 管线创建失败：${o.message}`);
  }
  createBuffers() {
    this.quadBuffer = this.device.createBuffer({
      label: "MeshBuilder.quad equivalent",
      size: 96,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
    }), this.device.queue.writeBuffer(this.quadBuffer, 0, new Float32Array([
      -0.5,
      -0.5,
      0,
      1,
      0.5,
      -0.5,
      1,
      1,
      -0.5,
      0.5,
      0,
      0,
      -0.5,
      0.5,
      0,
      0,
      0.5,
      -0.5,
      1,
      1,
      0.5,
      0.5,
      1,
      0
    ])), this.dropletUniformBuffer = this.uniformBuffer("Droplet uniforms", 48), this.eraseUniformBuffer = this.uniformBuffer("Erase uniforms", 16), this.mistEraseUniformBuffer = this.uniformBuffer("Erase uniforms (mist)", 16), this.composeUniformBuffer = this.uniformBuffer("Compose uniforms", 128), this.envBakeUniformBuffer = this.uniformBuffer("Env bake uniforms", 16);
  }
  uniformBuffer(e, t) {
    return this.device.createBuffer({
      label: e,
      size: t,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
  }
  createDefaultTexture() {
    const e = this.device.createTexture({
      label: "Default white texture",
      size: [1, 1],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });
    this.device.queue.writeTexture(
      { texture: e },
      new Uint8Array([255, 255, 255, 255]),
      { bytesPerRow: 4 },
      [1, 1]
    ), this.defaultTexture = { texture: e, width: 1, height: 1 };
  }
  async loadMicrodropStamp() {
    const { default: e } = await Promise.resolve().then(() => yt), t = await fetch(e);
    if (!t.ok) throw new Error(`微滴贴图加载失败：HTTP ${t.status}`);
    const g = await createImageBitmap(await t.blob(), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none"
    });
    try {
      const { width: i, height: r } = g, I = (typeof OffscreenCanvas == "function" ? new OffscreenCanvas(i, r) : Object.assign(document.createElement("canvas"), { width: i, height: r })).getContext("2d", { willReadFrequently: !0 });
      I.drawImage(g, 0, 0);
      const { data: n } = I.getImageData(0, 0, i, r);
      this.microdropStamp = this.device.createTexture({
        label: "Microdrop RG + alpha",
        size: [i, r],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
      }), this.device.queue.writeTexture(
        { texture: this.microdropStamp },
        new Uint8Array(n.buffer, n.byteOffset, n.byteLength),
        { bytesPerRow: i * 4 },
        [i, r]
      );
    } finally {
      g.close();
    }
  }
  createSizedTargets() {
    for (const e of [
      this.background,
      this.raindropComposeTex,
      this.dropletTexture,
      this.mistTexture,
      this.blurryBackground,
      this.mistBackground,
      this.envTexture
    ]) Ee(e);
    this.background = Q(this.device, "background", this.width, this.height), this.raindropComposeTex = Q(this.device, "raindropComposeTex", this.width, this.height, "rgba8unorm", GPUTextureUsage.COPY_SRC), this.dropletTexture = Q(this.device, "dropletTexture (persistent)", this.width, this.height), this.mistTexture = Q(this.device, "mistTexture R8 (persistent)", this.width, this.height, "r8unorm"), this.blurryBackground = Q(this.device, "blurryBackground", this.width, this.height), this.mistBackground = Q(this.device, "mistBackground", this.width, this.height), this.envTexture = Q(this.device, "virtualEnvironment (baked, half-res)", Math.ceil(this.width / 2), Math.ceil(this.height / 2), "r8unorm"), this.backgroundDirty = !0, this.backgroundBlurKey = "", this.envBakeKey = "";
  }
  async reloadBackground() {
    const e = this.options.background;
    if (!e) {
      this.originalBackground = this.defaultTexture, this.backgroundDirty = !0;
      return;
    }
    await this.setBackground(e);
  }
  /** 首次使用动态合成时再分配 GPU 资源。 */
  async initializeBackgroundComposition() {
    if (this.backgroundCompositor) return;
    if (this.backgroundCompositorLoading) return this.backgroundCompositorLoading;
    const e = this.compositionGeneration;
    this.backgroundCompositorLoading = (async () => {
      const t = await he.create(this.device, (await ne())["background-compose"]);
      if (e !== this.compositionGeneration)
        throw t.destroy(), new Error("背景合成初始化已取消");
      this.backgroundCompositor = t;
    })();
    try {
      await this.backgroundCompositorLoading;
    } finally {
      this.backgroundCompositorLoading = null;
    }
  }
  setBackgroundComposition(e) {
    if (!this.backgroundCompositor) throw new Error("需先初始化 GPU 背景合成器");
    this.backgroundCompositor.update(e), this.compositionActive = !0, this.backgroundDirty = !0;
  }
  /** 动态背景入口：同尺寸复用纹理，仅新背景帧触发裁切/模糊。 */
  setBackgroundFrame(e) {
    this.compositionActive = !1;
    const t = e instanceof HTMLVideoElement ? e.videoWidth : e.width, g = e instanceof HTMLVideoElement ? e.videoHeight : e.height;
    !t || !g || ((!this.originalBackground || this.originalBackground === this.defaultTexture || this.originalBackground.width !== t || this.originalBackground.height !== g) && (this.originalBackground && this.originalBackground !== this.defaultTexture && this.originalBackground.texture.destroy(), this.originalBackground = {
      width: t,
      height: g,
      texture: this.device.createTexture({
        label: "Dynamic background frame",
        size: [t, g],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
      })
    }), this.device.queue.copyExternalImageToTexture(
      { source: e },
      { texture: this.originalBackground.texture },
      [t, g]
    ), this.backgroundDirty = !0);
  }
  /** 解码后仅允许当前换源事务提交纹理。 */
  async setBackground(e, t, g) {
    const i = await qe(e, g);
    if (t && !t())
      throw i.close(), new Error("背景加载已取消");
    const r = this.device.createTexture({
      label: "Original background",
      size: [i.width, i.height],
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });
    if (this.device.queue.copyExternalImageToTexture(
      { source: i },
      { texture: r },
      [i.width, i.height]
    ), t && !t())
      throw r.destroy(), i.close(), new Error("背景加载已取消");
    this.originalBackground && this.originalBackground !== this.defaultTexture && this.originalBackground.texture.destroy(), this.originalBackground = { texture: r, width: i.width, height: i.height }, i.close(), this.compositionActive = !1, this.options.background = e, this.backgroundDirty = !0;
  }
  resize(e = this.options.width, t = this.options.height) {
    this.width = Math.max(1, Math.floor(e)), this.height = Math.max(1, Math.floor(t)), this.options.width = this.width, this.options.height = this.height, this.canvas.width = this.width, this.canvas.height = this.height, this.context.configure({ device: this.device, format: this.format, alphaMode: this.options.transparentBackground ? "premultiplied" : "opaque" }), this.createSizedTargets();
  }
  // 画布物理尺寸使用 CSS 尺寸乘以受限的设备像素比。
  resizeToDisplaySize() {
    const e = this.canvas.getBoundingClientRect(), t = Math.min(window.devicePixelRatio || 1, 1.5), g = Math.max(1, Math.round(e.width * t)), i = Math.max(1, Math.round(e.height * t));
    return g === this.width && i === this.height ? !1 : (this.resize(g, i), !0);
  }
  createBackgroundSampler() {
    const t = {
      clamp: "clamp-to-edge",
      repeat: "repeat",
      mirror: "mirror-repeat"
    }[this.options.backgroundWrapMode] || "clamp-to-edge";
    this.backgroundSampler = this.device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
      mipmapFilter: "linear",
      addressModeU: t,
      addressModeV: t
    }), this.wrapModeKey = this.options.backgroundWrapMode;
  }
  // 同帧多个 blit 分别占用 uniform 槽，以免覆盖。
  blitUniform(e = [1, 1, 1, 1], t = [0, 0, 1, 1]) {
    const g = this.blitCursor++, i = this.blitBuffers[g] ?? (this.blitBuffers[g] = this.uniformBuffer("Blit uniforms", 32));
    return this.device.queue.writeBuffer(i, 0, new Float32Array([...e, ...t])), i;
  }
  encodeBlit(e, t, g, i = [1, 1, 1, 1], r = [0, 0, 1, 1]) {
    const A = this.blitUniform(i, r), I = this.device.createBindGroup({
      layout: this.blitPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.clampSampler },
        { binding: 1, resource: t.texture.createView() },
        { binding: 2, resource: { buffer: A } }
      ]
    }), n = e.beginRenderPass({
      label: "2D blit",
      colorAttachments: [{
        view: g.texture.createView(),
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: "clear",
        storeOp: "store"
      }]
    });
    n.setPipeline(this.blitPipeline), n.setBindGroup(0, I), n.draw(3), n.end();
  }
  coverUVRect() {
    const e = this.originalBackground.width / this.originalBackground.height, t = this.width / this.height;
    if (e > t) {
      const i = t / e;
      return [(1 - i) / 2, 0, i, 1];
    }
    const g = e / t;
    return [0, (1 - g) / 2, 1, g];
  }
  blurBackground(e) {
    const t = this.compositionActive ? this.backgroundCompositor.output : this.originalBackground;
    this.encodeBlit(e, t, this.background, [1, 1, 1, 1], this.compositionActive ? [0, 0, 1, 1] : this.coverUVRect()), this.blurRenderer.blur(
      this.background,
      this.options.backgroundBlurSteps,
      this.blurryBackground,
      e
    ), this.options.mist && (this.options.mistBlurStep === this.options.backgroundBlurSteps ? this.encodeBlit(e, this.blurryBackground, this.mistBackground) : this.blurRenderer.blur(
      this.background,
      this.options.mistBlurStep,
      this.mistBackground,
      e
    )), this.backgroundDirty = !1, this.backgroundBlurKey = [
      this.width,
      this.height,
      this.options.backgroundBlurSteps,
      this.options.mistBlurStep,
      Number(this.options.mist)
    ].join(":");
  }
  bakeEnvironment(e) {
    this.device.queue.writeBuffer(
      this.envBakeUniformBuffer,
      0,
      new Float32Array([this.options.virtualEnvironmentScale, 0, 0, 0])
    );
    const t = this.device.createBindGroup({
      layout: this.envBakePipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.envBakeUniformBuffer } }]
    }), g = e.beginRenderPass({
      label: "EnvBake",
      colorAttachments: [{
        view: this.envTexture.texture.createView(),
        clearValue: { r: 0.5, g: 0, b: 0, a: 0 },
        loadOp: "clear",
        storeOp: "store"
      }]
    });
    g.setPipeline(this.envBakePipeline), g.setBindGroup(0, t), g.draw(3), g.end(), this.envBakeKey = [this.width, this.height, this.options.virtualEnvironmentScale].join(":");
  }
  drawDroplet(e, t) {
    const g = Math.floor(this.options.dropletsPerSeconds * t.dt);
    if (g <= 0) return;
    this.device.queue.writeBuffer(this.dropletUniformBuffer, 0, new Float32Array([
      this.width,
      this.height,
      ge(0, 133),
      0,
      0,
      0,
      this.width,
      this.height,
      ...this.options.dropletSize,
      0,
      0
    ]));
    const i = this.dropletPipeline, r = this.device.createBindGroup({
      layout: i.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.dropletUniformBuffer } },
        { binding: 1, resource: this.clampSampler },
        { binding: 2, resource: this.microdropStamp.createView() }
      ]
    }), A = e.beginRenderPass({
      label: "drawDroplet(time)",
      colorAttachments: [{
        view: this.dropletTexture.texture.createView(),
        loadOp: "load",
        storeOp: "store"
      }]
    });
    A.setPipeline(i), A.setBindGroup(0, r), A.setVertexBuffer(0, this.quadBuffer), A.draw(6, g), A.end();
  }
  drawMist(e, t) {
    if (!this.options.mist || t <= 0) return;
    const g = t / this.options.mistTime, i = this.blitUniform([g, 0, 0, 1]), r = this.device.createBindGroup({
      layout: this.mistAccumulatePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.clampSampler },
        { binding: 1, resource: this.defaultTexture.texture.createView() },
        { binding: 2, resource: { buffer: i } }
      ]
    }), A = e.beginRenderPass({
      label: "drawMist(dt)",
      colorAttachments: [{
        view: this.mistTexture.texture.createView(),
        loadOp: "load",
        storeOp: "store"
      }]
    });
    A.setPipeline(this.mistAccumulatePipeline), A.setBindGroup(0, r), A.draw(3), A.end();
  }
  drawRaindrops(e, t, g) {
    if (this.metaball.draw(e, this.raindropComposeTex.texture, t, this.width, this.height, this.options), g <= 0) return;
    const i = this.options.metaballEraserSize, r = Ze(this.options.dropletEvaporateTime, this.options.smoothRaindrop[0], g), A = ge(0, 133);
    this.device.queue.writeBuffer(
      this.eraseUniformBuffer,
      0,
      new Float32Array([...i, r, A])
    ), this.device.queue.writeBuffer(
      this.mistEraseUniformBuffer,
      0,
      new Float32Array([...i, 1, A])
    ), this.erase(e, this.dropletTexture, this.erasePipeline, this.eraseUniformBuffer), this.options.mist && this.erase(e, this.mistTexture, this.eraseMistPipeline, this.mistEraseUniformBuffer);
  }
  erase(e, t, g, i) {
    const r = this.device.createBindGroup({
      layout: g.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.clampSampler },
        { binding: 1, resource: this.raindropComposeTex.texture.createView() },
        { binding: 2, resource: { buffer: i } }
      ]
    }), A = e.beginRenderPass({
      label: `erase -> ${t.texture.label || t.format}`,
      colorAttachments: [{
        view: t.texture.createView(),
        loadOp: "load",
        storeOp: "store"
      }]
    });
    A.setPipeline(g), A.setBindGroup(0, r), A.draw(3), A.end();
  }
  drawBackgroundAndCompose(e) {
    this.wrapModeKey !== this.options.backgroundWrapMode && this.createBackgroundSampler();
    const t = this.context.getCurrentTexture().createView();
    this.device.queue.writeBuffer(this.composeUniformBuffer, 0, new Float32Array([
      this.width,
      this.height,
      1 / this.width,
      1 / this.height,
      // backgroundSize（占位）
      ...this.options.smoothRaindrop,
      // smoothRaindrop
      this.options.refractBase,
      this.options.refractScale,
      // refractParams
      ...this.options.raindropLightPos,
      // lightPos
      ...this.options.raindropDiffuseLight,
      0,
      this.options.localRefraction,
      this.options.chromaticAberration,
      this.options.flatBackgroundStrength,
      this.waterFilmRevision >= 0 ? this.options.waterFilmOpacity : 0,
      this.waterFilmThickness ? this.width / (this.waterFilmThickness.width * x) : 1,
      this.waterFilmThickness ? this.height / (this.waterFilmThickness.height * x) : 1,
      this.options.waterFilmFadeThreshold,
      1 / x,
      ...this.options.mistColor,
      Number(this.options.mist),
      Number(this.options.transparentBackground),
      0,
      0
    ]));
    const g = this.device.createBindGroup({
      layout: this.mergedComposePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.backgroundSampler },
        { binding: 1, resource: this.clampSampler },
        { binding: 2, resource: this.blurryBackground.texture.createView() },
        { binding: 3, resource: this.raindropComposeTex.texture.createView() },
        { binding: 4, resource: this.dropletTexture.texture.createView() },
        { binding: 5, resource: this.envTexture.texture.createView() },
        { binding: 6, resource: { buffer: this.composeUniformBuffer } },
        { binding: 9, resource: this.waterFilmSurface ?? this.defaultTexture.texture.createView() },
        { binding: 10, resource: this.mistBackground.texture.createView() },
        { binding: 11, resource: this.mistTexture.texture.createView() }
      ]
    }), i = e.beginRenderPass({
      label: "Background + mist + drops",
      colorAttachments: [{
        view: t,
        clearValue: { r: 0, g: 0, b: 0, a: this.options.transparentBackground ? 0 : 1 },
        loadOp: "clear",
        storeOp: "store"
      }]
    });
    i.setPipeline(this.mergedComposePipeline), i.setBindGroup(0, g), i.draw(3), i.end();
  }
  bakeWaterFilm(e, t, g) {
    if (t !== this.waterFilmSource && (this.waterFilmSource = t, this.waterFilmRevision = -1), !t?.wet) {
      this.waterFilmRevision = -1;
      return;
    }
    if (this.options.waterFilmOpacity <= 0 || this.waterFilmRevision === t.revision || !g && this.waterFilmRevision >= 0 && this.waterFilmSurfaceRevision === t.surfaceRevision) return;
    (this.waterFilmThickness?.width !== t.columns || this.waterFilmThickness.height !== t.rows) && (this.waterFilmThickness?.destroy(), this.waterFilmSurfaceTexture?.destroy(), this.waterFilmThickness = this.device.createTexture({
      label: "Water film thickness",
      size: [t.columns, t.rows],
      format: "r8unorm",
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING
    }), this.waterFilmSurfaceTexture = this.device.createTexture({
      label: "Water film slope and height",
      size: [t.columns, t.rows],
      format: "rgba16float",
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    }), this.waterFilmSurface = this.waterFilmSurfaceTexture.createView(), this.waterFilmBakeGroup = this.device.createBindGroup({
      layout: this.waterFilmPipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: this.waterFilmThickness.createView() }]
    })), this.device.queue.writeTexture(
      { texture: this.waterFilmThickness },
      t.encodedThickness(),
      { bytesPerRow: t.columns },
      [t.columns, t.rows]
    );
    const i = e.beginRenderPass({
      label: "Rebuild water film at grid resolution",
      colorAttachments: [{ view: this.waterFilmSurface, loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }]
    });
    i.setPipeline(this.waterFilmPipeline), i.setBindGroup(0, this.waterFilmBakeGroup), i.draw(3), i.end(), this.waterFilmRevision = t.revision, this.waterFilmSurfaceRevision = t.surfaceRevision;
  }
  render(e, t, g, i = !0) {
    this.blitCursor = 0;
    const r = this.device.createCommandEncoder({ label: "RaindropFX frame" });
    this.bakeWaterFilm(r, g, i), this.compositionActive && this.backgroundCompositor.encode(r);
    const A = [
      this.width,
      this.height,
      this.options.backgroundBlurSteps,
      this.options.mistBlurStep,
      Number(this.options.mist)
    ].join(":");
    (this.backgroundDirty || A !== this.backgroundBlurKey) && this.blurBackground(r), [this.width, this.height, this.options.virtualEnvironmentScale].join(":") !== this.envBakeKey && this.bakeEnvironment(r), this.drawDroplet(r, t), this.drawMist(r, t.dt), this.drawRaindrops(r, e, t.dt), this.drawBackgroundAndCompose(r), this.device.queue.submit([r.finish()]);
  }
  clearPersistent() {
    const e = this.device.createCommandEncoder({ label: "Clear persistent rain layers" });
    for (const t of [this.dropletTexture, this.mistTexture])
      e.beginRenderPass({
        colorAttachments: [{
          view: t.texture.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: "clear",
          storeOp: "store"
        }]
      }).end();
    this.device.queue.submit([e.finish()]);
  }
  destroy() {
    this.compositionGeneration += 1, this.backgroundCompositor?.destroy(), this.backgroundCompositor = null, this.compositionActive = !1;
    for (const e of this.blitBuffers) e.destroy();
    this.blitBuffers.length = 0, this.metaball?.destroy(), this.waterFilmThickness?.destroy(), this.waterFilmSurfaceTexture?.destroy(), this.waterFilmSource = void 0, this.blurRenderer?.destroy();
    for (const e of [this.dropletUniformBuffer, this.eraseUniformBuffer, this.mistEraseUniformBuffer, this.composeUniformBuffer, this.envBakeUniformBuffer]) e?.destroy();
    for (const e of [
      this.background,
      this.raindropComposeTex,
      this.dropletTexture,
      this.mistTexture,
      this.blurryBackground,
      this.mistBackground,
      this.envTexture
    ]) Ee(e);
    this.originalBackground && this.originalBackground !== this.defaultTexture && this.originalBackground.texture.destroy(), this.defaultTexture?.texture.destroy(), this.microdropStamp?.destroy(), this.quadBuffer?.destroy(), this.device?.destroy();
  }
}
function ke(s, e) {
  const t = Math.floor(s), g = Math.floor(e), i = s - t, r = e - g, A = i * i * (3 - 2 * i), I = r * r * (3 - 2 * r);
  return (ee(t, g) * (1 - A) + ee(t + 1, g) * A) * (1 - I) + (ee(t, g + 1) * (1 - A) + ee(t + 1, g + 1) * A) * I;
}
function ee(s, e) {
  const t = Math.sin(s * 127.1 + e * 311.7) * 43758.5453;
  return t - Math.floor(t);
}
const $e = 4;
class Se {
  pos;
  density;
  velocity;
  spread;
  destroied;
  grid;
  gridIdx;
  contact = { x: 0, y: 0, order: 0 };
  _mass;
  _size;
  simulator;
  seed = Math.random() * 1e3;
  seedLat = Math.random() * 1e3;
  slide = 0;
  travel = 0;
  rearFilmX = 0;
  rearFilmY = 0;
  // 湿痕方向使用世界坐标。
  filmContactX = 0;
  filmContactY = 0;
  filmSupport = 0;
  constructor(e, t, g, i = 1) {
    this.pos = t, this.density = i, this.velocity = F(0, 0), this.spread = F(e.options.initialSpread), this.destroied = !1, this.grid = void 0, this.gridIdx = void 0, this._mass = 0, this._size = F(0, 0), this.simulator = e, this.mass = (g * i) ** 2;
  }
  // 写入质量时同步更新两个半轴，保持密度和当前形变。
  get mass() {
    return this._mass;
  }
  set mass(e) {
    this._mass = e;
    const t = Math.sqrt(e) / this.density;
    this._size.x = (this.spread.x + 1) * t, this._size.y = (this.spread.y + 1) * t;
  }
  get size() {
    return this._size;
  }
  get options() {
    return this.simulator.options;
  }
  updateRaindrop(e) {
    const t = this.options, g = t.smallDropMass > 0 && t.smallDropEvaporateBoost > 0 ? 1 + t.smallDropEvaporateBoost * (1 - Math.min(1, this.mass / t.smallDropMass)) ** 2 : 1;
    if (this.mass = Math.max(0, this.mass - t.evaporate * g * e.dt), this.mass <= 0) {
      this.destroied = !0;
      return;
    }
    const i = t.gravity, r = Math.sqrt(this.mass) / this.density, A = Math.max(0, Math.cos(t.thetaRec * Math.PI / 180) - Math.cos(t.thetaAdv * Math.PI / 180)), I = t.surfaceTension * A * r / this.mass, n = Math.min(8, Math.max(1, Math.ceil(Math.abs(this.velocity.y) * e.dt * t.pinFrequency * 2))), C = e.dt / n;
    for (let a = 0; a < n; a++) {
      const u = t.pinAcceleration * ke(this.pos.x * t.pinFrequency, -this.pos.y * t.pinFrequency + this.seed), f = i * (1 - t.staticFriction) - I - u, d = Math.max(0, Math.min(1, (f + t.releaseWidth) / (2 * Math.max(1, t.releaseWidth)))), l = d * d * (3 - 2 * d);
      this.slide = l;
      const h = (1 - l) * 40;
      this.velocity.y = (this.velocity.y - C * (l * i * (1 - t.kineticFriction) + h * t.creepSpeed)) / (1 + C * h);
      const p = (ke(this.pos.x * 0.05, -this.pos.y * 0.05 + this.seedLat) - 0.5) * t.lateralAcceleration;
      this.velocity.x = (this.velocity.x + p * (0.3 + 0.7 * l) * C) / (1 + 3 * C), this.pos.x += this.velocity.x * C, this.pos.y += this.velocity.y * C, this.travel += Math.hypot(this.velocity.x, this.velocity.y) * C;
    }
    const o = this.simulator.options.velocitySpread * 2 * Math.atan(Math.abs(this.velocity.y * 5e-3)) / Math.PI;
    this.spread.y = Math.max(this.spread.y, o), this.spread.x *= Math.pow(this.simulator.options.shrinkRate, e.dt), this.spread.y *= Math.pow(this.simulator.options.shrinkRate, e.dt), this.mass = this.mass, this.updateRearFilm(e.dt);
  }
  updateRearFilm(e) {
    if (!(this.options.rearFilmStrength > 0)) {
      this.rearFilmX = this.rearFilmY = 0;
      return;
    }
    if (e <= 0) return;
    const t = Math.hypot(this.velocity.x, this.velocity.y), g = Math.min(1, Math.max(0, (t - 3) / 41)), i = g * g * (3 - 2 * g) * (0.55 + 0.45 * this.slide), r = Math.hypot(this.rearFilmX, this.rearFilmY), A = 1 - Math.exp(-e / (i > r ? 0.037 : 0.15)), I = -i / Math.max(t, 1e-6);
    this.rearFilmX += (this.velocity.x * I - this.rearFilmX) * A, this.rearFilmY += (this.velocity.y * I - this.rearFilmY) * A, i === 0 && Math.hypot(this.rearFilmX, this.rearFilmY) < 2e-3 && (this.rearFilmX = this.rearFilmY = 0);
  }
  merge(e) {
    const t = ce(Y(this.velocity, this.mass), Y(e.velocity, e.mass));
    this.mass += e.mass, this.velocity = xe(t, this.mass);
  }
  // 接触期间逐步转移质量，并将相应动量传给目标。
  drainTo(e, t, g, i = $e) {
    if (t <= 0) return;
    const r = this._mass * (1 - Math.exp(-t * g));
    if (r > 0) {
      const A = e.mass + r;
      e.velocity = xe(ce(Y(e.velocity, e.mass), Y(this.velocity, r)), A), e.mass = A, this.mass = this._mass - r;
    }
    this._mass < i && (e.merge(this), this.destroied = !0);
  }
}
class et {
  currentTime;
  nextSpawn;
  simulator;
  constructor(e) {
    this.currentTime = 0, this.nextSpawn = 0, this.simulator = e;
  }
  get interval() {
    return this.simulator.options.spawnInterval;
  }
  get size() {
    return this.simulator.options.spawnSize;
  }
  get spawnRect() {
    return this.simulator.options.viewport;
  }
  update(e) {
    return this.currentTime += e, this;
  }
  *trySpawn() {
    for (; this.currentTime >= this.nextSpawn; ) {
      const [e, t] = this.size, g = Math.max(1, this.simulator.options.averageMass ?? (e * e + e * t + t * t) / 3), i = Math.max(0, Math.min(0.95, this.simulator.options.massVariation ?? 0.4)), r = g * ge(1 - i, 1 + i), A = Math.sqrt(r), I = Ue(this.spawnRect);
      this.nextSpawn += ge(...this.interval), yield new Se(this.simulator, I, A);
    }
  }
  spawn(e, t, g = 1) {
    return new Se(this.simulator, e, t, g);
  }
}
function tt(s, e) {
  const t = s.contact, g = e.contact, i = Math.abs(s.pos.x - e.pos.x), r = Math.abs(s.pos.y - e.pos.y), A = t.x + g.x, I = t.y + g.y;
  if (i >= A || r >= I) return !1;
  if ((i / A) ** 2 + (r / I) ** 2 < 1) return !0;
  if (t.x * g.y === t.y * g.x) return !1;
  const n = i * i, C = r * r, o = t.x * t.x, a = t.y * t.y, u = g.x * g.x, f = g.y * g.y, d = (p) => {
    const m = 1 - p;
    return p * m * (n / (m * o + p * u) + C / (m * a + p * f));
  };
  let l = 0, h = 1;
  for (let p = 0; p < 16; p += 1) {
    const m = (2 * l + h) / 3, v = (l + 2 * h) / 3, M = d(m), y = d(v);
    if (M >= 1 || y >= 1) return !1;
    M < y ? l = m : h = v;
  }
  return d((l + h) / 2) < 1;
}
class gt extends Array {
  add(e) {
    const t = super.push(e);
    e.gridIdx = t - 1, e.grid = this;
  }
  delete(e) {
    const t = e.gridIdx;
    this[t] = this[this.length - 1], this[t].gridIdx = t, this.length -= 1, e.gridIdx = -1, e.grid = void 0;
  }
}
class Te {
  options;
  spawner;
  raindrops;
  grid;
  waterFilm = new Xe();
  dropWater = { rainfall: 0, evaporated: 0, drained: 0 };
  pendingFilmTime = 0;
  constructor(e) {
    this.options = Object.assign(e, { surfaceTension: e.surfaceTension ?? 35e3, thetaAdv: e.thetaAdv ?? 110, thetaRec: e.thetaRec ?? 70, staticFriction: e.staticFriction ?? 0.45, kineticFriction: e.kineticFriction ?? 0.1, pinAcceleration: e.pinAcceleration ?? 1050, pinFrequency: e.pinFrequency ?? 0.07, releaseWidth: e.releaseWidth ?? 260, creepSpeed: e.creepSpeed ?? 6, lateralAcceleration: e.lateralAcceleration ?? 15 }), this.spawner = new et(this), this.raindrops = [], this.grid = [], this.resize();
  }
  get gridSize() {
    return this.options.spawnSize[1] * 0.3;
  }
  resize() {
    const { x: e, y: t } = this.options.viewport.size, g = t - this.waterFilm.height;
    this.waterFilm.resize(e, t);
    const i = Math.ceil(e / this.gridSize), r = Math.ceil(t / this.gridSize);
    this.grid = Array.from({ length: i * r }, () => new gt());
    for (const A of this.raindrops)
      A.pos.y += g, A.grid = void 0, A.gridIdx = void 0, A.destroied || this.gridAtWorldPos(A.pos.x, A.pos.y)?.add(A);
  }
  gridAt(e, t) {
    if (e < 0 || t < 0 || e >= Math.ceil(this.options.viewport.size.x / this.gridSize) || t >= Math.ceil(this.options.viewport.size.y / this.gridSize)) return;
    const g = Math.ceil(
      (this.options.viewport.xMax - this.options.viewport.xMin) / this.gridSize
    ), i = t * g + e;
    if (!(i >= this.grid.length))
      return this.grid[i];
  }
  gridAtWorldPos(e, t) {
    return this.gridAt(...this.worldToGrid(e, t));
  }
  worldToGrid(e, t) {
    return [Math.floor(e / this.gridSize), Math.floor(t / this.gridSize)];
  }
  add(e) {
    this.raindrops.push(e);
    const t = this.gridAtWorldPos(e.pos.x, e.pos.y);
    t && t.add(e);
  }
  update(e) {
    if (this.raindrops.length < this.options.spawnLimit)
      for (const t of this.spawner.update(e.dt).trySpawn()) {
        if (this.raindrops.length >= this.options.spawnLimit) break;
        this.raindrops.push(t), this.dropWater.rainfall += t.mass;
      }
    this.raindropUpdate(e), this.collisionUpdate(e.dt);
    for (let t = 0; t < this.raindrops.length; t += 1)
      this.raindrops[t].destroied && (this.raindrops[t].grid?.delete(this.raindrops[t]), this.raindrops[t] = this.raindrops[this.raindrops.length - 1], this.raindrops.length -= 1, t -= 1);
    for (this.pendingFilmTime += e.dt; this.pendingFilmTime + 1e-9 >= Ie; )
      this.pendingFilmTime = Math.max(0, this.pendingFilmTime - Ie), this.advanceWaterFilm(Ie);
  }
  raindropUpdate(e) {
    const t = { x: 0, y: 0 };
    for (const g of this.raindrops) {
      if (g.destroied) continue;
      const i = g.pos.x, r = g.pos.y, A = g.mass;
      if (g.updateRaindrop(e), this.dropWater.evaporated += Math.max(0, A - g.mass), !g.destroied && e.dt > 0 && this.exchangeWaterFilm(g, i, r, t), !g.destroied && g.pos.y < -100 && (this.dropWater.drained += g.mass, g.destroied = !0), g.destroied) continue;
      const [I, n] = this.worldToGrid(g.pos.x, g.pos.y), C = this.gridAt(I, n);
      C !== g.grid && (g.grid?.delete(g), C?.add(g), g.grid = C);
    }
  }
  exchangeWaterFilm(e, t, g, i = { x: 0, y: 0 }) {
    const r = this.options, A = this.waterFilm;
    if (r.waterFilmDeposit <= 0 && (!A.wet || r.waterFilmPickup <= 0)) return;
    const I = e.pos.x - t, n = g - e.pos.y, C = Math.hypot(I, n);
    if (C < 0.02) return;
    const o = I / C, a = n / C;
    W(e, r, i);
    const u = Math.max(0, r.surfaceThreshold - 0.5), f = i.x + u, d = i.y + u, l = 1 / Math.hypot(o / f, a / d), h = Math.hypot(a * f, o * d), p = A.height - g, m = A.height - e.pos.y, v = 0.55 * l, M = r.waterFilmPickup * (1 - Math.exp(-C / Math.max(1, l))), y = A.absorbTrail(
      t + o * v,
      p + a * v,
      e.pos.x + o * v,
      m + a * v,
      h * 0.58,
      M
    ), w = 0.85 * l, b = e.mass * -Math.expm1(-Math.max(0, r.waterFilmDeposit) * C), B = A.depositTrail(
      t - o * w,
      p - a * w,
      e.pos.x - o * w,
      m - a * w,
      h * 0.63,
      b
    );
    B > 0 && Math.hypot(e.velocity.x, e.velocity.y) >= 3 && (e.filmContactX = -o, e.filmContactY = a), (y > 0 || B > 0) && (e.mass += y - B);
  }
  /** 先用后缘接触区标记保湿，再推进蒸发、流动和成滴。 */
  advanceWaterFilm(e) {
    if (e <= 0) return;
    const t = { x: 0, y: 0 }, g = this.options, i = Math.max(0, g.surfaceThreshold - 0.5), r = Math.max(0, Math.min(0.9, g.waterFilmRearRetention)), A = -Math.expm1(-e / 0.18);
    for (const I of this.raindrops) {
      const { filmContactX: n, filmContactY: C } = I;
      if (I.destroied || n === 0 && C === 0) continue;
      let o = 0;
      if (r > 0 && this.waterFilm.wet) {
        W(I, g, t);
        const a = 1 / Math.hypot(n / (t.x + i), C / (t.y + i)), u = Math.max(6, Math.min(32, a * 0.7)), f = this.waterFilm.shelterNear(
          I.pos.x + n * 0.95 * a,
          this.waterFilm.height - I.pos.y - C * 0.95 * a,
          u,
          r
        ), d = Math.min(1, Math.max(0, (f - 0.012) / 0.14));
        o = r * d * d * (3 - 2 * d);
      }
      I.filmSupport += (o - I.filmSupport) * A, o === 0 && I.filmSupport < 2e-3 && (I.filmSupport = 0);
    }
    this.waterFilm.step(e, g, (I, n, C) => {
      if (this.raindrops.length >= g.spawnLimit) return !1;
      const o = this.waterFilm.height - n;
      for (const a of this.raindrops) {
        if (a.destroied) continue;
        const u = Math.abs(I - a.pos.x), f = Math.abs(o - a.pos.y);
        if (!(u > a.size.x * 0.2 + 4 || f > a.size.y * 0.35 + 4) && (W(a, g, t), (u / (t.x + i + 2)) ** 2 + (f / (t.y + i + 2)) ** 2 < 1))
          return !1;
      }
      return this.add(this.spawner.spawn(F(I, o), Math.sqrt(C))), !0;
    });
  }
  collisionUpdate(e) {
    const t = this.options;
    if (e <= 0 || t.mergeRate <= 0 || t.colliderSize <= 0) return;
    let g = 0, i = 0;
    const r = t.surfaceThreshold - 0.5 + Math.max(0, t.fusionRadius) / 4;
    for (const [C, o] of this.raindrops.entries()) {
      if (o.destroied) continue;
      const a = o.contact;
      a.order = C, W(o, t, a), a.x = Math.max(0, a.x + r) * t.colliderSize, a.y = Math.max(0, a.y + r) * t.colliderSize, g = Math.max(g, a.x), i = Math.max(i, a.y);
    }
    const A = this.gridSize, I = Math.ceil(t.viewport.size.x / A), n = Math.ceil(t.viewport.size.y / A);
    for (const C of this.raindrops) {
      if (C.destroied || C.contact.x <= 0 || C.contact.y <= 0) continue;
      const o = C.contact.x + g, a = C.contact.y + i, u = Math.max(0, Math.floor((C.pos.x - o) / A)), f = Math.min(I - 1, Math.floor((C.pos.x + o) / A)), d = Math.max(0, Math.floor((C.pos.y - a) / A)), l = Math.min(n - 1, Math.floor((C.pos.y + a) / A));
      for (let h = d; h <= l && !C.destroied; h += 1)
        for (let p = u; p <= f && !C.destroied; p += 1) {
          const m = this.grid[h * I + p];
          if (m)
            for (const v of m) {
              if (v.destroied || v === C || v.contact.x <= 0 || v.contact.y <= 0 || C.grid && v.contact.order <= C.contact.order || !tt(C, v)) continue;
              if (C.mass > v.mass || C.mass === v.mass && C.seed >= v.seed ? v.drainTo(C, t.mergeRate, e) : C.drainTo(v, t.mergeRate, e), C.destroied) break;
            }
        }
    }
  }
}
const it = /\.(mp4|webm|mov|m4v|ogv|ogg)$/i;
function Bt(s) {
  return s.type.startsWith("video/") || it.test(s.name);
}
class rt {
  renderer;
  onStatus;
  onError;
  supportsFrameCallback;
  active = null;
  frameHandle = 0;
  frameElement = null;
  revision = 0;
  pending = !1;
  acceptFrames = !1;
  generation = 0;
  loading = !1;
  suspended = !1;
  suspendedWasPlaying = !1;
  lastSubmittedKey = "";
  lastFallbackTime = -1;
  destroyed = !1;
  /** 主动结束过期事务的加载等待，确保临时资源得到释放。 */
  loadCancels = /* @__PURE__ */ new Map();
  constructor(e, t = {}) {
    this.renderer = e, this.onStatus = t.onStatus, this.onError = t.onError, this.supportsFrameCallback = typeof HTMLVideoElement < "u" && typeof HTMLVideoElement.prototype.requestVideoFrameCallback == "function";
  }
  get activeVideo() {
    return this.active?.element ?? null;
  }
  /** 有活跃视频或正在加载：切图片时需要先暂停/取消。 */
  get busy() {
    return this.active !== null || this.loading;
  }
  /** 递增事务编号，并主动取消所有旧事务仍在等待的加载。 */
  bumpGeneration() {
    const e = ++this.generation;
    for (const [t, g] of this.loadCancels)
      t !== e && (this.loadCancels.delete(t), g());
    return e;
  }
  async loadSource(e) {
    if (this.destroyed) throw new Error("视频背景已销毁");
    const t = this.bumpGeneration(), g = this.active, i = g ? this.suspended ? this.suspendedWasPlaying : !g.element.paused : !1;
    this.suspended = !1, this.suspendedWasPlaying = !1, g && this.pauseElement(g), this.stopFrameCallback(), this.acceptFrames = !1, this.loading = !0, this.onStatus?.("正在加载视频背景…");
    let r = null, A = "";
    try {
      if (await this.renderer.initializeBackgroundComposition(), t !== this.generation) throw new Error("视频加载已取消");
      if (r = this.createVideoElement(), typeof e == "string" ? (A = "", r.src = e) : (A = URL.createObjectURL(e), r.src = A), r.load(), await this.waitForLoaded(r, t), await r.play(), t !== this.generation) throw new Error("视频加载已取消");
      this.installActive(r, A, !0), r = null, A = "", this.acceptFrames = !this.suspended;
      const I = typeof e == "string" ? "视频背景" : "本地视频";
      this.onStatus?.(`${I}（静音循环）`);
    } catch (I) {
      throw r && this.disposeElement(r, A, !0), g && this.active === g && !this.suspended && t === this.generation ? (this.acceptFrames = !0, g.owned && i && g.element.play().catch(() => {
      }), this.startFrameCallback(g.element, this.generation), this.onStatus?.("已保留原视频背景")) : this.active || this.onStatus?.(""), I;
    } finally {
      t === this.generation && (this.loading = !1);
    }
  }
  async attach(e) {
    if (this.destroyed) throw new Error("视频背景已销毁");
    const t = this.bumpGeneration(), g = this.active, i = g ? this.suspended ? this.suspendedWasPlaying : !g.element.paused : !1;
    this.suspended = !1, this.suspendedWasPlaying = !1, g && this.pauseElement(g), this.stopFrameCallback(), this.acceptFrames = !1, this.loading = !0, this.onStatus?.("正在接入外部视频…");
    try {
      if (await this.renderer.initializeBackgroundComposition(), t !== this.generation) throw new Error("视频接入已取消");
      if (e.readyState < 2 && await this.waitForLoaded(e, t), t !== this.generation) throw new Error("视频接入已取消");
      this.installActive(e, "", !1), this.acceptFrames = !this.suspended, this.onStatus?.("外部视频（由宿主控制播放）");
    } catch (r) {
      throw g && this.active === g && !this.suspended && t === this.generation ? (this.acceptFrames = !0, g.owned && i && g.element.play().catch(() => {
      }), this.startFrameCallback(g.element, this.generation), this.onStatus?.("已保留原视频背景")) : this.active || this.onStatus?.(""), r;
    } finally {
      t === this.generation && (this.loading = !1);
    }
  }
  /** 主循环在 render 之前调用；只提交最新帧，不自己推进模拟。 */
  beforeRender() {
    if (this.destroyed || !this.acceptFrames || !this.active) return;
    const e = this.active.element;
    if (e.readyState < 2 || e.videoWidth < 1 || e.videoHeight < 1) return;
    if (!this.supportsFrameCallback && !e.paused) {
      const i = e.getVideoPlaybackQuality?.(), r = i ? i.totalVideoFrames : e.currentTime;
      r !== this.lastFallbackTime && (this.lastFallbackTime = r, this.revision += 1, this.pending = !0);
    }
    const t = this.cssViewport();
    if (!t) return;
    const g = `${this.revision}|${t[0]}x${t[1]}|${e.videoWidth}x${e.videoHeight}`;
    if (!(!this.pending && g === this.lastSubmittedKey))
      try {
        this.renderer.setBackgroundComposition({
          parameters: this.videoParameters(t),
          video: {
            source: e,
            width: e.videoWidth,
            height: e.videoHeight,
            revision: this.revision
          }
        }), this.pending = !1, this.lastSubmittedKey = g;
      } catch (i) {
        this.acceptFrames = !1, this.stopFrameCallback(), this.onError?.(i instanceof Error ? i.message : String(i));
      }
  }
  /** 用户暂停 / 页面隐藏：停帧接收；组件自建的视频同时暂停，宿主视频不动。 */
  pause() {
    this.acceptFrames = !1, this.stopFrameCallback(), this.active?.owned && this.active.element.pause();
  }
  /** 用户继续 / 页面恢复：组件自建视频继续播放；宿主视频只恢复帧接收。 */
  resume() {
    !this.active || this.destroyed || (this.acceptFrames = !0, this.active.owned && this.active.element.play().catch(() => {
    }), this.startFrameCallback(this.active.element, this.generation));
  }
  /** 切回图片前暂时停住视频；图片加载失败时用 resumeAfterImageSwitch() 恢复。 */
  suspendForImageSwitch() {
    this.suspended || (this.suspendedWasPlaying = this.active ? !this.active.element.paused : !1), this.suspended = !0, this.acceptFrames = !1, this.stopFrameCallback(), this.active?.owned && this.active.element.pause(), this.loading && (this.bumpGeneration(), this.loading = !1);
  }
  /** 图片加载失败：恢复旧视频（如果它之前在播）。 */
  resumeAfterImageSwitch() {
    this.suspended = !1, !(!this.active || this.destroyed) && (this.acceptFrames = !0, this.active.owned && this.suspendedWasPlaying && this.active.element.play().catch(() => {
    }), this.startFrameCallback(this.active.element, this.generation));
  }
  /** 放弃视频素材（切回图片成功或页面销毁）；不销毁共享的 renderer/compositor。 */
  clear() {
    this.bumpGeneration(), this.suspended = !1, this.loading = !1, this.acceptFrames = !1, this.pending = !1, this.lastSubmittedKey = "", this.lastFallbackTime = -1, this.stopFrameCallback();
    const e = this.active;
    this.active = null, e && this.disposeElement(e.element, e.url, e.owned), this.onStatus?.("");
  }
  destroy() {
    this.destroyed || (this.destroyed = !0, this.clear());
  }
  pauseElement(e) {
    e.owned && e.element.pause();
  }
  createVideoElement() {
    const e = document.createElement("video");
    return e.muted = !0, e.loop = !0, e.playsInline = !0, e.preload = "auto", e.setAttribute("aria-hidden", "true"), e.tabIndex = -1, Object.assign(e.style, {
      position: "fixed",
      left: "-2px",
      top: "-2px",
      width: "1px",
      height: "1px",
      opacity: "0",
      pointerEvents: "none",
      zIndex: "-1"
    }), document.body.appendChild(e), e;
  }
  waitForLoaded(e, t) {
    return new Promise((g, i) => {
      let r = !1;
      const A = () => {
        e.removeEventListener("loadeddata", I), e.removeEventListener("error", n), this.loadCancels.get(t) === C && this.loadCancels.delete(t);
      }, I = () => {
        r || (r = !0, A(), t !== this.generation ? i(new Error("视频加载已取消")) : g());
      }, n = () => {
        if (r) return;
        r = !0, A();
        const o = e.error?.message;
        o && console.error("[video-background] 视频解码失败：", o), i(new Error("视频无法解码或格式不受支持"));
      }, C = () => {
        r || (r = !0, A(), i(new Error("视频加载已取消")));
      };
      this.loadCancels.set(t, C), e.addEventListener("loadeddata", I), e.addEventListener("error", n), e.readyState >= 2 && I();
    });
  }
  installActive(e, t, g) {
    const i = this.active;
    this.stopFrameCallback(), this.active = { element: e, url: t, owned: g }, this.revision += 1, this.pending = !0, this.lastSubmittedKey = "", this.lastFallbackTime = -1, this.startFrameCallback(e, this.generation), i && this.disposeElement(i.element, i.url, i.owned);
  }
  disposeElement(e, t, g) {
    g && (e.pause(), e.removeAttribute("src"), e.load(), e.remove(), t && URL.revokeObjectURL(t));
  }
  startFrameCallback(e, t) {
    if (!this.supportsFrameCallback) return;
    this.stopFrameCallback(), this.frameElement = e;
    const g = () => {
      this.destroyed || this.generation !== t || this.active?.element !== e || (this.revision += 1, this.pending = !0, this.frameHandle = e.requestVideoFrameCallback(g));
    };
    this.frameHandle = e.requestVideoFrameCallback(g);
  }
  stopFrameCallback() {
    this.frameHandle && this.frameElement && this.frameElement.cancelVideoFrameCallback(this.frameHandle), this.frameHandle = 0, this.frameElement = null;
  }
  cssViewport() {
    const e = this.renderer.canvas.clientWidth, t = this.renderer.canvas.clientHeight;
    return !(e >= 1) || !(t >= 1) ? null : [Math.round(e), Math.round(t)];
  }
  /** 只让视频做底图：不叠加验证页的暮色，氛围 opacity=0。 */
  videoParameters(e) {
    return {
      viewport: e,
      base: [0, 0, 0],
      warm: [0, 0, 0],
      sand: [0, 0, 0],
      twilight: [0, 0, 0],
      angle: 0,
      opacity: 0
    };
  }
}
const Mt = Object.freeze({ min: 0.05, max: 10, step: 0.05 }), Et = Object.freeze({ min: 0.35, max: 1.8, step: 0.05 }), At = {
  mist: !0,
  spawnInterval: [0.1, 0.1],
  dropletsPerSeconds: 500,
  refractBase: 0.4,
  refractScale: 0.75,
  backgroundBlurSteps: 3,
  averageMass: 2400,
  massVariation: 0.4,
  mergeRate: 5,
  smallDropMass: 1e3,
  smallDropEvaporateBoost: 4,
  bodyBlend: 2,
  localRefraction: 400,
  chromaticAberration: 0.1,
  gravity: 1850,
  surfaceTension: 35e3,
  pinAcceleration: 1050,
  pinFrequency: 0.07,
  releaseWidth: 260,
  creepSpeed: 0.5,
  rearFilmStrength: 1,
  waterFilmDeposit: 55e-5,
  waterFilmEvaporation: 0.32,
  waterFilmRearRetention: 0.75,
  waterFilmCondensation: 0.012,
  waterFilmFlow: 3,
  waterFilmPickup: 0.32,
  waterFilmDropMass: 60,
  waterFilmOpacity: 0.85,
  waterFilmFadeThreshold: 1,
  lateralAcceleration: 15,
  fusionRadius: 16,
  surfaceNoise: 0.5,
  surfaceFrequency: 0.06,
  ellipseScale: 1,
  ellipseAspect: 1.13,
  velocityEllipse: 0.25,
  noiseFlow: 0.1,
  frontAngle: 43,
  frontReduce: 0.45,
  flatBackgroundStrength: 0.7,
  virtualEnvironmentScale: 160,
  dropletEvaporateTime: 10,
  metaballEraserSize: [0.5, 0.95]
};
function oe(s, e, t, g, i = {}) {
  const r = { ...structuredClone(At), ...i };
  return Object.freeze(r.spawnInterval), Object.freeze(r.metaballEraserSize), Object.freeze({
    schemaVersion: 1,
    id: s,
    label: e,
    intensity: t,
    refraction: g,
    options: Object.freeze(r)
  });
}
const te = Object.freeze({
  light: oe("light", "小雨", 0.4, 1.25, {
    spawnInterval: [0.25, 0.25],
    dropletsPerSeconds: 200,
    averageMass: 1900,
    massVariation: 0.5,
    gravity: 2150,
    waterFilmEvaporation: 0.2,
    waterFilmOpacity: 0.8
  }),
  medium: oe("medium", "中雨", 1, 1.25),
  // 预设保存已换算的引擎值，其倍率仅作为后续调节基准。
  heavy: oe("heavy", "大雨", 3, 1.35, {
    spawnInterval: [0.05, 0.05],
    dropletsPerSeconds: 1e3,
    refractScale: 0.81,
    averageMass: 3e3,
    massVariation: 0.5,
    mergeRate: 9,
    smallDropMass: 1700,
    gravity: 2150,
    waterFilmEvaporation: 0.8,
    waterFilmOpacity: 0.8
  })
});
function j(s, e) {
  const { spawnInterval: t, dropletsPerSeconds: g } = s;
  if (!t || g === void 0)
    throw new Error("预设缺少 spawnInterval / dropletsPerSeconds，无法建立雨量换算基准");
  return {
    spawnInterval: [t[0] * e, t[1] * e],
    dropletsPerSeconds: g / e
  };
}
function z(s, e) {
  const { refractScale: t } = s;
  if (t === void 0)
    throw new Error("预设缺少 refractScale，无法建立折射换算基准");
  return t / e;
}
function Fe(s) {
  return {
    spawnInterval: [...s.spawnInterval],
    dropletsPerSeconds: s.dropletsPerSeconds
  };
}
function Re(s, e) {
  return [s.spawnInterval[0] / e, s.spawnInterval[1] / e];
}
function Pe(s, e) {
  return s.dropletsPerSeconds * e;
}
function K(s) {
  return Number.isFinite(s) && s > 0;
}
function st(s) {
  if (typeof s != "object" || s === null) throw new Error("预设必须是对象");
  const e = s;
  if (e.schemaVersion !== 1)
    throw new Error(`预设 schemaVersion 必须为 1（收到 ${String(e.schemaVersion)}）；历史快照不能直接导入`);
  if (typeof e.label != "string" || !e.label) throw new Error("预设缺少 label");
  if (!K(e.intensity) || !K(e.refraction))
    throw new Error("预设的 intensity / refraction 必须为有限正数");
  if (typeof e.options != "object" || e.options === null) throw new Error("预设缺少 options");
  const t = Object.fromEntries(Object.entries(e.options).filter(([g]) => Object.hasOwn(G, g)));
  return { ...e, options: t };
}
const ae = 1e3 / 60, le = 0.03, Ct = /* @__PURE__ */ new Set([
  "canvas",
  "width",
  "height",
  "viewport",
  "background",
  "preset",
  "intensity",
  "refraction",
  "onError",
  "onStatus"
]);
class kt {
  options;
  simulator;
  renderer;
  animHandle;
  assetsLoaded;
  /** 背景帧提交后、渲染前执行的宿主回调。 */
  beforeRenderHost;
  simulationTime = 0;
  loadingAssets;
  runGeneration = 0;
  destroyed = !1;
  videoBackground;
  onError;
  onStatus;
  /** 当前 UI 雨量 / 折射倍率与预设选择（getOptions 的 ui 段）。 */
  uiIntensity = 1;
  uiRefraction = 1;
  presetId = null;
  /** 背景种类标记：setBackground 成功后更新。 */
  backgroundKind = "none";
  /** 公开 Canvas 背景源：非空时每个渲染帧前重新提交。 */
  canvasBackground = null;
  /** 换源事务编号：任何一次 setBackground（含失败的）都会递增；提交前比对，过时结果一律丢弃。 */
  backgroundTx = 0;
  /** 当前换源的图片加载：换源或销毁时同时取消网络与解码等待。 */
  backgroundLoad;
  /** 统一换算基准（分轴）：从预设（或默认值/显式有效值）反推，见 presets.ts。 */
  intervalBase;
  refractionBase;
  constructor(e) {
    const t = e.canvas, g = e.width ?? t.width, i = e.height ?? t.height, r = structuredClone(G);
    r.viewport = ye(g, i), r.background = e.background ?? "";
    let A = null;
    e.preset != null && (A = De(e.preset), Object.assign(r, structuredClone(A.options)), this.presetId = A.id ?? null);
    for (const [C, o] of Object.entries(e))
      Ct.has(C) || !Object.hasOwn(G, C) || o === void 0 || (r[C] = o && typeof o == "object" ? structuredClone(o) : o);
    if (this.uiIntensity = e.intensity ?? A?.intensity ?? 1, this.uiRefraction = e.refraction ?? A?.refraction ?? 1, !K(this.uiIntensity) || !K(this.uiRefraction))
      throw new Error("intensity / refraction 必须为有限正数");
    const I = A ? j(A.options, A.intensity) : Fe(G), n = A ? z(A.options, A.refraction) : z(G, 1);
    if (e.intensity !== void 0) {
      const C = e.spawnInterval !== void 0 || e.dropletsPerSeconds !== void 0 ? j(r, 1) : I;
      r.spawnInterval = Re(C, e.intensity), r.dropletsPerSeconds = Pe(C, e.intensity);
    }
    if (e.refraction !== void 0) {
      const C = e.refractScale !== void 0 ? z(r, 1) : n;
      r.refractScale = C * e.refraction;
    }
    this.intervalBase = j(r, this.uiIntensity), this.refractionBase = z(r, this.uiRefraction), e.viewport && (r.viewport = e.viewport), r.canvas = t, r.width = g, r.height = i, this.options = r, this.simulator = new Te(this.options), this.renderer = new _e(this.options), this.animHandle = 0, this.assetsLoaded = !1, this.onError = e.onError, this.onStatus = e.onStatus, this.renderer.onDeviceLost = (C) => {
      this.stop(), this.onError?.(C);
    }, this.videoBackground = new rt(this.renderer, {
      onStatus: (C) => this.onStatus?.(C),
      onError: (C) => this.onError?.(C)
    });
  }
  /** 浏览器是否具备 WebGPU 入口（不含设备创建，实际能力以 start() 结果为准）。 */
  static isSupported() {
    return typeof navigator < "u" && !!navigator.gpu;
  }
  /** 首次启动加载资源，重复调用共享启动过程。 */
  async start() {
    if (this.destroyed) throw new Error("雨滴实例已销毁");
    if (this.animHandle) return;
    const e = ++this.runGeneration;
    if (this.assetsLoaded || (this.loadingAssets ??= this.renderer.loadAssets().then(() => {
      this.assetsLoaded = !0;
    }).finally(() => {
      this.loadingAssets = void 0;
    }), await this.loadingAssets), e !== this.runGeneration || this.destroyed || this.animHandle) return;
    let t, g = 0;
    const i = (r) => {
      g = Math.min(ae * 4, g + (r - (t ?? r))), t = r;
      let A = 0;
      for (; g + 1e-6 >= ae; )
        g = Math.max(0, g - ae), A += le, this.simulationTime += le, this.simulator.update({ dt: le, total: this.simulationTime });
      const I = { dt: A, total: this.simulationTime };
      this.runBeforeRender(I), this.render(I, !1), e === this.runGeneration && (this.animHandle = requestAnimationFrame(i));
    };
    this.animHandle = requestAnimationFrame(i), this.videoBackground.resume();
  }
  /** 暂停动画及自建视频，保留当前画面。 */
  stop() {
    this.runGeneration += 1, cancelAnimationFrame(this.animHandle), this.animHandle = 0, this.videoBackground.pause();
  }
  /** 传入画布像素尺寸。暂停时也重绘一帧。 */
  resize(e, t) {
    this.options.width = e, this.options.height = t, this.options.viewport = ye(e, t), this.simulator.options.viewport = this.options.viewport, this.simulator.resize(), this.renderer.resize(e, t), !this.animHandle && this.assetsLoaded && this.render({ dt: 0, total: this.simulationTime });
  }
  /** 换源成功才替换，失败保留原背景；宿主视频只读帧。 */
  async setBackground(e) {
    if (this.destroyed) throw new Error("雨滴实例已销毁");
    const t = It(e), g = ++this.backgroundTx;
    this.backgroundLoad?.abort();
    const i = new AbortController();
    this.backgroundLoad = i;
    const r = () => !this.destroyed && g === this.backgroundTx && !i.signal.aborted, A = this.videoBackground.busy, I = this.options.background;
    t.kind !== "video" && A && this.videoBackground.suspendForImageSwitch();
    try {
      if (t.kind === "video") {
        const n = t.source;
        if (n instanceof HTMLVideoElement ? await this.videoBackground.attach(n) : await this.videoBackground.loadSource(n), !r()) return;
        this.canvasBackground = null, this.backgroundKind = "video";
      } else if (t.kind === "canvas") {
        const n = t.source;
        this.videoBackground.clear(), this.canvasBackground = n, this.renderer.setBackgroundFrame(n), this.backgroundKind = "canvas";
      } else {
        if (await this.renderer.setBackground(t.source, r, i.signal), !r()) return;
        A && this.videoBackground.clear(), this.canvasBackground = null, this.options.background = t.source, this.backgroundKind = "image";
      }
    } catch (n) {
      if (!r()) return;
      throw t.kind !== "video" && A && this.videoBackground.resumeAfterImageSwitch(), t.kind === "image" && (this.options.background = I), n;
    } finally {
      this.backgroundLoad === i && (this.backgroundLoad = void 0);
    }
  }
  /** 内部视频先提交最新帧，再执行宿主回调。 */
  setBeforeRender(e) {
    this.beforeRenderHost = e;
  }
  /** 仅更新给定字段，每个倍率轴维护独立基准。 */
  setOptions(e) {
    if (this.destroyed) throw new Error("雨滴实例已销毁");
    const { intensity: t, refraction: g, ...i } = e;
    let r = !1, A = !1;
    for (const [I, n] of Object.entries(i))
      n === void 0 || !Object.hasOwn(this.options, I) || (nt(I, n), this.options[I] = n && typeof n == "object" ? structuredClone(n) : n, (I === "spawnInterval" || I === "dropletsPerSeconds") && (r = !0), I === "refractScale" && (A = !0));
    t !== void 0 ? this.setIntensity(t) : r && (this.intervalBase = j(this.options, this.uiIntensity)), g !== void 0 ? this.setRefraction(g) : A && (this.refractionBase = z(this.options, this.uiRefraction)), i.transparentBackground !== void 0 && this.assetsLoaded && this.renderer.context.configure({
      device: this.renderer.device,
      format: this.renderer.format,
      alphaMode: this.options.transparentBackground ? "premultiplied" : "opaque"
    }), !this.animHandle && this.assetsLoaded && this.render({ dt: 0, total: this.simulationTime });
  }
  /** 设置雨量倍率（有限正数）。 */
  setIntensity(e) {
    if (!K(e)) throw new Error(`雨量倍率必须为有限正数，收到 ${String(e)}`);
    this.uiIntensity = e, this.options.spawnInterval = Re(this.intervalBase, e), this.options.dropletsPerSeconds = Pe(this.intervalBase, e), !this.animHandle && this.assetsLoaded && this.render({ dt: 0, total: this.simulationTime });
  }
  /** 设置折射倍率（有限正数）。 */
  setRefraction(e) {
    if (!K(e)) throw new Error(`折射倍率必须为有限正数，收到 ${String(e)}`);
    this.uiRefraction = e, this.options.refractScale = this.refractionBase * e, !this.animHandle && this.assetsLoaded && this.render({ dt: 0, total: this.simulationTime });
  }
  /** 当前 UI 倍率与预设选择。 */
  getUiState() {
    return {
      intensity: this.uiIntensity,
      refraction: this.uiRefraction,
      presetId: this.presetId,
      backgroundKind: this.backgroundKind
    };
  }
  /** 预设只覆盖已记录的字段；keepSimulation 可保留当前雨滴和水膜。 */
  applyPreset(e, t = {}) {
    if (this.destroyed) throw new Error("雨滴实例已销毁");
    const g = De(e);
    Object.assign(this.options, structuredClone(g.options)), this.intervalBase = j(g.options, g.intensity), this.refractionBase = z(g.options, g.refraction), this.uiIntensity = g.intensity, this.uiRefraction = g.refraction, this.presetId = g.id ?? null, t.keepSimulation || this.reset(), !this.animHandle && this.assetsLoaded && this.render({ dt: 0, total: this.simulationTime });
  }
  /** 返回包含 UI 倍率、有效参数和宿主尺寸的独立快照。 */
  getOptions() {
    const { viewport: e, background: t, canvas: g, width: i, height: r, ...A } = this.options;
    return {
      schemaVersion: 1,
      ui: {
        intensity: this.uiIntensity,
        refraction: this.uiRefraction,
        presetId: this.presetId
      },
      effective: structuredClone(A),
      host: { width: i, height: r }
    };
  }
  /** 清空模拟与雨层，保留配置和背景。 */
  reset() {
    this.simulator = new Te(this.options), this.assetsLoaded && this.renderer.clearPersistent();
  }
  /** 恢复出厂参数，保留宿主尺寸与背景。 */
  resetOptions() {
    const { viewport: e, background: t, canvas: g, width: i, height: r } = this.options, A = structuredClone(G);
    A.viewport = e, A.canvas = g, A.width = i, A.height = r, A.background = t, this.options = A, this.simulator.options = this.options, this.renderer.options = this.options, this.intervalBase = Fe(G), this.refractionBase = z(G, 1), this.uiIntensity = 1, this.uiRefraction = 1, this.presetId = null, !this.animHandle && this.assetsLoaded && this.render({ dt: 0, total: this.simulationTime });
  }
  /** 释放实例资源，宿主提供的画布与视频仍归宿主管理。 */
  destroy() {
    this.destroyed || (this.destroyed = !0, this.backgroundTx += 1, this.backgroundLoad?.abort(), this.backgroundLoad = void 0, this.stop(), this.canvasBackground = null, this.videoBackground.destroy(), this.loadingAssets ? this.loadingAssets.then(() => this.renderer.destroy(), () => this.renderer.destroy()) : this.renderer.destroy());
  }
  update(e) {
    this.simulator.update(e), this.runBeforeRender(e), this.render(e, !1);
  }
  render(e, t = !0) {
    this.canvasBackground && this.renderer.setBackgroundFrame(this.canvasBackground), this.renderer.render(this.simulator.raindrops, e, this.simulator.waterFilm, t);
  }
  runBeforeRender(e) {
    this.videoBackground.beforeRender(), this.beforeRenderHost?.(e);
  }
}
function De(s) {
  if (typeof s == "string") {
    if (s in te) return te[s];
    for (const e of Object.values(te))
      if (e.id === s) return e;
    throw new Error(`未知预设 ID：${s}（内置：${Object.keys(te).join(" / ")}）`);
  }
  return st(s);
}
function It(s) {
  if (s instanceof HTMLVideoElement) return { kind: "video", source: s };
  if (s instanceof HTMLCanvasElement) return { kind: "canvas", source: s };
  if (typeof s == "string") return { kind: "image", source: s };
  if (s instanceof Blob) {
    if (s.type.startsWith("image/")) return { kind: "image", source: s };
    if (s.type.startsWith("video/")) return { kind: "video", source: s };
    throw new Error('无法从 Blob 判断背景类型（MIME 为空）；请用 { type: "image" | "video", source } 显式声明');
  }
  if (typeof s == "object" && s !== null && "type" in s) {
    const e = s;
    if (e.type === "image" || e.type === "video" || e.type === "canvas")
      return { kind: e.type, source: e.source };
    throw new Error(`未知背景类型：${String(e.type)}`);
  }
  throw new Error('无法识别的背景来源；URL 请用 { type: "video", source } 显式声明视频');
}
function nt(s, e) {
  const t = (g) => {
    if (typeof g == "number" && !Number.isFinite(g))
      throw new Error(`参数 ${s} 含非有限数值：${String(g)}`);
  };
  Array.isArray(e) ? e.forEach(t) : t(e);
}
const ot = `// 主滴 RG 是预乘覆盖率的偏折图，B 是软 alpha，A 是实际轮廓。\r
// 微滴使用独立持久层。水膜、雾气和折射背景在同一遍全屏绘制中合成。\r
struct ComposeUniforms {\r
  backgroundSize: vec4f,\r
  smoothRaindrop: vec2f,\r
  refractParams: vec2f,\r
  lightPos: vec4f,\r
  diffuseColor: vec4f,\r
  // 折射位移上限、色散、平坦背景透射补偿、膜可见度\r
  optics: vec4f,\r
  // 膜纹理 UV 比例 xy、消隐阈值、单元尺寸倒数\r
  film: vec4f,\r
  mistColor: vec4f,\r
  sceneParams: vec4f,\r
}\r
@group(0) @binding(0) var backgroundSampler: sampler;\r
@group(0) @binding(1) var surfaceSampler: sampler;\r
@group(0) @binding(2) var backgroundTexture: texture_2d<f32>;\r
@group(0) @binding(3) var raindropTexture: texture_2d<f32>;\r
@group(0) @binding(4) var dropletTexture: texture_2d<f32>;\r
@group(0) @binding(5) var envTexture: texture_2d<f32>;\r
@group(0) @binding(6) var<uniform> uniforms: ComposeUniforms;\r
@group(0) @binding(9) var waterFilmTexture: texture_2d<f32>;\r
@group(0) @binding(10) var mistBackgroundTexture: texture_2d<f32>;\r
@group(0) @binding(11) var mistTexture: texture_2d<f32>;\r
fn colorDistance(a: vec3f, b: vec3f) -> f32 {\r
  let delta = abs(a - b);\r
  return max(delta.r, max(delta.g, delta.b));\r
}\r
\r
fn sampleTransmission(uv0: vec2f, uv: vec2f) -> vec4f {\r
  let dispersion = uniforms.optics.y;\r
  if (dispersion > 0.0) {\r
    let shift = uv0 - uv;\r
    let red = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 - shift * (1.0 - dispersion), 0.0);\r
    let green = textureSampleLevel(backgroundTexture, backgroundSampler, uv, 0.0);\r
    let blue = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 - shift * (1.0 + dispersion), 0.0);\r
    return vec4f(red.r, green.g, blue.b, green.a);\r
  }\r
  return textureSampleLevel(backgroundTexture, backgroundSampler, uv, 0.0);\r
}\r
\r
fn shadeDrops(uv0: vec2f) -> vec4f {\r
  let raindrop = textureSample(raindropTexture, surfaceSampler, uv0);\r
  let droplet = textureSample(dropletTexture, surfaceSampler, uv0);\r
  let microMask = smoothstep(uniforms.smoothRaindrop.x, uniforms.smoothRaindrop.y, droplet.a);\r
  let mask = max(raindrop.a, microMask);\r
  if (mask <= 0.0) { return vec4f(0.0); }\r
  let compose = raindrop.rgb + droplet.rgb - 2.0 * raindrop.rgb * droplet.rgb;\r
  var offset = compose.xy - 0.5 * max(raindrop.a, droplet.a);\r
  if (raindrop.a > 0.0) {\r
    let stampOffset = (raindrop.rg - vec2f(128.0 / 255.0) * raindrop.a) * vec2f(1,-1);\r
    offset = stampOffset + (droplet.rg - vec2f(0.5) * droplet.a) * microMask * (1.0 - raindrop.a);\r
  }\r
  let coeff = compose.b * uniforms.refractParams.y + uniforms.refractParams.x;\r
  var offsetPx = offset * coeff * uniforms.backgroundSize.xy;\r
  let cap = uniforms.optics.x;\r
  offsetPx *= select(1.0, min(1.0, cap/max(length(offsetPx), 1e-4)), cap > 0.0);\r
  let uv = uv0 - offsetPx * uniforms.backgroundSize.zw;\r
  var color = sampleTransmission(uv0, uv);\r
  if (uniforms.optics.z > 0.0) {\r
    let base = textureSampleLevel(backgroundTexture, backgroundSampler, uv0, 0.0).rgb;\r
    let radius = vec2f(12.0) * uniforms.backgroundSize.zw;\r
    let left = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 - vec2f(radius.x, 0.0), 0.0).rgb;\r
    let right = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 + vec2f(radius.x, 0.0), 0.0).rgb;\r
    let up = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 - vec2f(0.0, radius.y), 0.0).rgb;\r
    let down = textureSampleLevel(backgroundTexture, backgroundSampler, uv0 + vec2f(0.0, radius.y), 0.0).rgb;\r
    let contrast = max(colorDistance(base, color.rgb), max(\r
      max(colorDistance(base, left), colorDistance(base, right)),\r
      max(colorDistance(base, up), colorDistance(base, down))));\r
    let flatness = 1.0 - smoothstep(0.025, 0.12, contrast);\r
\r
    // 使用折射前后的环境差值，使零偏折处的补偿也归零。\r
    let envAt = textureSampleLevel(envTexture, surfaceSampler, uv, 0.0).r;\r
    let envAt0 = textureSampleLevel(envTexture, surfaceSampler, uv0, 0.0).r;\r
    let transmission = (envAt - envAt0) * 1.4;\r
    let signal = clamp(transmission, -1.0, 1.0);\r
    // 双向明暗映射：白底能显暗部，黑底能显亮部，保持背景的原有色相。\r
    let luminance = dot(base, vec3f(0.2126, 0.7152, 0.0722));\r
    // 极白/极黑没有额外亮/暗空间，留少量对比底线，避免半颗水滴被裁到背景色。\r
    let dark = color.rgb * 0.48 + vec3f(0.025 * (1.0 - luminance));\r
    let bright = mix(color.rgb, vec3f(1.0), 0.65) * (1.0 - 0.08 * luminance);\r
    let environmentColor = select(dark, bright, signal >= 0.0);\r
    color = vec4f(mix(color.rgb, environmentColor,\r
      abs(signal) * flatness * clamp(uniforms.optics.z, 0.0, 1.0)), color.a);\r
  }\r
  let normal = normalize(vec3f(offset * 2.0, 1.0));\r
  let light = normalize(uniforms.lightPos.xyz - uniforms.lightPos.w * vec3f(uv0, 0.0));\r
  let diffuse = (clamp(dot(light, normal), 0.0, 1.0) - light.z) * uniforms.diffuseColor.rgb;\r
  return vec4f(color.rgb + diffuse, mask);\r
}\r
\r
fn shadeWaterFilm(uv: vec2f, height: f32, slope: vec2f) -> vec4f {\r
  let fadeThreshold = max(0.1, uniforms.film.z);\r
  let wet = smoothstep(0.025 * fadeThreshold, 0.60 * fadeThreshold, height);\r
  if (wet <= 0.0) { return vec4f(0.0); }\r
  let normal = normalize(vec3f(-slope, 1.0));\r
  let ray = refract(vec3f(0.0, 0.0, -1.0), normal, 1.0 / 1.333);\r
  let offset = ray.xy * (38.0 / -ray.z);\r
  let offsetPx = offset * min(1.0, 2.6 / max(length(offset), 1e-4));\r
  let bent = uv + offsetPx * uniforms.backgroundSize.zw;\r
  let color = textureSampleLevel(backgroundTexture, backgroundSampler, bent, 0.0).rgb;\r
  return vec4f(color, wet * clamp(uniforms.optics.w, 0.0, 1.0));\r
}\r
\r
fn shadeWaterLayer(uv: vec2f) -> vec4f {\r
  let drops = shadeDrops(uv);\r
  if (uniforms.optics.w <= 0.0 || drops.a >= 1.0) { return drops; }\r
  let surface = textureSampleLevel(waterFilmTexture, surfaceSampler, uv * uniforms.film.xy, 0.0);\r
  let film = shadeWaterFilm(uv, surface.b, surface.rg * uniforms.film.w);\r
  let filmWeight = film.a * (1.0 - drops.a);\r
  if (filmWeight <= 0.0) { return drops; }\r
  let alpha = drops.a + filmWeight;\r
  return vec4f((drops.rgb * drops.a + film.rgb * filmWeight) / alpha, alpha);\r
}\r
\r
@fragment\r
fn mainMerged(@location(0) uv: vec2f, @builtin(position) position: vec4f) -> @location(0) vec4f {\r
  let water = clamp(shadeWaterLayer(uv), vec4f(0.0), vec4f(1.0));\r
  if (water.a >= 1.0) { return water; }\r
\r
  let pixel = vec2i(position.xy);\r
  var mistAlpha = 0.0;\r
  if (uniforms.sceneParams.x > 0.5) {\r
    mistAlpha = clamp(textureLoad(mistTexture, pixel, 0).r * uniforms.mistColor.a, 0.0, 1.0);\r
  }\r
  var under = vec4f(0.0);\r
  if (uniforms.sceneParams.y < 0.5 && mistAlpha < 1.0) {\r
    // 这些纹理与画布同尺寸，整数像素直接取色等同于像素中心的线性采样。\r
    under = textureLoad(backgroundTexture, pixel, 0);\r
  }\r
  if (mistAlpha > 0.0) {\r
    let mist = clamp(textureLoad(mistBackgroundTexture, pixel, 0).rgb + uniforms.mistColor.rgb,\r
      vec3f(0.0), vec3f(1.0));\r
    under = vec4f(mist * mistAlpha + under.rgb * (1.0 - mistAlpha),\r
      mistAlpha + under.a * (1.0 - mistAlpha));\r
  }\r
  return vec4f(water.rgb * water.a + under.rgb * (1.0 - water.a),\r
    water.a + under.a * (1.0 - water.a));\r
}\r
`, at = `@group(0) @binding(1) var stampSampler: sampler;
@group(0) @binding(2) var stampTexture: texture_2d<f32>;

@fragment
fn main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let stamp = textureSample(stampTexture, stampSampler, uv);
  return vec4f(stamp.rg * stamp.a, 0.0, stamp.a);
}
`, lt = `// 从实例序号和帧种子生成微滴位置与大小。\r
\r
struct DropletUniforms {\r
  screenSize: vec2f,   // 画布尺寸（宽、高，单位像素）\r
  seed: f32,           // 每帧更新的随机种子\r
  _padding0: f32,      // 对齐至 16 字节\r
  spawnRect: vec4f,    // .xy = 撒点矩形起点（0,0）；.zw = 矩形宽高（=画布尺寸）\r
  sizeRange: vec2f,    // 微滴尺寸范围（默认 [10, 30]）\r
  _padding1: vec2f,    // 对齐占位\r
}\r
\r
struct VertexOutput {\r
  @builtin(position) position: vec4f,\r
  @location(0) uv: vec2f,\r
}\r
\r
@group(0) @binding(0) var<uniform> uniforms: DropletUniforms;\r
\r
const PHI: f32 = 1.61803398874989484820459;\r
\r
fn goldNoise(xy: vec2f, seed: f32) -> f32 {\r
  return fract(tan(distance(xy * PHI, xy) * seed) * xy.x);\r
}\r
\r
@vertex\r
fn main(\r
  @location(0) vertex: vec4f,\r
  @builtin(instance_index) instanceIndex: u32,\r
) -> VertexOutput {\r
  let id = f32(instanceIndex + 1u);\r
  let pos = uniforms.spawnRect.xy + uniforms.spawnRect.zw * vec2f(\r
    goldNoise(vec2f(1.0, id), uniforms.seed + 1.0),\r
    goldNoise(vec2f(id, 1.0), uniforms.seed + 2.0),\r
  );\r
  let noiseSize = vec2f(\r
    goldNoise(vec2f(1.0, id), uniforms.seed + 3.0),\r
    goldNoise(vec2f(id, 1.0), uniforms.seed + 4.0),\r
  );\r
  let size = mix(vec2f(uniforms.sizeRange.x), vec2f(uniforms.sizeRange.y), noiseSize);\r
  let world = pos + vertex.xy * size.x;\r
\r
  var output: VertexOutput;\r
  output.position = vec4f(world / uniforms.screenSize * 2.0 - vec2f(1.0), 0.0, 1.0);\r
  output.uv = vertex.zw;\r
  return output;\r
}\r
`, ct = `struct Uniforms { screen:vec4f, shape:vec4f, noise:vec4f, blendFilm:vec4f }\r
struct Drop { ellipse:vec4f, motion:vec4f, extra:vec4f }\r
@group(0) @binding(0) var<uniform> u:Uniforms;\r
@group(0) @binding(1) var<storage,read> drops:array<Drop>;\r
@group(0) @binding(2) var<storage,read> tiles:array<vec2u>;\r
@group(0) @binding(3) var<storage,read> indices:array<u32>;\r
@group(0) @binding(4) var surfaceSampler:sampler;\r
@group(0) @binding(5) var normalTexture:texture_2d<f32>;\r
@vertex fn vertexMain(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {\r
  let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));\r
  return vec4f(p[i],0,1);\r
}\r
// 多项式 hash 避免每片元噪声里的多次 sin。\r
fn hash(p:vec2f)->f32 {\r
  var p3=fract(vec3f(p.x,p.y,p.x)*0.1031);\r
  p3+=dot(p3,p3.yzx+33.33);\r
  return fract((p3.x+p3.y)*p3.z);\r
}\r
fn noise(p:vec2f)->f32 {\r
  let i=floor(p);let f=fract(p);let w=f*f*(3-2*f);\r
  return mix(mix(hash(i),hash(i+vec2f(1,0)),w.x),mix(hash(i+vec2f(0,1)),hash(i+vec2f(1,1)),w.x),w.y);\r
}\r
\r
// 第一遍绘制实际轮廓、基础 RG 与径向采样距离。\r
@fragment fn main(@builtin(position) pixel: vec4f) -> @location(0) vec4f {\r
  let p=pixel.xy;\r
  let tile=vec2u(p/u.screen.w);\r
  let range=tiles[tile.y*u32(u.screen.z)+tile.x];\r
  if (range.y == 0u) { return vec4f(0); }\r
  var d=1e6;\r
  var bodyDistance=1e6;\r
  var stampReach = 0.0;\r
  var texDetail=vec2f(0);\r
  let useFilm = u.blendFilm.y > 0.5;\r
  var contourOpacity = 1.0;\r
  var strongestCoverage = 0.0;\r
  let k=max(0.0001,u.shape.x);\r
  let bodyK=max(0.0001,k*u.blendFilm.x);\r
  for(var j=0u;j<range.y;j++) {\r
    let drop=drops[indices[range.x+j]];\r
    let rel=p-drop.ellipse.xy;let ab=drop.ellipse.zw;\r
    let contour = max(u.shape.y - 0.5, 0.0);\r
    let footprint = min(ab.x, ab.y) + contour;\r
    var shapeRel = rel;\r
    var opacity = 1.0;\r
    var filmAlong = 0.0;\r
    if (useFilm && any(drop.extra.zw != vec2f(0.0))) {\r
      let axes = ab + contour;\r
      let amount = length(drop.extra.zw);\r
      let axis = drop.extra.zw / amount;\r
      let local = rel / axes;\r
      filmAlong = max(0.0, dot(local, axis));\r
      if (filmAlong > 0.0) {\r
        // 前半边的变形严格为零。后半边整体延展，略向一侧偏移，保留宽湿痕。\r
        let tangent = vec2f(-axis.y, axis.x);\r
        let lean = 0.16 * (2.0 * fract(drop.motion.w) - 1.0);\r
        let denominator = filmAlong + 0.45;\r
        let warp = filmAlong * filmAlong / denominator;\r
        let filmPx = (0.67 * axis + lean * tangent) * amount * axes;\r
        shapeRel -= filmPx * warp;\r
        // 让两侧的摊薄位置略有错开，避免沿整个滴宽出现一条横线。\r
        let side = dot(local, tangent);\r
        let stagger = 1.0 + lean * clamp(side, -1.0, 1.0);\r
        let rear = smoothstep(0.08, 1.08, filmAlong * stagger);\r
        let end = smoothstep(1.20, 2.16, filmAlong);\r
        opacity = 1.0 - amount * (0.54 * rear + 0.46 * end);\r
      }\r
    }\r
    let q=shapeRel/ab;let k0=length(q);\r
    // 中心退化单独处理，避免原型 sdEllipse 在中心错误返回 0。\r
    var di=select(k0*(k0-1)/max(length(shapeRel/(ab*ab)),1e-6),-min(ab.x,ab.y),k0<0.0001);\r
    if (filmAlong > 0.0) {\r
      // 尾部淡出后封住距离场，避免长尾影响更远的融合分块。\r
      di = max(di, u.shape.y + (filmAlong - 2.20) * footprint);\r
    }\r
    let bodyH = clamp(0.5 + 0.5 * (di-bodyDistance)/bodyK, 0, 1);\r
    if (bodyH < 1) {\r
      let local = shapeRel / (ab + contour);\r
      let rg = textureSampleLevel(normalTexture, surfaceSampler, local * 0.5 + 0.5, 0).rg;\r
      stampReach = mix(length(rel), stampReach, bodyH);\r
      texDetail = mix(rg, texDetail, bodyH);\r
    }\r
    bodyDistance = mix(di, bodyDistance, bodyH) - bodyK * bodyH * (1-bodyH);\r
    if(u.shape.z>0 && di<u.shape.z+u.shape.x+abs(u.shape.y)+3) {\r
      let front=smoothstep(u.noise.y,u.noise.x,dot(rel/max(length(rel),0.0001),drop.motion.xy));\r
      di+=(noise(rel*u.shape.w+drop.motion.zw+drop.motion.xy*drop.extra.x*u.noise.w)-0.5)*2*u.shape.z*(1-u.noise.z*front);\r
    }\r
    let h=clamp(0.5+0.5*(di-d)/k,0,1);\r
    if (useFilm) {\r
      contourOpacity = mix(opacity, contourOpacity, h);\r
      // 单滴可见度作为下限，防止薄湿痕盖住相邻实心滴。\r
      strongestCoverage = max(strongestCoverage, opacity * smoothstep(-1.5, 2.5, u.shape.y - di));\r
    }\r
    d=mix(di,d,h)-k*h*(1-h);\r
  }\r
  let depth = u.shape.y - d;\r
  let alpha = max(strongestCoverage, smoothstep(-1.5, 2.5, depth) * contourOpacity);\r
  return vec4f(texDetail, sqrt(clamp(stampReach / 1024.0, 0.0, 1.0)), alpha);\r
}\r
\r
@group(0) @binding(6) var dropCoverage: texture_2d<f32>;\r
\r
// 沿实际滴心向外采样融合后的覆盖率。重叠处射线会读到相邻滴或水桥。\r
@fragment fn resolveStamp(@builtin(position) pixel: vec4f) -> @location(0) vec4f {\r
  let coord = vec2i(pixel.xy);\r
  let raw = textureLoad(dropCoverage, coord, 0);\r
  if (raw.a == 0.0) { return vec4f(0); }\r
  let texel = 1.0 / vec2f(textureDimensions(dropCoverage));\r
  let direction = (raw.rg - vec2f(128.0 / 255.0)) * vec2f(1,-1);\r
  let ray = direction / max(length(direction), 0.001) * (raw.b * raw.b * 1024.0);\r
  let deltaUV = ray * (1.65 / 8.0) * texel;\r
  var startUV = pixel.xy * texel;\r
  var left = raw.a;\r
  var soft = 0.0;\r
  for (var i = 0; i < 8; i++) {\r
    let endUV = startUV + deltaUV;\r
    let right = textureSampleLevel(dropCoverage, surfaceSampler, endUV, 0).a;\r
    var mean = 0.5 * (left + right);\r
    // 大滴的一步可能跨过几十个像素。细分轮廓穿越点，避免把采样次数画成同心环。\r
    if (abs(right - left) > 0.15) {\r
      var lo = 0.0;\r
      var hi = 1.0;\r
      var a = left;\r
      var b = right;\r
      for (var j = 0; j < 5; j++) {\r
        let mid = (lo + hi) * 0.5;\r
        let m = textureSampleLevel(dropCoverage, surfaceSampler, startUV + deltaUV * mid, 0).a;\r
        // 在变化更剧烈的一半继续细分，同时累计对整个区间梯形积分的修正。\r
        mean += (hi - lo) * (2.0 * m - a - b) * 0.25;\r
        if (abs(m-a) > abs(b-m)) { hi = mid; b = m; } else { lo = mid; a = m; }\r
      }\r
    }\r
    soft += mean;\r
    startUV = endUV;\r
    left = right;\r
  }\r
  soft *= 0.125;\r
  // RG 保存软遮罩加权后的偏折；B 单存软 alpha，A 保存实际覆盖率，供合成和擦雾读取。\r
  let rg = mix(vec2f(128.0 / 255.0), raw.rg, soft);\r
  return vec4f(rg * raw.a, soft * raw.a, raw.a);\r
}\r
`, ht = `struct EraseUniforms {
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
`, dt = `// 沿四个对角偏移采样，偏移量以源纹理像素为单位。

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
`, ut = `// 将平坦背景的补偿环境烘焙为半分辨率 R8 纹理，画布或环境尺度变化时更新。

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
`, pt = `@group(0) @binding(0) var thickness: texture_2d<f32>;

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
`, ft = `// uvRect.xy 为源纹理起点，zw 为采样范围。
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
`, mt = `struct  VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}
@vertex
fn main(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  // 单个超大三角形覆盖全屏，无需顶点缓冲。
  let positions = array<vec2f, 3>(
    vec2f(-1.0, -1.0),
    vec2f(3.0, -1.0),
    vec2f(-1.0, 3.0),
  );
  let position = positions[vertexIndex];
  var output: VertexOutput;
  output.position = vec4f(position, 0.0, 1.0);
  // 纹理原点在左上，NDC 转 UV 时翻转 Y。
  output.uv = vec2f(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
  return output;
}
`, vt = `// GPU 背景合成：CSS Oklab 渐变 + 居中 cover 视频，输出 encoded sRGB rgba8unorm。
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
}\r
`, wt = Object.freeze({
  compose: ot,
  droplet: at,
  "droplet-vert": lt,
  metaball: ct,
  erase: ht,
  blur: dt,
  "env-bake": ut,
  "water-film-surface": pt,
  "2d-frag": ft,
  "2d-vert": mt,
  "background-compose": vt
}), bt = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  SHADER_CODES: wt
}, Symbol.toStringTag, { value: "Module" })), xt = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAB3RJTUUH5QIZBzY36WJJGwAAABJ0RVh0RmlsZSBOYW1lAM60serM4i0xjMwnJwAAOd9pVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+Cjx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuNi1jMTQyIDc5LjE2MDkyNCwgMjAxNy8wNy8xMy0wMTowNjozOSAgICAgICAgIj4KICAgPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4KICAgICAgPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIKICAgICAgICAgICAgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIgogICAgICAgICAgICB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIKICAgICAgICAgICAgeG1sbnM6c3RFdnQ9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZUV2ZW50IyIKICAgICAgICAgICAgeG1sbnM6ZGM9Imh0dHA6Ly9wdXJsLm9yZy9kYy9lbGVtZW50cy8xLjEvIgogICAgICAgICAgICB4bWxuczpwaG90b3Nob3A9Imh0dHA6Ly9ucy5hZG9iZS5jb20vcGhvdG9zaG9wLzEuMC8iCiAgICAgICAgICAgIHhtbG5zOnRpZmY9Imh0dHA6Ly9ucy5hZG9iZS5jb20vdGlmZi8xLjAvIgogICAgICAgICAgICB4bWxuczpleGlmPSJodHRwOi8vbnMuYWRvYmUuY29tL2V4aWYvMS4wLyI+CiAgICAgICAgIDx4bXA6Q3JlYXRvclRvb2w+QWRvYmUgUGhvdG9zaG9wIENDIChXaW5kb3dzKTwveG1wOkNyZWF0b3JUb29sPgogICAgICAgICA8eG1wOkNyZWF0ZURhdGU+MjAyMS0wMi0yNVQxNTo1NDo1MyswODowMDwveG1wOkNyZWF0ZURhdGU+CiAgICAgICAgIDx4bXA6TWV0YWRhdGFEYXRlPjIwMjEtMDItMjVUMTU6NTQ6NTMrMDg6MDA8L3htcDpNZXRhZGF0YURhdGU+CiAgICAgICAgIDx4bXA6TW9kaWZ5RGF0ZT4yMDIxLTAyLTI1VDE1OjU0OjUzKzA4OjAwPC94bXA6TW9kaWZ5RGF0ZT4KICAgICAgICAgPHhtcE1NOkluc3RhbmNlSUQ+eG1wLmlpZDo4MjdmMjExZi1iNjczLWVlNDktYTc5NC05YTVjMWJmY2EzZmU8L3htcE1NOkluc3RhbmNlSUQ+CiAgICAgICAgIDx4bXBNTTpEb2N1bWVudElEPmFkb2JlOmRvY2lkOnBob3Rvc2hvcDoxNTVhOWVmYy1kMmYwLTBkNDItYTcwYS02ZGY5M2UwNjljYWE8L3htcE1NOkRvY3VtZW50SUQ+CiAgICAgICAgIDx4bXBNTTpPcmlnaW5hbERvY3VtZW50SUQ+eG1wLmRpZDo2NjBiMDZmYi0xZjczLWFkNDQtYWQwMS1kNGU5ZDlhOTE4NDM8L3htcE1NOk9yaWdpbmFsRG9jdW1lbnRJRD4KICAgICAgICAgPHhtcE1NOkhpc3Rvcnk+CiAgICAgICAgICAgIDxyZGY6U2VxPgogICAgICAgICAgICAgICA8cmRmOmxpIHJkZjpwYXJzZVR5cGU9IlJlc291cmNlIj4KICAgICAgICAgICAgICAgICAgPHN0RXZ0OmFjdGlvbj5jcmVhdGVkPC9zdEV2dDphY3Rpb24+CiAgICAgICAgICAgICAgICAgIDxzdEV2dDppbnN0YW5jZUlEPnhtcC5paWQ6NjYwYjA2ZmItMWY3My1hZDQ0LWFkMDEtZDRlOWQ5YTkxODQzPC9zdEV2dDppbnN0YW5jZUlEPgogICAgICAgICAgICAgICAgICA8c3RFdnQ6d2hlbj4yMDIxLTAyLTI1VDE1OjU0OjUzKzA4OjAwPC9zdEV2dDp3aGVuPgogICAgICAgICAgICAgICAgICA8c3RFdnQ6c29mdHdhcmVBZ2VudD5BZG9iZSBQaG90b3Nob3AgQ0MgKFdpbmRvd3MpPC9zdEV2dDpzb2Z0d2FyZUFnZW50PgogICAgICAgICAgICAgICA8L3JkZjpsaT4KICAgICAgICAgICAgICAgPHJkZjpsaSByZGY6cGFyc2VUeXBlPSJSZXNvdXJjZSI+CiAgICAgICAgICAgICAgICAgIDxzdEV2dDphY3Rpb24+c2F2ZWQ8L3N0RXZ0OmFjdGlvbj4KICAgICAgICAgICAgICAgICAgPHN0RXZ0Omluc3RhbmNlSUQ+eG1wLmlpZDo4MjdmMjExZi1iNjczLWVlNDktYTc5NC05YTVjMWJmY2EzZmU8L3N0RXZ0Omluc3RhbmNlSUQ+CiAgICAgICAgICAgICAgICAgIDxzdEV2dDp3aGVuPjIwMjEtMDItMjVUMTU6NTQ6NTMrMDg6MDA8L3N0RXZ0OndoZW4+CiAgICAgICAgICAgICAgICAgIDxzdEV2dDpzb2Z0d2FyZUFnZW50PkFkb2JlIFBob3Rvc2hvcCBDQyAoV2luZG93cyk8L3N0RXZ0OnNvZnR3YXJlQWdlbnQ+CiAgICAgICAgICAgICAgICAgIDxzdEV2dDpjaGFuZ2VkPi88L3N0RXZ0OmNoYW5nZWQ+CiAgICAgICAgICAgICAgIDwvcmRmOmxpPgogICAgICAgICAgICA8L3JkZjpTZXE+CiAgICAgICAgIDwveG1wTU06SGlzdG9yeT4KICAgICAgICAgPGRjOmZvcm1hdD5pbWFnZS9wbmc8L2RjOmZvcm1hdD4KICAgICAgICAgPHBob3Rvc2hvcDpDb2xvck1vZGU+MzwvcGhvdG9zaG9wOkNvbG9yTW9kZT4KICAgICAgICAgPHRpZmY6T3JpZW50YXRpb24+MTwvdGlmZjpPcmllbnRhdGlvbj4KICAgICAgICAgPHRpZmY6WFJlc29sdXRpb24+NzIwMDAwLzEwMDAwPC90aWZmOlhSZXNvbHV0aW9uPgogICAgICAgICA8dGlmZjpZUmVzb2x1dGlvbj43MjAwMDAvMTAwMDA8L3RpZmY6WVJlc29sdXRpb24+CiAgICAgICAgIDx0aWZmOlJlc29sdXRpb25Vbml0PjI8L3RpZmY6UmVzb2x1dGlvblVuaXQ+CiAgICAgICAgIDxleGlmOkNvbG9yU3BhY2U+NjU1MzU8L2V4aWY6Q29sb3JTcGFjZT4KICAgICAgICAgPGV4aWY6UGl4ZWxYRGltZW5zaW9uPjI1NjwvZXhpZjpQaXhlbFhEaW1lbnNpb24+CiAgICAgICAgIDxleGlmOlBpeGVsWURpbWVuc2lvbj4yNTY8L2V4aWY6UGl4ZWxZRGltZW5zaW9uPgogICAgICA8L3JkZjpEZXNjcmlwdGlvbj4KICAgPC9yZGY6UkRGPgo8L3g6eG1wbWV0YT4KICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAKICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgCiAgICAgICAgICAgICAgICAgICAgICAgICAgICAKPD94cGFja2V0IGVuZD0idyI/PsD6WFoAAAAYdEVYdFNvZnR3YXJlAEFkb2JlIFBob3Rvc2hvcDTLjmcAAAAPdEVYdFdyaXRlcgBTdXBlclBOR8XEr90AACAASURBVHja7V3pduPMCgTZz32f/LO4P6KFpllb7YyTKOfMxIvseFEVRUHT+L//wf1z/9w/f/RnuT+C++f++bs/z/sj+DU/+M1/j+6P/CaA++d3gnvWa7pJ4iaA++eHA/0d7+cmhpsA7p9fCPjR930Twk0AN+B/KInQTQg3Adw/7wUn/tD3SDch3ARwg/4zwF59XnrT36SLz3OTwU0Avwr4+A/+5uznpgvPS4Ov6yaCmwD+FOi/W1nQxeemgceO/s2bDG4C+Hjg4xuO/WQFMEIKV8ngJoKbAD4K+DOBjG98nVdVAQ6SAk0mg5sIbgL4McDHN98/gxCo8Dw0AHYsksFNBDcBfCzwr4L+Hfd9x/unpArAAmFklAbdRHATwE8H/qzb300Eo8DHJCHQAHDxJoKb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", yt = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  default: xt
}, Symbol.toStringTag, { value: "Module" }));
export {
  G as DEFAULT_OPTIONS,
  Mt as RAIN_INTENSITY_RANGE,
  Et as REFRACTION_RANGE,
  te as WEATHER_PRESETS,
  kt as default,
  Bt as isVideoFile
};
