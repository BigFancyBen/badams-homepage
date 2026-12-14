import {
  Color,
  CustomBlending,
  DataTexture,
  DoubleSide,
  OneFactor,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  SrcColorFactor,
  TextureLoader,
  Vector3,
  Vector4,
  ZeroFactor,
  type IUniform,
  type Texture,
} from "three";
import { contactShader, floorShader, pbrShader } from "./shaders";

/** The ambient colour and the two real lights every lit surface reads (museum/scripts/lite.gd). */
export interface Lite {
  [uniform: string]: IUniform;
  ltAmbient: IUniform<Vector3>;
  ltSpotPos: IUniform<Vector4>;
  ltSpotDir: IUniform<Vector4>;
  ltSpotCol: IUniform<Vector4>;
  ltOmniPos: IUniform<Vector4>;
  ltOmniCol: IUniform<Vector4>;
}

const SPOT_RANGE = 17;
const OMNI_RANGE = 17;

export function makeLite(): Lite {
  /* post.gd: AMBIENT_COLOR (0.62, 0.4, 0.38) at energy 0.15 */
  const a = new Color().setRGB(0.62, 0.4, 0.38, SRGBColorSpace);
  return {
    ltAmbient: { value: new Vector3(a.r, a.g, a.b).multiplyScalar(0.15) },
    ltSpotPos: { value: new Vector4(0, 10, 0, SPOT_RANGE) },
    ltSpotDir: { value: new Vector4(0, -1, 0, Math.cos((44 * Math.PI) / 180)) },
    ltSpotCol: { value: new Vector4(0, 0, 0, 1) },
    ltOmniPos: { value: new Vector4(0, 10, 0, OMNI_RANGE) },
    ltOmniCol: { value: new Vector4(0, 0, 0, 1.3) },
  };
}

/** An sRGB colour as the linear vector a shader multiplies by. */
export function srgb(r: number, g: number, b: number): Vector3 {
  const c = new Color().setRGB(r, g, b, SRGBColorSpace);
  return new Vector3(c.r, c.g, c.b);
}

/** A scan set under /public/museum-lite: its colour map, and where they are worth their bytes a roughness and a normal map. */
interface ScanSet {
  albedo: string;
  /** A roughness map's name, or the scan's average roughness where the map is nearly flat. */
  rough: string | number;
  normal?: string;
}

const SETS = {
  wall: { albedo: "wall", rough: 0.515, normal: "wall-normal" },
  wood: { albedo: "wood", rough: 0.328 },
  brass: { albedo: "brass", rough: "brass-rough" },
  velvet: { albedo: "velvet", rough: 0.726 },
  steel: { albedo: "steel", rough: "steel-rough" },
  deck: { albedo: "deck", rough: 0.936, normal: "deck-normal" },
} satisfies Record<string, ScanSet>;

export interface PbrOptions {
  /** Texture repeats per world metre. */
  uvScale?: number;
  tint?: Vector3;
  roughMult?: number;
  normalStrength?: number;
  metallic?: number;
  spec?: number;
  /** On top faces run the texture's u along world z (wood grain along the hall). */
  grainSwap?: boolean;
  sheen?: Vector3;
  sheenPow?: number;
  /** How hard the three projections blend on a curved surface. */
  sharp?: number;
  /** Sample one axis only, whatever the tier (flat walls). */
  cheap?: boolean;
  /** Light the surface gives off whatever lights it (linear). */
  emission?: Vector3;
}

/** The scans' metallic maps are not shipped; this is their average (materials.gd does the same on its mobile tier). */
const METAL_AVG = 0.85;
/** aged gold: the pale scanned brass pulled down to a warm, slightly dull gold */
const BRASS: PbrOptions = { uvScale: 4, tint: srgb(0.62, 0.45, 0.22), roughMult: 1.15, normalStrength: 0.7, metallic: 0.65 * METAL_AVG };

export type MatName = "wall" | "stone" | "wood_dark" | "trim_brass" | "frame" | "frame_step" | "mat_board" | "velvet" | "truss" | "fixture_head" | "stage_deck";

/**
 * The material library, a port of museum/scripts/materials.gd: every surface material is made
 * here and handed out by role name, sharing its textures. It also counts what it loads.
 */
export class Materials {
  /** Every image requested, by URL. */
  readonly urls: string[] = [];
  private pending: Promise<void>[] = [];
  private loader = new TextureLoader();
  private textures = new Map<string, Texture>();
  private cache = new Map<string, ShaderMaterial>();

  constructor(
    readonly lite: Lite,
    private mobile: boolean,
    readonly anisotropy: number,
  ) {}

  /** Resolves when everything requested so far is on the GPU (or failed to load). */
  settled(): Promise<void> {
    return Promise.all(this.pending).then(() => undefined);
  }

  /** An image under /public, loaded once. `repeat` for the tiling scans. `flip` false keeps the image's top row at v = 0, as Godot's UVs have it. */
  image(url: string, colour: boolean, repeat: boolean, flip = true): Texture {
    const hit = this.textures.get(url);
    if (hit) return hit;
    this.urls.push(url);
    let done: () => void = () => {};
    this.pending.push(new Promise<void>((resolve) => (done = resolve)));
    const t = this.loader.load(url, done, undefined, done);
    if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
    if (colour) t.colorSpace = SRGBColorSpace;
    t.flipY = flip;
    t.anisotropy = this.anisotropy;
    this.textures.set(url, t);
    return t;
  }

  /** One of the tiling scans under /public/museum-lite. */
  scan(name: string, colour: boolean): Texture {
    return this.image(`/museum-lite/${name}.webp`, colour, true);
  }

  /** A 1x1 texture of one grey value: stands in for a map that is nearly flat. */
  private flat(v: number): Texture {
    const key = `flat:${v}`;
    let t = this.textures.get(key);
    if (!t) {
      const b = Math.round(v * 255);
      t = new DataTexture(new Uint8Array([b, b, b, 255]), 1, 1);
      t.needsUpdate = true;
      this.textures.set(key, t);
    }
    return t;
  }

  /** A scanned surface (materials.gd `pbr`). A new material each call. */
  pbr(set: keyof typeof SETS, o: PbrOptions = {}): ShaderMaterial {
    const s: ScanSet = SETS[set];
    const useN = !this.mobile && s.normal !== undefined;
    const defines: Record<string, string> = {};
    if (useN) defines.USE_N = "";
    if (this.mobile || o.cheap) defines.CHEAP = "";
    return new ShaderMaterial({
      ...pbrShader,
      defines,
      uniforms: {
        ...this.lite,
        texA: { value: this.scan(s.albedo, true) },
        texR: { value: typeof s.rough === "number" ? this.flat(s.rough) : this.scan(s.rough, false) },
        texN: { value: useN && s.normal ? this.scan(s.normal, false) : null },
        normalStrength: { value: o.normalStrength ?? 1 },
        uvScale: { value: o.uvScale ?? 1 },
        sharp: { value: o.sharp ?? 6 },
        grainSwap: { value: o.grainSwap ?? false },
        tint: { value: o.tint ?? new Vector3(1, 1, 1) },
        roughMult: { value: o.roughMult ?? 1 },
        metallic: { value: o.metallic ?? 0 },
        spec: { value: o.spec ?? 0.5 },
        sheenColor: { value: o.sheen ?? new Vector3(0, 0, 0) },
        sheenPow: { value: o.sheenPow ?? 3 },
        emission: { value: o.emission ?? new Vector3(0, 0, 0) },
      },
    });
  }

  /** The polished black marble floor (mat_floor.gdshader). */
  floor(): ShaderMaterial {
    return new ShaderMaterial({
      ...floorShader,
      defines: this.mobile ? {} : { USE_N: "" },
      uniforms: {
        ...this.lite,
        texA: { value: this.scan("floor", true) },
        texR: { value: this.scan("floor-rough", false) },
        texN: { value: this.mobile ? null : this.scan("floor-normal", false) },
        tint: { value: new Vector3(1, 1, 1) },
      },
    });
  }

  /** The soft contact shadows: multiplied onto whatever is behind them, after the lights (arch_contact.gdshader). */
  contact(): ShaderMaterial {
    return new ShaderMaterial({
      ...contactShader,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: CustomBlending,
      blendSrc: ZeroFactor,
      blendDst: SrcColorFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
    });
  }

  /** The shared material for a role (materials.gd `get_mat`). */
  get(name: MatName): ShaderMaterial {
    let m = this.cache.get(name);
    if (!m) {
      m = this.make(name);
      this.cache.set(name, m);
    }
    return m;
  }

  private make(name: MatName): ShaderMaterial {
    switch (name) {
      case "wall":
        return this.pbr("wall", { uvScale: 0.4, tint: srgb(0.56, 0.5, 0.41), spec: 0.45, sharp: 4, cheap: true });
      case "stone":
        return this.pbr("wall", { uvScale: 0.8, tint: srgb(0.5, 0.43, 0.32), normalStrength: 1.6, roughMult: 1.1 });
      case "wood_dark":
        return this.pbr("wood", { uvScale: 1.1, roughMult: 1.15, grainSwap: true, spec: 0.55 });
      case "trim_brass":
        return this.pbr("brass", BRASS);
      case "frame":
        return this.pbr("brass", { ...BRASS, uvScale: 3, metallic: 0.6 * METAL_AVG, tint: srgb(0.72, 0.55, 0.3) });
      case "frame_step":
        return this.pbr("wood", { uvScale: 2, roughMult: 1.1, tint: srgb(0.85, 0.82, 0.8) });
      case "mat_board":
        return this.pbr("wall", { uvScale: 3, tint: srgb(0.78, 0.74, 0.64), normalStrength: 0.5, roughMult: 1.2, spec: 0.3 });
      case "velvet":
        return this.pbr("velvet", { uvScale: 6, tint: srgb(0.5, 0.09, 0.1), spec: 0.25, sheen: srgb(0.55, 0.05, 0.09), sheenPow: 2.5 });
      case "truss":
        return this.pbr("steel", { uvScale: 2, tint: srgb(0.5, 0.5, 0.52), roughMult: 1.1, metallic: 0.75 * METAL_AVG });
      case "fixture_head":
        return this.pbr("steel", { uvScale: 4, tint: srgb(0.38, 0.38, 0.4), metallic: 0.75 * METAL_AVG });
      case "stage_deck":
        return this.pbr("deck", { uvScale: 0.5, tint: new Vector3(1.67, 1.67, 1.82), roughMult: 0.75, spec: 0.6 });
    }
  }

  dispose(): void {
    for (const t of this.textures.values()) t.dispose();
    for (const m of this.cache.values()) m.dispose();
  }
}
