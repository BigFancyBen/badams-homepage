import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  OneFactor,
  OneMinusDstAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  ZeroFactor,
  type Camera,
  type Scene,
} from "three";
import { HALF_W, HALL_Z1 } from "./hallPlan";
import { coneShader, glowShader, headShader, stickShader } from "./shaders";

/**
 * Everything that changes with the music, as four instanced batches rewritten every frame: soft
 * additive quads (pools, washes, flares, floor reflections), beam cones, laser ribbons and the
 * fixture bodies. A port of museum/scripts/fixtures.gd: call begin() at the start of a frame, the
 * setters while working out the show, flush() at the end. Colours are linear and carry their
 * intensity (they may pass 1). Arguments are plain numbers so a frame allocates nothing.
 */

const MAX_G = 1600;
const MAX_C = 240;
const MAX_S = 160;
const MAX_H = 200;

const K_SOFT = 0;
const K_FLARE = 1;
const K_STREAK = 2;
const K_WASH = 3;

interface Batch {
  mesh: InstancedMesh;
  mat: Float32Array;
  col: Float32Array;
  colAttr: InstancedBufferAttribute;
  max: number;
  n: number;
}

function batch(scene: Scene, geometry: BufferGeometry, material: ShaderMaterial, max: number, order: number): Batch {
  const mesh = new InstancedMesh(geometry, material, max);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const col = new Float32Array(max * 4);
  const colAttr = new InstancedBufferAttribute(col, 4);
  colAttr.setUsage(DynamicDrawUsage);
  geometry.setAttribute("iColor", colAttr);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.renderOrder = order;
  scene.add(mesh);
  return { mesh, mat: mesh.instanceMatrix.array as Float32Array, col, colAttr, max, n: 0 };
}

function additive(shader: { vertexShader: string; fragmentShader: string }, uniforms: ShaderMaterial["uniforms"]): ShaderMaterial {
  return new ShaderMaterial({
    ...shader,
    uniforms,
    /* Add the colour and leave alpha alone. Alpha marks the pictures (see post.ts): over one, light
       adds only as much as the picture leaves, so no beam washes a picture out. */
    blending: CustomBlending,
    blendSrc: OneMinusDstAlphaFactor,
    blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    depthWrite: false,
    side: DoubleSide,
    transparent: true,
  });
}

/** A unit ribbon in xz (z along the beam); the vertex shader turns it to face the camera. */
function ribbonGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5]), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** A moving head's barrel along z with the lens at -z (fixtures.gd `_head_mesh`, without the yoke). */
function headGeometry(): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const lens: number[] = [];
  const rings = [
    [0.3, 0.11],
    [0.22, 0.14],
    [0, 0.15],
    [-0.2, 0.16],
    [-0.26, 0.2],
    [-0.3, 0.2],
  ];
  const seg = 10;
  const tri = (a: number[], b: number[], c: number[], l: number) => {
    for (const v of [a, b, c]) {
      pos.push(v[0], v[1], v[2]);
      nor.push(v[3], v[4], v[5]);
      lens.push(l);
    }
  };
  for (let i = 0; i < seg; i++) {
    const a0 = (Math.PI * 2 * i) / seg;
    const a1 = (Math.PI * 2 * (i + 1)) / seg;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    for (let k = 0; k < rings.length - 1; k++) {
      const [z0, r0] = rings[k];
      const [z1, r1] = rings[k + 1];
      const p = [
        [c0 * r0, s0 * r0, z0, c0, s0, 0],
        [c1 * r0, s1 * r0, z0, c1, s1, 0],
        [c1 * r1, s1 * r1, z1, c1, s1, 0],
        [c0 * r1, s0 * r1, z1, c0, s0, 0],
      ];
      tri(p[0], p[1], p[2], 0);
      tri(p[0], p[2], p[3], 0);
    }
    /* rear cap, then the lens */
    tri([c0 * 0.11, s0 * 0.11, 0.3, 0, 0, 1], [c1 * 0.11, s1 * 0.11, 0.3, 0, 0, 1], [0, 0, 0.3, 0, 0, 1], 0);
    tri([c0 * 0.2, s0 * 0.2, -0.296, 0, 0, -1], [c1 * 0.2, s1 * 0.2, -0.296, 0, 0, -1], [0, 0, -0.296, 0, 0, -1], 1);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("lens", new BufferAttribute(new Float32Array(lens), 1));
  return g;
}

export class Fixtures {
  private g: Batch;
  private c: Batch;
  private s: Batch;
  private h: Batch;
  private coneMat: ShaderMaterial;
  private stickMat: ShaderMaterial;
  /* the camera's right, up and back axes, and where it is */
  private rx = 1;
  private ry = 0;
  private rz = 0;
  private ux = 0;
  private uy = 1;
  private uz = 0;
  private cx = 0;
  private cy = 0;
  private cz = 0;
  /** This frame's room flash, 0 to 1: strobes and blinders near the camera light the hall. */
  flashLevel = 0;
  /** Where the slice of hall ends (toward +z): reflections past it are dropped. */
  zEnd = 0;

  constructor(scene: Scene, mobile: boolean) {
    const glowMat = additive(glowShader, { haloBoost: { value: mobile ? 2.3 : 1.6 } });
    this.coneMat = additive(coneShader, { t: { value: 0 }, noiseOct: { value: mobile ? 1 : 2 } });
    this.stickMat = additive(stickShader, { pixel: { value: 0.0021 } });
    const headMat = new ShaderMaterial({ ...headShader, side: DoubleSide });
    this.h = batch(scene, headGeometry(), headMat, MAX_H, 0);
    this.g = batch(scene, new PlaneGeometry(1, 1), glowMat, MAX_G, 10);
    this.c = batch(scene, new CylinderGeometry(0.03, 1, 1, 16, 1, true), this.coneMat, MAX_C, 11);
    this.s = batch(scene, ribbonGeometry(), this.stickMat, MAX_S, 12);
  }

  /** Start a frame. `songTime` scrolls the haze; `pixel` is one pixel's size at 1 m, so lasers stay a pixel wide. */
  begin(camera: Camera, songTime: number, pixel: number): void {
    const e = camera.matrixWorld.elements;
    this.rx = e[0];
    this.ry = e[1];
    this.rz = e[2];
    this.ux = e[4];
    this.uy = e[5];
    this.uz = e[6];
    this.cx = e[12];
    this.cy = e[13];
    this.cz = e[14];
    this.g.n = this.c.n = this.s.n = this.h.n = 0;
    this.flashLevel = 0;
    this.coneMat.uniforms.t.value = songTime;
    this.stickMat.uniforms.pixel.value = pixel;
  }

  /** Upload this frame's instances. Returns how many there were. */
  flush(): number {
    let total = 0;
    for (const b of [this.g, this.c, this.s, this.h]) {
      b.mesh.count = b.n;
      b.mesh.instanceMatrix.clearUpdateRanges();
      b.mesh.instanceMatrix.addUpdateRange(0, b.n * 16);
      b.mesh.instanceMatrix.needsUpdate = true;
      b.colAttr.clearUpdateRanges();
      b.colAttr.addUpdateRange(0, b.n * 4);
      b.colAttr.needsUpdate = true;
      total += b.n;
    }
    return total;
  }

  private put(
    b: Batch,
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    ox: number, oy: number, oz: number,
    r: number, g: number, bl: number, kind: number,
  ): void {
    const m = b.mat;
    const k = b.n * 16;
    m[k] = ax;
    m[k + 1] = ay;
    m[k + 2] = az;
    m[k + 3] = 0;
    m[k + 4] = bx;
    m[k + 5] = by;
    m[k + 6] = bz;
    m[k + 7] = 0;
    m[k + 8] = cx;
    m[k + 9] = cy;
    m[k + 10] = cz;
    m[k + 11] = 0;
    m[k + 12] = ox;
    m[k + 13] = oy;
    m[k + 14] = oz;
    m[k + 15] = 1;
    const c = b.col;
    const j = b.n * 4;
    c[j] = r;
    c[j + 1] = g;
    c[j + 2] = bl;
    c[j + 3] = kind;
    b.n++;
  }

  /** Camera-facing flare or halo. Mirrors itself in the glossy floor, and a white-hot one near the camera flashes the room. */
  glowBB(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    if (this.g.n >= MAX_G || r + g + b < 0.03) return;
    /* the camera's back axis is not needed: a quad has no depth */
    this.put(this.g, this.rx * size, this.ry * size, this.rz * size, this.ux * size, this.uy * size, this.uz * size, 0, 0, 1, x, y, z, r, g, b, size <= 6 ? K_FLARE : K_SOFT);
    const m = Math.max(r, g, b);
    if (size >= 1 && size <= 6 && m > 0.5 && g > r * 0.3) {
      const dx = x - this.cx;
      const dy = y - this.cy;
      const dz = z - this.cz;
      this.flashLevel = Math.max(this.flashLevel, (Math.min(m, 1.6) * 0.55) / (1 + (dx * dx + dy * dy + dz * dz) / 180));
    }
    if (y > 0.5 && size <= 6 && m > 0.35 && size >= 0.4) {
      /* where the sight line to the mirrored source crosses the floor */
      const camY = Math.max(this.cy, 0.5);
      const t = camY / (camY + y);
      const fx = this.cx + (x - this.cx) * t;
      const fz = this.cz + (z - this.cz) * t;
      if (Math.abs(fx) > HALF_W - 0.1 || fz > this.zEnd || fz < HALL_Z1) return;
      const w = Math.max(size * t * 1.1, 0.12);
      const k = 0.42 / (1 + y * 0.07);
      this.streak(fx, fz, w, w * 8 + 0.6, r * k, g * k, b * k);
    }
  }

  /** Soft pool lying on the floor or the deck, with its reflection streak. */
  glowFloor(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    if (this.g.n >= MAX_G || r + g + b < 0.03) return;
    const fy = Math.max(y, 0) + 0.03;
    this.put(this.g, size, 0, 0, 0, 0, -size, 0, 1, 0, x, fy, z, r, g, b, K_SOFT);
    if (size < 12 && Math.max(r, g, b) > 0.12) this.streak(x, z, size * 0.22, size * 1.6, r * 0.5, g * 0.5, b * 0.5);
  }

  /** Wash on a side wall (side -1 left, +1 right), w along the wall and h up. */
  glowWall(x: number, y: number, z: number, side: number, w: number, h: number, r: number, g: number, b: number): void {
    if (this.g.n >= MAX_G || r + g + b < 0.03) return;
    this.put(this.g, 0, 0, side * w, 0, h, 0, -side, 0, 0, x, y, z, r, g, b, K_SOFT);
  }

  /** Uplight scallop on a side wall: (x, y, z) is the bottom centre, bright there. */
  washUp(x: number, y: number, z: number, side: number, w: number, h: number, r: number, g: number, b: number): void {
    if (this.g.n >= MAX_G || r + g + b < 0.03) return;
    this.put(this.g, 0, 0, side * w, 0, h, 0, -side, 0, 0, x, y + h * 0.5, z, r, g, b, K_WASH);
  }

  /** Fake floor reflection: a streak from the hit point toward the camera. */
  streak(x: number, z: number, w: number, l: number, r: number, g: number, b: number): void {
    if (this.g.n >= MAX_G || r + g + b < 0.03) return;
    let dx = this.cx - x;
    let dz = this.cz - z;
    const d = Math.hypot(dx, dz);
    if (d < 0.5) return;
    dx /= d;
    dz /= d;
    this.put(this.g, -dz * w, 0, dx * w, dx * l, 0, dz * l, 0, 1, 0, x + dx * l * 0.44, 0.035, z + dz * l * 0.44, r, g, b, K_STREAK);
  }

  /* An orthonormal frame around direction d (architecture.gd `look`): x across, y up-ish. */
  private fx = 1;
  private fy = 0;
  private fz = 0;
  private gx = 0;
  private gy = 1;
  private gz = 0;
  private frame(dx: number, dy: number, dz: number): void {
    /* z = -d; x = up × z; y = z × x, with up swapped to +x when d is nearly vertical */
    const zx = -dx;
    const zy = -dy;
    const zz = -dz;
    let x0: number;
    let x1: number;
    let x2: number;
    if (Math.abs(dy) < 0.97) {
      x0 = zz;
      x1 = 0;
      x2 = -zx;
    } else {
      x0 = 0;
      x1 = -zz;
      x2 = zy;
    }
    const l = Math.hypot(x0, x1, x2) || 1;
    x0 /= l;
    x1 /= l;
    x2 /= l;
    this.fx = x0;
    this.fy = x1;
    this.fz = x2;
    this.gx = zy * x2 - zz * x1;
    this.gy = zz * x0 - zx * x2;
    this.gz = zx * x1 - zy * x0;
  }

  /** Beam in haze from o along d (unit), `len` long, radius `rad` at the far end. */
  cone(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, len: number, rad: number, r: number, g: number, b: number): void {
    if (this.c.n >= MAX_C || r + g + b < 0.03) return;
    this.frame(dx, dy, dz);
    const h = len * 0.5;
    this.put(this.c, this.fx * rad, this.fy * rad, this.fz * rad, -dx * len, -dy * len, -dz * len, -this.gx * rad, -this.gy * rad, -this.gz * rad, ox + dx * h, oy + dy * h, oz + dz * h, r, g, b, 0);
  }

  /** Laser from o along d (unit). Where it ends on the floor or a side wall it leaves a hot spot. */
  stick(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, len: number, w: number, r: number, g: number, b: number): void {
    if (this.s.n >= MAX_S || r + g + b < 0.03 || len < 0.1) return;
    this.frame(dx, dy, dz);
    const h = len * 0.5;
    this.put(this.s, this.fx * w, this.fy * w, this.fz * w, this.gx * w, this.gy * w, this.gz * w, -dx * len, -dy * len, -dz * len, ox + dx * h, oy + dy * h, oz + dz * h, r, g, b, 0);
    const ex = ox + dx * len;
    const ey = oy + dy * len;
    const ez = oz + dz * len;
    if (ey < 0.1) this.glowFloor(ex, 0, ez, 1.1, r * 0.8, g * 0.8, b * 0.8);
    else if (Math.abs(ex) > HALF_W - 0.2) this.glowWall(Math.sign(ex) * 6.93, ey, ez, Math.sign(ex), 1, 1, r * 1.1, g * 1.1, b * 1.1);
  }

  /** Fixture body pivoting at o, aimed along d (unit); (r, g, b) is the lens glow. */
  head(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, r: number, g: number, b: number, sc = 1): void {
    if (this.h.n >= MAX_H) return;
    this.frame(dx, dy, dz);
    this.put(this.h, this.fx * sc, this.fy * sc, this.fz * sc, this.gx * sc, this.gy * sc, this.gz * sc, -dx * sc, -dy * sc, -dz * sc, ox, oy, oz, r, g, b, 0);
  }
}

export const hash01 = (x: number): number => {
  const v = Math.sin(x * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};
