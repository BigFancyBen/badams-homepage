import { BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, Matrix3, Matrix4, Mesh, Quaternion, ShaderMaterial, SRGBColorSpace, Vector3, type IUniform } from "three";
import type { Lite } from "./materials";
import { solidShader } from "./shaders";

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
  /** How hard the stage rig is running, 0..1: the red spill on the stage hardware follows it. */
  readonly rig: IUniform<number> = { value: 0.3 };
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
    const mesh = new Mesh(g, new ShaderMaterial({ ...solidShader, uniforms: { ...lite, rig: this.rig }, side: DoubleSide }));
    mesh.frustumCulled = false;
    this.pos = this.nor = this.col = this.mr = this.idx = [];
    return mesh;
  }
}
