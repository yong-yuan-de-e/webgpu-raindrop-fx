export declare const SHADER_CODES: Readonly<{
    compose: string;
    droplet: string;
    'droplet-vert': string;
    metaball: string;
    erase: string;
    blur: string;
    'env-bake': string;
    'water-film-surface': string;
    '2d-frag': string;
    '2d-vert': string;
    'background-compose': string;
}>;
export type ShaderName = keyof typeof SHADER_CODES;
