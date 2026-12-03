// 默认值按模拟秒和画布像素计算；正常运行时每真实秒约推进 1.8 模拟秒。

import type { SimulationOptions } from './types.ts'
import type { RenderOptions } from './core/renderer.ts'

export const METABALL_DEFAULTS = {
  fusionRadius: 16,           // 水滴靠近时形成水桥的范围，单位为画布像素。0 关闭软融合。
  surfaceThreshold: 2.5,     // 表面轮廓的膨胀量。调大后水滴更宽，也影响接触判定。
  surfaceNoise: 0.5,         // 轮廓噪声幅度。0 关闭轮廓扰动。
  surfaceFrequency: 0.06,    // 轮廓噪声的空间频率。调大让轮廓起伏更密。
  ellipseScale: 1,           // 可见滴身缩放。会同时改变水膜接触宽度与碰撞轮廓。
  ellipseAspect: 1.13,       // 基础纵横比。调大让滴身更细长。
  velocityEllipse: 0.25,     // 速度导致的额外细长程度。0 关闭这一路拉伸。
  noiseFlow: 0.1,            // 轮廓噪声沿运动方向变化的速度。
  frontAngle: 43,            // 前缘较平滑区域的半角，单位为度。
  frontReduce: 0.45,         // 前缘噪声的抑制比例。0 让前后缘使用同样强度的噪声。

  rearFilmStrength: 1,       // 运动后缘摊薄的强度。0 关闭，1 使用完整效果。

  bodyBlend: 2,             // 主滴相交时基础 RG 图的融合范围倍率。

  localRefraction: 400,      // 折射采样偏移上限，单位为画布像素。0 关闭这项额外限幅。
}

// 主滴与水膜交换质量，蒸发与凝结影响总水量。
export const WATER_FILM_DEFAULTS = {
  waterFilmDeposit: 0.00055,    // 每像素滑行的留水率。连续滑过 100 像素约留下 5.4% 的质量。
  waterFilmEvaporation: 0.32,   // 水膜指数蒸发速率（1/模拟秒）。0 关闭。无补水时约 2.17 秒减半。
  waterFilmRearRetention: 0.75, // 后缘接触区的保湿强度。0 关闭联动，0.9 为上限。
  waterFilmCondensation: 0.012, // 湿面凝结补水上限（质量/像素²/模拟秒）。调大让湿路更持久。
  waterFilmFlow: 3,             // 重力排流与横向摊开的速度系数。0 关闭格间输送。
  waterFilmPickup: 0.32,        // 移动主滴扫过时的吸收比例上限。0 关闭主滴吸水。
  waterFilmDropMass: 60,        // 附近厚膜累积到这个质量才会聚成一滴。0 关闭成滴。
}

export const RENDER_DEFAULTS = Object.freeze({
  ...METABALL_DEFAULTS,

  transparentBackground: false,
  backgroundBlurSteps: 3,            // 背景模糊层级（滑杆 1~5，越大越糊）
  backgroundWrapMode: 'clamp',       // 背景采样越界的处理：clamp/repeat/mirror
  mist: true,                        // 雾气开关（关掉则彻底跳过雾气通路）
  mistColor: [0.01, 0.01, 0.01, 1],  // 雾气叠加色（近黑）+ 最大不透明度
  mistTime: 10,                      // 雾气从 0 积满需要的秒数
  mistBlurStep: 4,                   // 雾气专用背景模糊层级（与上面不同则多烘一张）
  dropletsPerSeconds: 500,           // 微滴生成率（颗/模拟秒），受雨量倍率影响
  dropletSize: [10, 30],             // 微滴尺寸范围（像素）
  dropletEvaporateTime: 10,          // 微滴可见寿命（模拟秒，0=关闭衰减；公式见 dropletRetention）
  waterFilmOpacity: 0.85,           // 玻璃水膜显示强度，单独于水量和蒸发。
  waterFilmFadeThreshold: 1,       // 膜面淡出的高度阈值倍率。越小，越薄的膜仍可见。
  smoothRaindrop: [0.96, 0.99],      // 合成前 alpha 的 smoothstep 边缘（compose.wgsl）
  refractBase: 0.4,                  // 折射基础量（B=0 时仍有的部分）
  refractScale: 0.6,                 // 折射随 B（软遮罩）增长的部分（滑杆调这个）

  raindropLightPos: [-1, 1, 2, 0],   // 光：xyz 是方向，w 是开关（0=平行光）
  raindropDiffuseLight: [0.2, 0.2, 0.2], // 漫反射颜色

  metaballEraserSize: [0.5, 0.95],   // 主滴擦除微滴和雾气的覆盖率阈值

  flatBackgroundStrength: 0.7,       // 低细节背景的虚拟环境补偿（0=关闭）
  virtualEnvironmentScale: 160,      // 虚拟环境明暗结构的尺度（画布像素）
  chromaticAberration: 0.05,         // R/B 通道的相对折射偏移比例
} satisfies RenderOptions)

export const DEFAULT_OPTIONS = Object.freeze({
  // 新生主滴平均质量；基础尺寸为质量的平方根。
  averageMass: 2400,

  // 新生质量在均值上下均匀浮动的比例，范围 0～0.95。
  massVariation: 0.4,

  // 生成间隔范围（模拟秒），雨量倍率越大，间隔越短。
  spawnInterval: [0.1, 0.1],

  // 第二项的 0.3 倍为碰撞格边长；旧配置缺少平均质量时用此范围推导。
  spawnSize: [60, 100],

  // 模拟主滴与水膜成滴的总数上限。
  spawnLimit: 2000,

  // 重力加速度（像素/秒²），越大越易脱钉。
  gravity: 1850,

  // 接触角滞后的保留力系数，越大越难起滑。
  surfaceTension: 35000,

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
  smallDropMass: 1000,

  // 额外蒸发倍率上限；小滴质量趋于 0 时总倍率趋于 1 + 此值。
  smallDropEvaporateBoost: 4,

  // 旧配置兼容字段；当前横飘由 lateralAcceleration 控制。
  xShifting: [0, 0.1],

  ...WATER_FILM_DEFAULTS,

  ...RENDER_DEFAULTS,
} satisfies SimulationOptions & RenderOptions)
