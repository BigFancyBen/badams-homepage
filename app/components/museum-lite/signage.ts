import {
  CanvasTexture,
  CustomBlending,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  OneFactor,
  OneMinusDstAlphaFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  SrcAlphaFactor,
  Vector2,
  ZeroFactor,
  type IUniform,
  type Scene,
  type Texture,
} from "three";
import { arc, ArchMesh, BACK, RIGHT, UP, type Profile, type V3 } from "./archMesh";
import { fposmod, type Beat } from "./beat";
import { hash01, type Fixtures } from "./fixtures";
import { archAo, plaqueFrame } from "./hall";
import { HALF_W, MQ_Z, ST_Z0, WALL_H, type Plan } from "./hallPlan";
import { srgb, type Materials, type PbrOptions } from "./materials";
import { plaqueMask } from "./plaque";
import { bulbShader, haloShader, neonFaceShader, neonGlowShader, neonShader, plateShader } from "./signShaders";
import { SURFACES, type Solids } from "./solids";

/**
 * The signs, a port of museum/scripts/signage.gd and stage_sign.gd: the marquee over the hall's
 * entrance (a stone header with moulded steel and brass frames, a recessed enamel face carrying
 * the glass-neon script, a ring of chaser bulbs, a bulb soffit and a transformer on the wall), the
 * second neon set into the stage's deck fascia, and each exhibit's engraved brass plaque.
 */

/* sign_text_data.gd, written by the Godot project's sign bake */
const ASPECT = 3.828037;
const HALF_STROKE = 12.538404 / (2 * 96);
const INK_U0 = 0.052117;
const INK_U1 = 0.947883;
const NG = 12;
const CLIPS: readonly [number, number][] = [
  [0.073242, 0.213084], [0.404297, 0.261682], [0.783203, 0.261682], [0.055664, 0.485981], [0.388672, 0.538318],
  [0.769531, 0.542056], [0.655273, 0.557009], [0.206055, 0.590654], [0.525391, 0.590654], [0.90918, 0.590654],
  [0.308594, 0.601869], [0.836914, 0.695327], [0.130859, 0.706542], [0.439453, 0.747664], [0.713867, 0.770093],
];

const PANEL_W = 12.4;
const OPEN_H = PANEL_W / ASPECT;
const OPEN_C = 6.7;
const MQ_Y0 = 4.4;
const SIGN_W = PANEL_W * (INK_U1 - INK_U0);
/* the transformer's pilot light */
const LED: V3 = [6.72 - 0.16, 3.4, MQ_Z - 0.9];

/* stage_sign.gd */
const ST_PANEL_HW = 3.9;
const ST_Y0 = 0.15;
const ST_Y1 = 1.05;
const ST_QUAD_H = 1.2;
const ST_CY = (ST_Y0 + ST_Y1) / 2;

/** How far from the camera (metres along the hall) a plaque's text is drawn. */
const PLAQUE_REACH = 22;

/** sign_mesh.gd `ring`: a rectangular ring of outer half-extents (hw, hh) facing +z; the profile is (inset from the outer edge, z), from the outside inwards. */
function ring(m: ArchMesh, c: V3, hw: number, hh: number, profile: readonly [number, number][]): void {
  const p: Profile = [...profile].reverse().map(([inset, z]) => [z, -inset] as const);
  m.sweepRect(p, c, RIGHT, UP, BACK, hw, hh, undefined, 15, 0);
}

/** A cylinder of radius r and length l along `axis`, centred at p. */
function cyl(m: ArchMesh, r: number, l: number, p: V3, axis: "x" | "y" | "z" = "y", segs = 10): void {
  const xf = new Matrix4();
  if (axis === "z") xf.makeRotationX(Math.PI / 2);
  else if (axis === "x") xf.makeRotationZ(Math.PI / 2);
  xf.setPosition(p[0], p[1], p[2]);
  const prev = m.xf;
  m.xf = xf;
  m.lathe([[0, -l / 2], [r, -l / 2], [r, l / 2], [0, l / 2]], [0, 0, 0], segs);
  m.xf = prev;
}

/** A sphere scaled to (rx, ry, rz). */
function blob(m: ArchMesh, rx: number, ry: number, rz: number, p: V3): void {
  const xf = new Matrix4().makeScale(rx, ry, rz).setPosition(p[0], p[1], p[2]);
  const prev = m.xf;
  m.xf = xf;
  m.lathe(arc(0, 0, 1, -90, 90, 4), [0, 0, 0], 8);
  m.xf = prev;
}

/** Where distance d around a w x h rectangle (from its bottom-left corner, counter-clockwise) is. */
function loopPos(d: number, w: number, h: number, cx: number, cy: number, z: number): V3 {
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  if (d < w) return [x0 + d, y0, z];
  if (d < w + h) return [x0 + w, y0 + (d - w), z];
  if (d < 2 * w + h) return [x0 + w - (d - w - h), y0 + h, z];
  return [x0, y0 + h - (d - 2 * w - h), z];
}

/** A tiling 256 x 256 cloud (four octaves of value noise): the plaques' brushing and patina read it. */
function noiseTexture(): DataTexture {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  const lattice = (period: number, seed: number) => {
    const g = new Float32Array(period * period);
    for (let i = 0; i < g.length; i++) g[i] = hash01(i * 1.37 + seed * 17.3);
    return g;
  };
  const octaves = [4, 8, 16, 32].map((p, o) => ({ p, g: lattice(p, o + 1), w: 1 / (1 << o) }));
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      let norm = 0;
      for (const { p, g, w } of octaves) {
        const fx = (x / N) * p;
        const fy = (y / N) * p;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = fx - x0;
        const ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        const at = (ix: number, iy: number) => g[(iy % p) * p + (ix % p)];
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
        v += (a + (b - a) * sy) * w;
        norm += w;
      }
      const c = Math.round(Math.min(Math.max((v / norm - 0.5) * 1.5 + 0.5, 0), 1) * 255);
      const i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = c;
      data[i + 3] = 255;
    }
  }
  const t = new DataTexture(data, N, N);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** One neon script's uniforms: the marquee and the stage sign each have a set. */
interface Neon {
  [uniform: string]: IUniform;
  sdf: IUniform<Texture>;
  idt: IUniform<Texture>;
  lv: IUniform<Float32Array>;
  level: IUniform<number>;
  flash: IUniform<number>;
}

interface Chase {
  [uniform: string]: IUniform;
  beat: IUniform<number>;
  level: IUniform<number>;
  speed: IUniform<number>;
  count: IUniform<number>;
}

interface Plaque {
  z: number;
  title: string;
  state: 0 | 1 | 2;
  mask: IUniform<Texture | null>;
  shown: IUniform<number>;
}

export class Signage {
  private marquee: Neon;
  private stage: Neon;
  private chaser: Chase = { beat: { value: 0 }, level: { value: 0.7 }, speed: { value: 0.5 }, count: { value: 24 } };
  private soffit: Chase = { beat: { value: 0 }, level: { value: 0.7 }, speed: { value: 0.5 }, count: { value: 6 } };
  private flicker = -1;
  private plaques: Plaque[] = [];
  private loading = 0;
  private disposed = false;
  private noise: DataTexture;

  constructor(
    scene: Scene,
    private mats: Materials,
    solids: Solids,
    plan: Plan,
    /** Each exhibit's title, in walking order: what its plaque is engraved with. */
    titles: string[],
    mobile: boolean,
  ) {
    const sdf = mats.image("/museum-lite/sign-sdf.webp", false, false, false);
    const idt = mats.image("/museum-lite/sign-id.png", false, false, false);
    idt.magFilter = idt.minFilter = NearestFilter;
    idt.generateMipmaps = false;
    const neon = (): Neon => ({ sdf: { value: sdf }, idt: { value: idt }, lv: { value: new Float32Array(NG).fill(1) }, level: { value: 1 }, flash: { value: 0 } });
    this.marquee = neon();
    this.stage = neon();
    this.noise = noiseTexture();

    /* everything of one material is one mesh */
    const parts = new Map<string, { mesh: ArchMesh; mat: ShaderMaterial }>();
    const tri = (set: "steel" | "brass", o: PbrOptions) => mats.pbr(set, o);
    const local: Record<string, () => ShaderMaterial> = {
      stone: () => mats.get("stone"),
      trim_brass: () => mats.get("trim_brass"),
      neon_conduit: () => tri("steel", { uvScale: 0.8, tint: srgb(0.55, 0.52, 0.5), metallic: 0.85 * 0.85, roughMult: 0.9 }),
      sign_steel: () => tri("steel", { uvScale: 0.5, tint: srgb(0.62, 0.6, 0.6), metallic: 0.8 * 0.85, roughMult: 0.9, emission: srgb(0.045, 0.04, 0.045) }),
      plaque_brass: () => tri("brass", { uvScale: 0.9, tint: srgb(0.78, 0.55, 0.22), metallic: 0.9 * 0.85, roughMult: 0.85, emission: srgb(0.2, 0.12, 0.035) }),
      sign_soffit: () => tri("steel", { uvScale: 0.5, tint: srgb(1, 0.12, 0.13), metallic: 0.2 * 0.85, roughMult: 0.7, emission: srgb(0.1, 0.01, 0.012) }),
    };
    const mb = (name: string): ArchMesh => {
      let p = parts.get(name);
      if (!p) {
        p = { mesh: new ArchMesh(), mat: local[name]() };
        if (name === "stone") p.mesh.ao = archAo;
        parts.set(name, p);
      }
      return p.mesh;
    };
    const box = (name: string, sx: number, sy: number, sz: number, x: number, y: number, z: number) => mb(name).bevelBox([x, y, z], [sx, sy, sz], Math.min(0.012, Math.min(sx, sy, sz) * 0.2));

    this.buildPlaques(scene, plan, titles, mb("plaque_brass"));
    this.buildMarquee(scene, box, mb, mobile);
    this.buildStageSign(scene, solids);

    for (const { mesh, mat } of parts.values()) {
      if (mesh.empty) continue;
      const m = new Mesh(mesh.toGeometry(), mat);
      m.frustumCulled = false;
      scene.add(m);
    }
  }

  /* ---------------------------------------------------------------- plaques */

  private buildPlaques(scene: Scene, plan: Plan, titles: string[], brass: ArchMesh): void {
    const quad = new PlaneGeometry(2.64, 1.09);
    const alb = this.mats.scan("brass", true);
    const rgh = this.mats.scan("brass-rough", false);
    const lift = new Matrix4().makeTranslation(0, 0.575, 0.016);
    plan.bays.forEach((bay, b) => {
      const xf = plaqueFrame(bay.z).multiply(lift);
      const p: Plaque = { z: bay.z, title: titles[b] ?? "", state: 0, mask: { value: null }, shown: { value: 0 } };
      const mat = new ShaderMaterial({
        ...plateShader,
        uniforms: {
          ...this.mats.lite,
          mask: p.mask,
          shown: p.shown,
          alb: { value: alb },
          rgh: { value: rgh },
          tx: { value: this.noise },
          seed: { value: b * 0.173 + 0.05 },
          /* the Godot masks are 1536 x 634: the engraving's width is measured in those pixels */
          msize: { value: new Vector2(1536, 634) },
        },
      });
      const m = new Mesh(quad, mat);
      m.matrixAutoUpdate = false;
      m.matrix.copy(xf);
      m.matrixWorld.copy(xf);
      m.frustumCulled = false;
      scene.add(m);
      this.plaques.push(p);
      /* its bevelled brass frame */
      brass.xf = xf;
      ring(brass, [0, 0, 0], 1.395, 0.62, [[0, -0.006], [0.007, 0.016], [0.02, 0.031], [0.05, 0.035], [0.066, 0.025], [0.075, 0.004]]);
      brass.xf = null;
    });
  }

  /* ---------------------------------------------------------------- marquee */

  private buildMarquee(scene: Scene, box: (name: string, sx: number, sy: number, sz: number, x: number, y: number, z: number) => void, mb: (name: string) => ArchMesh, mobile: boolean): void {
    const hw = HALF_W;
    const zf = MQ_Z;
    const y0 = MQ_Y0;
    const y1 = WALL_H;
    const by0 = OPEN_C - OPEN_H / 2;
    const by1 = OPEN_C + OPEN_H / 2;
    const zb = zf - 2.2;
    /* the header body (hall stone), a ring around the recess */
    box("stone", hw * 2, y1 - y0, zf - 0.4 - zb, 0, (y0 + y1) / 2, (zf - 0.4 + zb) / 2);
    const ringZ = zf - 0.2;
    box("stone", hw * 2, by0 - y0, 0.4, 0, (y0 + by0) / 2, ringZ);
    box("stone", hw * 2, y1 - by1, 0.4, 0, (by1 + y1) / 2, ringZ);
    const sw = (hw * 2 - PANEL_W) / 2;
    for (const sx of [-1, 1]) box("stone", sw, OPEN_H, 0.4, sx * (PANEL_W / 2 + sw / 2), OPEN_C, ringZ);
    /* cornice and crown mouldings matching the hall trim, brass beads */
    box("stone", hw * 2 + 0.2, 0.2, 0.7, 0, y0 - 0.02, zf - 0.05);
    box("stone", hw * 2 + 0.2, 0.3, 0.6, 0, y1 - 0.15, zf - 0.1);
    box("trim_brass", hw * 2, 0.06, 0.06, 0, y0 + 0.2, zf);
    box("trim_brass", hw * 2, 0.06, 0.06, 0, y1 - 0.4, zf - 0.05);
    /* moulded frames: steel outer, brass inner */
    const fc: V3 = [0, OPEN_C, zf + 0.002];
    ring(mb("sign_steel"), fc, PANEL_W / 2 + 0.52, OPEN_H / 2 + 0.52, [[0, 0], [0.02, 0.028], [0.06, 0.04], [0.24, 0.04], [0.28, 0.026], [0.3, 0]]);
    ring(mb("plaque_brass"), fc, PANEL_W / 2 + 0.22, OPEN_H / 2 + 0.22, [[0, 0], [0.02, 0.05], [0.06, 0.075], [0.09, 0.075], [0.11, 0.05], [0.135, 0.05], [0.15, 0.085], [0.19, 0.085], [0.21, 0.04], [0.22, -0.03]]);
    /* metal edge trim with rivets */
    for (const yy of [y0 + 0.12, y1 - 0.62]) {
      box("sign_steel", hw * 2 - 0.1, 0.12, 0.05, 0, yy, zf + 0.025);
      for (let k = 0; k < 28; k++) blob(mb("plaque_brass"), 0.035, 0.035, 0.025, [-6.75 + k * 0.5, yy, zf + 0.055]);
    }
    /* the recessed face and the neon layers */
    const pz = zf - 0.395;
    const quad = new PlaneGeometry(PANEL_W, OPEN_H);
    const face = new Mesh(
      quad,
      new ShaderMaterial({
        ...neonFaceShader,
        uniforms: { ...this.mats.lite, ...this.marquee, alb: { value: this.mats.scan("steel", true) }, rgh: { value: this.mats.scan("steel-rough", false) }, psize: { value: new Vector2(PANEL_W, OPEN_H) } },
      }),
    );
    face.position.set(0, OPEN_C, pz);
    scene.add(face);
    this.neonLayers(scene, quad, this.marquee, 0, OPEN_C, pz + 0.04, pz + 0.07);
    /* stand-off clips: a post and a clamp at points along the tubes */
    const conduit = mb("neon_conduit");
    for (const [cx, cy] of CLIPS) {
      const p: V3 = [(cx - 0.5) * PANEL_W, OPEN_C + (0.5 - cy) * OPEN_H, pz];
      cyl(conduit, 0.007, 0.045, [p[0], p[1], p[2] + 0.0225], "z", 6);
      cyl(conduit, 0.022, 0.014, [p[0], p[1], p[2] + 0.047], "z", 8);
      box("neon_conduit", 0.05, 0.012, 0.012, p[0], p[1], p[2] + 0.052);
    }
    /* chaser bulbs riding the steel band */
    const band = 0.37;
    const bw = PANEL_W + band * 2;
    const bh = OPEN_H + band * 2;
    const per = 2 * (bw + bh);
    const count = Math.floor(per / 0.3);
    const bz = zf + 0.095;
    const bulbs: { p: V3; t: number }[] = [];
    for (let k = 0; k < count; k++) {
      const p = loopPos((per * k) / count, bw, bh, 0, OPEN_C, bz);
      bulbs.push({ p, t: k / count });
      cyl(mb("plaque_brass"), 0.05, 0.05, [p[0], p[1], p[2] - 0.065], "z", 8);
    }
    this.chaser.count.value = count / 4;
    this.bulbRun(scene, bulbs, this.chaser, 0.6, [0, 0, 0.02], mobile);
    /* soffit: red enamel underside with a brass border and two rows of bulbs lighting the floor */
    mb("sign_soffit").plane([0, y0 - 0.025, zf - 1.15], [hw - 0.2, 0, 0], [0, 0, 0.95], [0, -1, 0]);
    for (const sz of [zf - 0.2, zf - 2.05]) box("plaque_brass", hw * 2 - 0.3, 0.03, 0.07, 0, y0 - 0.035, sz);
    for (const sx of [-1, 1]) box("plaque_brass", 0.07, 0.03, 1.9, sx * (hw - 0.2), y0 - 0.035, zf - 1.15);
    const under: { p: V3; t: number }[] = [];
    for (let row = 0; row < 2; row++) {
      for (let k = 0; k < 23; k++) {
        const p: V3 = [-6.6 + k * 0.6, y0 - 0.1, zf - 0.8 - row * 0.85];
        under.push({ p, t: k / 23 });
        cyl(mb("plaque_brass"), 0.05, 0.03, [p[0], p[1] + 0.085, p[2]], "y", 8);
      }
    }
    this.bulbRun(scene, under, this.soffit, 0.7, [0, -0.05, 0], mobile);
    /* the transformer on the side wall, with conduit up into the header */
    const tx = 6.72;
    const tz = zf - 0.9;
    box("sign_steel", 0.28, 0.72, 0.5, tx, 3.2, tz);
    box("neon_conduit", 0.3, 0.05, 0.54, tx, 3.58, tz);
    box("neon_conduit", 0.3, 0.05, 0.54, tx, 2.82, tz);
    for (let i = 0; i < 5; i++) box("neon_conduit", 0.012, 0.3, 0.36, tx - 0.145, 3.02 + i * 0.04, tz);
    cyl(conduit, 0.032, 0.9, [tx, 4.05, tz]);
    for (const yy of [3.75, 4.3]) cyl(mb("sign_steel"), 0.055, 0.05, [tx, yy, tz]);
    cyl(conduit, 0.026, 0.5, [tx, 2.45, tz], "x");
    blob(conduit, 0.03, 0.03, 0.03, LED);
  }

  /** The glass tubes and, a hand's width in front, their glow. */
  private neonLayers(scene: Scene, quad: PlaneGeometry, neon: Neon, x: number, y: number, zTube: number, zGlow: number): void {
    const tube = new Mesh(
      quad,
      new ShaderMaterial({
        ...neonShader,
        uniforms: { ...neon, hw: { value: HALF_STROKE }, sdfSize: { value: new Vector2(2048, 444) } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        /* over what is behind, leaving alpha (the pictures' mark, see post.ts) alone */
        blending: CustomBlending,
        blendSrc: SrcAlphaFactor,
        blendDst: OneMinusSrcAlphaFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
      }),
    );
    tube.position.set(x, y, zTube);
    tube.renderOrder = 1;
    scene.add(tube);
    const glow = new Mesh(
      quad,
      new ShaderMaterial({
        ...neonGlowShader,
        uniforms: neon,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: CustomBlending,
        blendSrc: OneMinusDstAlphaFactor,
        blendDst: OneFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
      }),
    );
    glow.position.set(x, y, zGlow);
    glow.renderOrder = 2;
    scene.add(glow);
  }

  /** A run of bulbs (glass, filament) and the additive halo behind each. */
  private bulbRun(scene: Scene, bulbs: { p: V3; t: number }[], chase: Chase, halo: number, haloOff: V3, mobile: boolean): void {
    const n = bulbs.length;
    const ts = new Float32Array(bulbs.map((b) => b.t));
    const xf = new Matrix4();
    const sphere = new SphereGeometry(1, mobile ? 8 : 12, mobile ? 5 : 6);
    sphere.setAttribute("aT", new InstancedBufferAttribute(ts, 1));
    const glass = new InstancedMesh(sphere, new ShaderMaterial({ ...bulbShader, uniforms: chase }), n);
    const plane = new PlaneGeometry(1, 1);
    plane.setAttribute("aT", new InstancedBufferAttribute(ts, 1));
    const halos = new InstancedMesh(
      plane,
      new ShaderMaterial({
        ...haloShader,
        uniforms: chase,
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneMinusDstAlphaFactor,
        blendDst: OneFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
      }),
      n,
    );
    bulbs.forEach(({ p }, i) => {
      glass.setMatrixAt(i, xf.makeScale(0.085, 0.085, 0.085).setPosition(p[0], p[1], p[2]));
      halos.setMatrixAt(i, xf.makeScale(halo, halo, halo).setPosition(p[0] + haloOff[0], p[1] + haloOff[1], p[2] + haloOff[2]));
    });
    glass.instanceMatrix.setUsage(DynamicDrawUsage);
    glass.frustumCulled = halos.frustumCulled = false;
    halos.renderOrder = 3;
    scene.add(glass, halos);
  }

  /* ---------------------------------------------------------------- stage sign */

  /** The second neon, set into the deck fascia under the DJ booth: a steel frame proud of the face around a near-black panel. */
  private buildStageSign(scene: Scene, solids: Solids): void {
    const z = ST_Z0;
    const fy = ST_Y1 - ST_Y0;
    const S = SURFACES;
    solids.box(ST_PANEL_HW * 2 + 0.2, 0.06, 0.12, 0, ST_Y1 + 0.03, z + 0.06, S.steel);
    solids.box(ST_PANEL_HW * 2 + 0.2, 0.06, 0.12, 0, ST_Y0 - 0.03, z + 0.06, S.steel);
    for (const sx of [-1, 1]) solids.box(0.1, fy + 0.12, 0.12, sx * (ST_PANEL_HW + 0.05), ST_CY, z + 0.06, S.steel);
    solids.box(ST_PANEL_HW * 2, fy, 0.03, 0, ST_CY, z + 0.015, S.rubber);
    this.neonLayers(scene, new PlaneGeometry(ST_QUAD_H * ASPECT, ST_QUAD_H), this.stage, 0, ST_CY, z + 0.07, z + 0.1);
  }

  /* ---------------------------------------------------------------- per frame */

  /** Drive the signs from the song: neon flicker, the bulb chase, and their glow into the room. `camZ`: where the camera is along the hall. */
  update(bt: Beat, fx: Fixtures, camZ: number, dt: number): void {
    const { beat, e, kp } = bt;
    const flash = bt.isDrop ? bt.down : 0;
    /* now and then one letter of the marquee stutters */
    let fl = -1;
    const fi = Math.floor(beat * 0.5);
    if (hash01(fi * 3.7) > 0.8 && fposmod(beat * 0.5, 1) < 0.3) fl = Math.floor(hash01(fi + 7) * NG) % NG;
    const want = fl >= 0 && fposmod(beat * 14, 1) < 0.5 ? fl : -1;
    if (want !== this.flicker) {
      this.flicker = want;
      this.marquee.lv.value.fill(1);
      if (want >= 0) this.marquee.lv.value[want] = 0.15;
    }
    this.marquee.level.value = 0.82 + 0.18 * e + 0.25 * flash;
    this.marquee.flash.value = flash;
    const spd = bt.isDrop ? 1 : 0.5;
    this.chaser.beat.value = this.soffit.beat.value = beat;
    this.chaser.level.value = 0.55 + 0.45 * e + 0.4 * flash;
    this.chaser.speed.value = spd;
    this.soffit.level.value = 0.6 + 0.4 * e;
    this.soffit.speed.value = -spd;
    const gl = 0.2 + 0.1 * kp * e + 0.35 * flash;
    for (let i = 0; i < 9; i++) fx.glowBB((i / 8 - 0.5) * SIGN_W, OPEN_C - 0.25, MQ_Z - 0.1, 3.2, gl, 0.1 * gl, 0.08 * gl);
    const wide = gl * 0.35;
    fx.glowBB(0, OPEN_C, MQ_Z + 0.4, 18, wide, 0.1 * wide, 0.08 * wide);
    const warm = 0.1 + 0.08 * e;
    fx.glowFloor(0, 0, MQ_Z + 2.5, 14, warm, 0.5 * warm, 0.3 * warm);
    const pool = 0.18 + 0.1 * kp * e;
    for (let k = 0; k < 5; k++) fx.glowFloor((k - 2) * 2.8, 0, MQ_Z + 1, 3.6, pool, 0.1 * pool, 0.08 * pool);
    fx.glowBB(LED[0], LED[1], LED[2], 0.25, 0.9, 0.09, 0.09);

    /* the stage sign: pulses on a drop's downbeats like the marquee, and spills red on the deck lip and the floor */
    this.stage.level.value = (0.9 + 0.1 * e + 0.3 * flash) * (0.35 + 0.65 * bt.black);
    this.stage.flash.value = flash;
    const g = (0.55 + 0.25 * e + 0.5 * flash) * (0.3 + 0.7 * bt.black);
    for (let i = 0; i < 7; i++) {
      const x = (i / 6 - 0.5) * 6.4;
      const a = 0.16 * g;
      fx.glowBB(x, ST_CY - 0.1, ST_Z0 + 0.5, 1.9, a, 0.1 * a, 0.08 * a);
      const s = 0.55 * g;
      fx.streak(x, ST_Z0 + 0.6, 0.9, 6, s, 0.1 * s, 0.08 * s);
    }
    const f = 0.22 * g;
    fx.glowFloor(0, 0, ST_Z0 + 2.4, 9, f, 0.1 * f, 0.08 * f);

    this.loadPlaques(camZ, dt);
  }

  /** Draw the plaques' text near the camera, nearest first, one at a time; each fades in. */
  private loadPlaques(camZ: number, dt: number): void {
    let best: Plaque | null = null;
    for (const p of this.plaques) {
      if (p.state === 2 && p.shown.value < 1) p.shown.value = Math.min(1, p.shown.value + dt * 3);
      if (p.state !== 0 || Math.abs(p.z - camZ) > PLAQUE_REACH) continue;
      if (!best || Math.abs(p.z - camZ) < Math.abs(best.z - camZ)) best = p;
    }
    if (!best || this.loading > 0) return;
    const p = best;
    p.state = 1;
    this.loading++;
    void plaqueMask(p.title).then((canvas) => {
      this.loading--;
      if (this.disposed) return;
      /* top row at v = 0, as the plate's UVs have it */
      const tex = new CanvasTexture(canvas);
      tex.flipY = false;
      tex.anisotropy = this.mats.anisotropy;
      p.mask.value = tex;
      p.state = 2;
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const p of this.plaques) p.mask.value?.dispose();
    this.noise.dispose();
  }
}
