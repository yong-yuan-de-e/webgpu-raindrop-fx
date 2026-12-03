// 渲染器按需载入注册表，构建时将 WGSL 内嵌到浏览器包。
import compose from './compose.wgsl?raw'
import droplet from './droplet.wgsl?raw'
import dropletVert from './droplet-vert.wgsl?raw'
import metaball from './metaball.wgsl?raw'
import erase from './erase.wgsl?raw'
import blur from './blur.wgsl?raw'
import envBake from './env-bake.wgsl?raw'
import waterFilmSurface from './water-film-surface.wgsl?raw'
import twoDFrag from './2d-frag.wgsl?raw'
import twoDVert from './2d-vert.wgsl?raw'
import backgroundCompose from './background-compose.wgsl?raw'

export const SHADER_CODES = Object.freeze({
  compose,
  droplet,
  'droplet-vert': dropletVert,
  metaball,
  erase,
  blur,
  'env-bake': envBake,
  'water-film-surface': waterFilmSurface,
  '2d-frag': twoDFrag,
  '2d-vert': twoDVert,
  'background-compose': backgroundCompose,
} satisfies Record<string, string>)

export type ShaderName = keyof typeof SHADER_CODES
