import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Matrix3,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  Vector4,
  type IUniform,
  type Scene,
  type Texture,
} from "three";
import { ART_CY, HALF_W, HALL_Z1, PIC_X, ST_Z0, ST_Z1, TRUSS_Y, WALL_H, type Plan } from "./hallPlan";
import { artShader, floorShader, solidShader, wallShader } from "./shaders";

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

/** A surface for the merged static mesh: linear albedo, roughness, metalness. */
export interface Surface {
  r: number;
  g: number;
  b: number;
  rough: number;
  metal: number;
}

function surface(sr: number, sg: number, sb: number, rough: number, metal = 0): Surface {
  const c = new Color().setRGB(sr, sg, sb, SRGBColorSpace);
  return { r: c.r, g: c.g, b: c.b, rough, metal };
}

export const SURFACES = {
  walnut: surface(0.2, 0.125, 0.08, 0.45),
  walnutDark: surface(0.13, 0.085, 0.06, 0.55),
  cream: surface(0.78, 0.74, 0.66, 0.9),
  limestone: surface(0.6, 0.56, 0.48, 0.85),
  gold: surface(0.62, 0.45, 0.22, 0.42, 0.65),
  steel: surface(0.3, 0.3, 0.32, 0.5, 0.85),
  rubber: surface(0.12, 0.12, 0.125, 0.8),
  deck: surface(0.2, 0.19, 0.18, 0.5),
};

/**
 * Every static box and cylinder in the slice, baked into one mesh (one draw call): mouldings,
 * columns, frames, truss, the stage's hardware. The Godot scene does the same with its batches
 * (architecture.gd), with bevelled profiles this does not have.
 */
export class Solids {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private mr: number[] = [];
  private idx: number[] = [];
  private unitBox = new BoxGeometry(1, 1, 1);
  private m = new Matrix4();
  private nm = new Matrix3();
  private v = new Vector3();
  private q = new Quaternion();
  private e = new Euler();
  private p = new Vector3();
  private s = new Vector3();

  add(geo: BufferGeometry, m: Matrix4, surf: Surface): void {
    const p = geo.getAttribute("position");
    const n = geo.getAttribute("normal");
    const base = this.pos.length / 3;
    this.nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.v.fromBufferAttribute(n, i).applyMatrix3(this.nm).normalize();
      this.nor.push(this.v.x, this.v.y, this.v.z);
      this.col.push(surf.r, surf.g, surf.b);
      this.mr.push(surf.rough, surf.metal);
    }
    const index = geo.getIndex();
    if (index) for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
  }

  /** A box of size (sx, sy, sz) centred at (x, y, z), optionally turned (radians, XYZ order). */
  box(sx: number, sy: number, sz: number, x: number, y: number, z: number, surf: Surface, rx = 0, ry = 0, rz = 0): void {
    this.q.setFromEuler(this.e.set(rx, ry, rz));
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    this.add(this.unitBox, this.m, surf);
  }

  /**
   * A box truss along one axis from `a` to `b` (which differ on that axis only): four chords and a
   * square rung every metre. `half` is half its width.
   */
  truss(ax: number, ay: number, az: number, bx: number, by: number, bz: number, half: number, surf: Surface): void {
    const axis = Math.abs(bx - ax) > 0.01 ? 0 : Math.abs(by - ay) > 0.01 ? 1 : 2;
    const len = [bx - ax, by - ay, bz - az][axis];
    const mid = [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2];
    const u = (axis + 1) % 3;
    const w = (axis + 2) % 3;
    const t = 0.05;
    const size = [0, 0, 0];
    const at = [0, 0, 0];
    for (const su of [-1, 1]) {
      for (const sw of [-1, 1]) {
        size[axis] = Math.abs(len);
        size[u] = t;
        size[w] = t;
        at[axis] = mid[axis];
        at[u] = mid[u] + su * half;
        at[w] = mid[w] + sw * half;
        this.box(size[0], size[1], size[2], at[0], at[1], at[2], surf);
      }
    }
    const rungs = Math.max(1, Math.round(Math.abs(len)));
    for (let k = 0; k <= rungs; k++) {
      const along = [ax, ay, az][axis] + (len * k) / rungs;
      for (const [span, fixed] of [
        [u, w],
        [w, u],
      ]) {
        for (const sf of [-1, 1]) {
          size[axis] = t * 0.7;
          size[span] = half * 2;
          size[fixed] = t * 0.7;
          at[axis] = along;
          at[span] = mid[span];
          at[fixed] = mid[fixed] + sf * half;
          this.box(size[0], size[1], size[2], at[0], at[1], at[2], surf);
        }
      }
    }
  }

  build(lite: Lite): Mesh {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("aCol", new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute("aMr", new BufferAttribute(new Float32Array(this.mr), 2));
    g.setIndex(new BufferAttribute(new Uint32Array(this.idx), 1));
    const mesh = new Mesh(g, new ShaderMaterial({ ...solidShader, uniforms: lite, side: DoubleSide }));
    mesh.frustumCulled = false;
    this.pos = this.nor = this.col = this.mr = this.idx = [];
    return mesh;
  }
}

/** A light aimed at a picture: where it hangs and where it lands. */
export interface ArtLight {
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  ty: number;
  tz: number;
}
export interface BayBuild {
  artLights: ArtLight[];
  /** Each picture: its centre on the wall and its size, and its brightness (the show sets it; 1 is the source image). */
  frames: { y: number; z: number; w: number; h: number; level: IUniform<number> }[];
}

export interface Hall {
  bays: BayBuild[];
  /** Resolves when every picture and the two surface scans are on the GPU. */
  loaded: Promise<void>;
  /** Bytes of image data requested, by URL (same-origin, so the sizes are readable). */
  urls: string[];
}

function repeating(t: Texture, srgb: boolean, anisotropy: number): Texture {
  t.wrapS = t.wrapT = RepeatWrapping;
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/**
 * The hall's shell, the gallery wall's dressing and the pictures. `images[b]` are exhibit b's
 * files under /public, in the order the plan's pictures are in.
 */
export function buildHall(scene: Scene, solids: Solids, lite: Lite, plan: Plan, images: string[][], anisotropy: number): Hall {
  const loader = new TextureLoader();
  const urls: string[] = [];
  const pending: Promise<unknown>[] = [];
  const load = (url: string): Texture => {
    urls.push(url);
    let done: () => void = () => {};
    pending.push(new Promise<void>((resolve) => (done = resolve)));
    return loader.load(url, done, undefined, done);
  };

  const z0 = HALL_Z1;
  const z1 = plan.zEnd;
  const len = z1 - z0;
  const zc = (z0 + z1) / 2;

  /* floor, walls, ceiling, the wall behind the stage */
  const plaster = repeating(load("/museum-lite/wall.webp"), true, anisotropy);
  const floorMat = new ShaderMaterial({
    ...floorShader,
    uniforms: {
      ...lite,
      texA: { value: repeating(load("/museum-lite/floor.webp"), true, anisotropy) },
      texR: { value: repeating(load("/museum-lite/floor-rough.webp"), false, anisotropy) },
      tint: { value: new Vector3(1, 1, 1) },
    },
  });
  const tintOf = (r: number, g: number, b: number) => {
    const c = new Color().setRGB(r, g, b, SRGBColorSpace);
    return new Vector3(c.r, c.g, c.b);
  };
  const wallMat = new ShaderMaterial({
    ...wallShader,
    uniforms: { ...lite, texA: { value: plaster }, tint: { value: tintOf(0.56, 0.5, 0.41) }, rough: { value: 0.85 } },
  });
  const ceilMat = new ShaderMaterial({
    ...wallShader,
    uniforms: { ...lite, texA: { value: plaster }, tint: { value: tintOf(0.3, 0.27, 0.24) }, rough: { value: 0.9 } },
  });
  const plane = (w: number, h: number, mat: ShaderMaterial, x: number, y: number, z: number, rx: number, ry: number) => {
    const m = new Mesh(new PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    m.frustumCulled = false;
    scene.add(m);
  };
  plane(HALF_W * 2, len, floorMat, 0, 0, zc, -Math.PI / 2, 0);
  plane(HALF_W * 2, len, ceilMat, 0, WALL_H, zc, Math.PI / 2, 0);
  plane(len, WALL_H, wallMat, HALF_W, WALL_H / 2, zc, 0, -Math.PI / 2);
  plane(len, WALL_H, wallMat, -HALF_W, WALL_H / 2, zc, 0, Math.PI / 2);
  plane(HALF_W * 2, WALL_H, wallMat, 0, WALL_H / 2, ST_Z1, 0, 0);

  /* mouldings along both walls, from the stage's front edge to the end of the slice */
  const S = SURFACES;
  const ml = z1 - ST_Z0;
  const mz = (z1 + ST_Z0) / 2;
  for (const sx of [-1, 1]) {
    solids.box(0.07, 0.32, ml, sx * 6.965, 0.16, mz, S.walnut);
    solids.box(0.03, 0.8, ml, sx * 6.985, 0.72, mz, S.walnutDark);
    solids.box(0.09, 0.1, ml, sx * 6.955, 1.15, mz, S.walnut);
    solids.box(0.06, 0.07, ml, sx * 6.97, 5.95, mz, S.gold);
    solids.box(0.2, 0.15, ml, sx * 6.9, 8.52, mz, S.cream);
    solids.box(0.36, 0.36, ml, sx * 6.82, 8.82, mz, S.cream);
    /* the long rails the art lights hang from */
    solids.box(0.28, 0.28, ml, sx * 3.6, TRUSS_Y + 0.5, mz, S.steel);
  }

  /* a column in each gap between exhibits, on both walls */
  const shaft = new CylinderGeometry(0.36, 0.4, 7.9, 24, 1, true);
  const m4 = new Matrix4();
  for (const z of plan.columns) {
    for (const sx of [-1, 1]) {
      solids.box(1, 0.35, 1, sx * 6.5, 0.175, z, S.limestone);
      solids.box(0.86, 0.1, 0.86, sx * 6.5, 0.4, z, S.limestone);
      solids.add(shaft, m4.makeTranslation(sx * 6.5, 0.45 + 3.95, z), S.limestone);
      solids.box(0.86, 0.1, 0.86, sx * 6.5, 8.4, z, S.limestone);
      solids.box(1, 0.35, 1, sx * 6.5, 8.62, z, S.limestone);
    }
  }

  const bays: BayBuild[] = plan.bays.map((bay, b) => {
    const out: BayBuild = { artLights: [], frames: [] };
    /* the truss over the bay, the blinder housings, the wash cans on the floor */
    for (const dz of [-0.6, 0.6]) solids.box(HALF_W * 2, 0.28, 0.28, 0, TRUSS_Y + 0.5, bay.z + dz, S.steel);
    for (const sx of [-1, 1]) {
      solids.box(0.7, 0.3, 0.28, sx * 5.8, 7.2, bay.z, S.steel);
      solids.box(0.04, WALL_H - 7.35, 0.04, sx * 5.8, (WALL_H + 7.35) / 2, bay.z, S.steel);
      for (const sz of [-1, 1]) {
        const pz = bay.z + sz * 2.6;
        solids.box(0.46, 0.06, 0.4, sx * 6.25, 0.03, pz, S.steel);
        solids.box(0.3, 0.42, 0.28, sx * 6.34, 0.32, pz, S.steel, 0, 0, -sx * 0.75);
      }
    }
    bay.pics.forEach((pic, i) => {
      const y = ART_CY + pic.cy;
      const z = bay.z + pic.cx;
      const tex = images[b]?.[i] ? load(images[b][i]) : null;
      if (tex) {
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = anisotropy;
      }
      const level = { value: 0.97 };
      const quad = new Mesh(new PlaneGeometry(pic.w, pic.h), new ShaderMaterial({ ...artShader, uniforms: { map: { value: tex }, level }, toneMapped: false }));
      quad.position.set(PIC_X, y, z);
      quad.rotation.y = -Math.PI / 2;
      scene.add(quad);
      out.frames.push({ y, z, w: pic.w, h: pic.h, level });
      /* mat board, then the moulding around it */
      solids.box(0.02, pic.h + 0.4, pic.w + 0.4, 6.95, y, z, S.cream);
      const ow = pic.w + 0.58;
      const oh = pic.h + 0.58;
      for (const s of [-1, 1]) {
        solids.box(0.09, 0.09, ow, 6.9, y + s * (oh / 2 - 0.045), z, S.gold);
        solids.box(0.09, oh - 0.18, 0.09, 6.9, y, z + s * (ow / 2 - 0.045), S.gold);
      }
      /* the spots on the picture: two for the lead one */
      const nsp = i === 0 ? 2 : 1;
      for (let k = 0; k < nsp; k++) {
        const off = nsp === 1 ? 0 : (k === 0 ? -1 : 1) * pic.w * 0.28;
        const light = { sx: 3.6, sy: 8.1, sz: z + off * 1.5, tx: PIC_X, ty: y, tz: z + off };
        out.artLights.push(light);
        solids.box(0.16, 0.1, 0.16, light.sx, TRUSS_Y + 0.34, light.sz, S.steel);
      }
    });
    return out;
  });

  return { bays, loaded: Promise.all(pending).then(() => undefined), urls };
}
