import {
  BoxGeometry,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusDstAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  ZeroFactor,
  type Scene,
} from "three";
import { clamp, fposmod, type Beat } from "./beat";
import type { Fixtures } from "./fixtures";
import { BALL_Y, BALL_Z, DECK_H, HALF_W, HALL_Z0, ST_Z0, ST_Z1, WALL_H } from "./hallPlan";
import { OUT, SCREEN_FN } from "./shaders";
import { SURFACES, type Solids } from "./solids";

/**
 * The stage's mirror ball, a port of museum/scripts/stage_ball.gd and stage_ball.gdshader: the
 * faceted sphere, its hoist, the three pinspot beams that hit it, and the flecks it throws. For a
 * sample of tiles lit by a spot, the reflected ray is intersected with the hall box and a small
 * additive glow is drawn where it lands. The tiles turn with the ball, so the flecks sweep.
 */

const RADIUS = 1.05;
const ROWS = 18;
const FLECK_MAX = 110;
const SPOTS: readonly (readonly [number, number, number])[] = [
  [-3.8, 7.75, -109.4],
  [3.8, 7.75, -109.4],
  [0, 8.05, -105.7],
];
const TAU = Math.PI * 2;

const tileHash = (x: number): number => fposmod(Math.sin(x * 12.9898) * 43758.5453, 1);

/**
 * The sphere is cut into flat tiles (rows of equal height, a column count that shrinks toward the
 * poles), each tilted a little differently, with thin dark grout between. Every tile mirrors the
 * hall: its reflected ray is intersected with the hall box and shaded procedurally (red wall washes
 * at the exhibits, ceiling truss lines, the stage screen, the deck). The spot beams add hot glints
 * that flash as the ball turns.
 */
const ballShader = {
  vertexShader: /* glsl */ `
varying vec3 vdir;
varying vec3 wpos;
void main() {
	vdir = normalize(position);
	vec4 w = modelMatrix * vec4(position, 1.0);
	wpos = w.xyz;
	gl_Position = projectionMatrix * viewMatrix * w;
}
`,
  fragmentShader: /* glsl */ `
#define PI 3.14159265359
${SCREEN_FN}
uniform float rows;
uniform vec3 spotPos[3];
uniform float spotI[3];
uniform float lvl;
uniform mat3 turn;
varying vec3 vdir;
varying vec3 wpos;

/* tile centre direction (object space) for the tile containing d; cellf is the position inside it */
vec3 facet(vec3 d, out vec2 cellf, out vec2 id) {
	float lat = asin(clamp(d.y, -1.0, 1.0));
	float fr = (lat + PI * 0.5) / PI * rows;
	float ri = min(floor(fr), rows - 1.0);
	float latC = ((ri + 0.5) / rows - 0.5) * PI;
	float cols = max(floor(2.0 * PI * cos(latC) / (PI / rows) + 0.5), 3.0);
	float lon = atan(d.z, d.x);
	float fc = (lon / (2.0 * PI) + 0.5) * cols;
	float ci = min(floor(fc), cols - 1.0);
	cellf = vec2(fract(fc), fr - ri);
	id = vec2(ci, ri);
	float lonC = ((ci + 0.5) / cols - 0.5) * 2.0 * PI;
	return vec3(cos(latC) * cos(lonC), sin(latC), cos(latC) * sin(lonC));
}

float blob(vec2 d, float s) {
	return exp(-dot(d, d) / s);
}

vec3 hallEnv(vec3 P, vec3 R) {
	float t = 1e5;
	int face = 0;
	if (R.x > 0.001) {
		t = (6.95 - P.x) / R.x;
		face = 1;
	} else if (R.x < -0.001) {
		t = (-6.95 - P.x) / R.x;
		face = 1;
	}
	if (R.y > 0.001) {
		float ty = (9.0 - P.y) / R.y;
		if (ty < t) {
			t = ty;
			face = 2;
		}
	} else if (R.y < -0.001) {
		float ty = -P.y / R.y;
		if (P.z + R.z * ty < -104.0) ty = (1.2 - P.y) / R.y;
		if (ty < t) {
			t = ty;
			face = 3;
		}
	}
	if (R.z > 0.001) {
		float tz = (11.9 - P.z) / R.z;
		if (tz < t) {
			t = tz;
			face = 4;
		}
	} else if (R.z < -0.001) {
		float tz = (-122.9 - P.z) / R.z;
		if (tz < t) {
			t = tz;
			face = 5;
		}
	}
	vec3 H = P + R * t;
	float L = 0.25 + 0.75 * lvl;
	vec3 red = vec3(1.0, 0.07, 0.05);
	vec3 col = vec3(0.006, 0.002, 0.003);
	float zone = smoothstep(-100.0, -108.0, H.z);
	/* roaming rig hits on the walls */
	float roam = 0.0;
	for (int k = 0; k < 4; k++) {
		float fk = float(k);
		vec2 c = vec2(-111.0 + 10.0 * sin(beat * 0.31 + fk * 1.7), 2.0 + 4.5 * abs(sin(beat * 0.2 + fk * 2.3)));
		roam += blob(vec2(H.z - c.x, H.y - c.y), 0.7);
	}
	if (face == 1) {
		float n = clamp(floor((-H.z - 4.0) / 8.0), 0.0, 11.0);
		float dz = H.z - (-8.0 - 8.0 * n);
		float want = R.x < 0.0 ? 0.0 : 1.0;
		float on = 1.0 - abs(mod(n, 2.0) - want);
		float pool = blob(vec2(dz * 0.9, H.y - 2.9), 0.9) * on * step(H.z, -4.0) * step(-100.0, H.z);
		float cove = blob(vec2(0.0, H.y - 8.6), 0.1) * 0.15;
		col += red * (pool * 3.0 + cove) * L;
		col += red * zone * roam * 3.0 * lvl;
		col += red * zone * 0.12 * lvl;
		col += vec3(0.3, 0.02, 0.01) * smoothstep(0.55, 0.0, H.y) * 0.1;
	} else if (face == 2) {
		float rz = abs(mod(H.z + 4.6, 8.0) - 4.0);
		float crossLine = blob(vec2(rz * 4.0, 0.0), 0.5);
		float rail = blob(vec2((abs(H.x) - 3.6) * 4.0, 0.0), 0.5);
		float lamp = blob(vec2(abs(H.x) - 3.6, abs(mod(H.z + 8.0, 8.0) - 4.0) - 3.4), 0.4);
		col += red * (crossLine * 0.5 + rail * 0.4 + lamp * 3.5) * L * (1.0 - zone);
		/* the stage rows: lit truss lines and a dot for every head */
		float rowL = 0.0;
		float dots = 0.0;
		for (int k = 0; k < 3; k++) {
			float zr = -109.6 - 4.0 * float(k);
			rowL += blob(vec2((H.z - zr) * 3.0, 0.0), 0.6);
			float dx = mod(H.x + 0.95, 1.9) - 0.95;
			dots += blob(vec2(dx * 1.6, (H.z - zr) * 1.6), 0.25);
		}
		col += red * zone * (rowL * 0.9 + dots * 3.5 * (0.4 + 0.6 * kick)) * (0.3 + 0.7 * lvl);
	} else if (face == 3) {
		float deck = smoothstep(-103.0, -105.0, H.z);
		float pools = 0.0;
		for (int k = 0; k < 3; k++) {
			float zr = -111.0 - 3.0 * float(k) + 1.5 * sin(beat * 0.5 + float(k));
			float dx = mod(H.x + 0.95, 1.9) - 0.95;
			pools += blob(vec2(dx * 1.3, (H.z - zr) * 1.2), 0.4);
		}
		col += red * deck * (pools * 3.0 + 0.1) * (0.3 + 0.7 * lvl);
		col += red * blob(vec2(H.x * 0.25, (H.z + 122.0) * 0.5), 1.0) * deck * lvl * 0.8;
		col += red * blob(vec2(abs(H.x) - 5.0, abs(mod(H.z + 8.0, 8.0) - 4.0) - 3.0), 1.4) * 0.9 * L * (1.0 - deck);
	} else if (face == 4) {
		float neon = step(abs(H.x), 4.5) * step(abs(H.y - 6.2), 0.5);
		col += red * (neon * 2.5 + 0.03) * L;
	} else {
		vec2 su = vec2((H.x + 5.8) / 11.6, (H.y - 2.1) / 6.4);
		float inside = step(0.0, su.x) * step(su.x, 1.0) * step(0.0, su.y) * step(su.y, 1.0);
		if (inside > 0.5) col += stScreen(su) * 1.2;
		else col += red * 0.15 * lvl;
	}
	/* things get dimmer the farther away they are */
	return col / (1.0 + t * 0.004);
}

void main() {
	vec2 cf;
	vec2 id;
	vec3 fc = facet(normalize(vdir), cf, id);
	float h1 = stH(id + vec2(3.7, 1.3));
	float h2 = stH(id + vec2(8.1, 5.9));
	float h3 = stH(id + vec2(1.9, 9.4));
	/* each tile is tilted a little differently */
	vec3 nw = normalize(turn * normalize(fc + (vec3(h1, h2, h3) - 0.5) * 0.3));
	vec3 I = normalize(wpos - cameraPosition);
	vec3 env = hallEnv(wpos, reflect(I, nw));
	float fres = pow(1.0 - clamp(dot(nw, -I), 0.0, 1.0), 2.0);
	env = pow(max(env - 0.03, vec3(0.0)), vec3(1.2));
	vec3 col = env * (1.3 + 1.6 * fres) * (0.5 + 1.0 * h3) + vec3(0.03, 0.006, 0.008) * (0.4 + h2);
	col += vec3(0.5, 0.2, 0.18) * pow(fres, 2.5) * (0.12 + 0.5 * lvl);
	/* spot beams: lit tiles brighten, and a tile whose mirror image of the spot points at the camera flashes */
	for (int k = 0; k < 3; k++) {
		vec3 Lin = normalize(wpos - spotPos[k]);
		float lit = max(dot(nw, -Lin), 0.0);
		float g = smoothstep(0.93, 0.99, dot(reflect(Lin, nw), -I));
		col += vec3(1.0, 0.1, 0.07) * lit * lit * spotI[k] * 0.55 * (0.2 + 1.4 * h1 * h1);
		col += vec3(1.0, 0.62, 0.52) * g * spotI[k] * 5.0;
	}
	/* grout */
	float ed = min(min(cf.x, 1.0 - cf.x), min(cf.y, 1.0 - cf.y)) * (PI / rows);
	float tile = smoothstep(0.006, 0.006 + max(fwidth(ed), 0.004), ed);
	gl_FragColor = vec4(mix(vec3(0.004, 0.0015, 0.002), col, tile), 0.0);
	${OUT}
}
`,
};

/** stage_fleck.gdshader: a fleck of light thrown by a mirror tile, a small bright square with a soft halo. */
const fleckShader = {
  vertexShader: /* glsl */ `
attribute vec3 iColor;
varying vec3 vc;
varying vec2 vUv;
void main() {
	vc = iColor;
	vUv = uv;
	gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}
`,
  fragmentShader: /* glsl */ `
varying vec3 vc;
varying vec2 vUv;
void main() {
	vec2 p = abs(vUv - 0.5) * 2.0;
	float sq = 1.0 - smoothstep(0.22, 0.42, max(p.x, p.y));
	float halo = exp(-dot(p, p) * 5.0) * 0.35;
	gl_FragColor = vec4(vc * (sq + halo) * smoothstep(1.0, 0.7, length(p)), 0.0);
	${OUT}
}
`,
};

export class Ball {
  /** The ball's material: it mirrors the LED wall, so the stage gives it the wall's beat uniforms. */
  readonly material: ShaderMaterial;
  private ball: Mesh;
  private flecks: InstancedMesh;
  private fleckCol: InstancedBufferAttribute;
  private facets: number[] = [];
  private facetH: number[] = [];
  private cap: number;
  private si = [0, 0, 0];
  private m = new Matrix4();
  /** The ball's turn, for the tiles' normals. */
  private turn = new Matrix3();

  constructor(scene: Scene, solids: Solids, mobile: boolean) {
    this.material = new ShaderMaterial({
      ...ballShader,
      uniforms: {
        /* the ball shows the wall at half its resolution */
        res: { value: new Vector2(48, 26) },
        beat: { value: 0 },
        bar: { value: 0 },
        energy: { value: 0.3 },
        kick: { value: 0 },
        down: { value: 0 },
        build: { value: 0 },
        mode: { value: 2 },
        blk: { value: 1 },
        rows: { value: ROWS },
        spotPos: { value: SPOTS.map((s) => new Vector3(s[0], s[1], s[2])) },
        spotI: { value: this.si },
        lvl: { value: 0.5 },
        turn: { value: this.turn },
      },
    });
    this.ball = new Mesh(new SphereGeometry(RADIUS, mobile ? 40 : 64, mobile ? 20 : 32), this.material);
    this.ball.position.set(0, BALL_Y, BALL_Z);
    scene.add(this.ball);

    /* hoist, rod and cap */
    const S = SURFACES.steel;
    solids.box(0.5, 0.4, 0.5, 0, 8.78, BALL_Z, S);
    solids.box(0.06, 8.6 - BALL_Y - RADIUS, 0.06, 0, (8.6 + BALL_Y + RADIUS) / 2, BALL_Z, S);
    solids.box(0.22, 0.12, 0.22, 0, BALL_Y + RADIUS + 0.05, BALL_Z, S);
    /* the three pinspots that light it, each aimed at the ball */
    const box = new BoxGeometry(1, 1, 1);
    const centre = new Vector3(0, BALL_Y, BALL_Z);
    for (const s of SPOTS) {
      const at = new Vector3(s[0], s[1], s[2]);
      const m = new Matrix4().lookAt(at, centre, new Vector3(0, 1, 0)).scale(new Vector3(0.26, 0.26, 0.4)).setPosition(at);
      solids.add(box, m, S);
      solids.box(0.05, 0.4, 0.05, s[0], s[1] + 0.3, s[2], S);
    }

    /* the tiles the fleck rays are cast from (the shader's layout), thinned */
    const keep = mobile ? 0.3 : 0.6;
    for (let ri = 0; ri < ROWS; ri++) {
      const lat = ((ri + 0.5) / ROWS - 0.5) * Math.PI;
      const cols = Math.max(Math.floor((TAU * Math.cos(lat)) / (Math.PI / ROWS) + 0.5), 3);
      for (let ci = 0; ci < cols; ci++) {
        const lon = ((ci + 0.5) / cols - 0.5) * TAU;
        const h = tileHash(ci * 3.1 + ri * 17.3);
        if (h >= keep) continue;
        this.facets.push(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
        this.facetH.push(h / keep);
      }
    }
    this.cap = mobile ? 56 : FLECK_MAX;
    const quad = new PlaneGeometry(1, 1);
    this.fleckCol = new InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
    this.fleckCol.setUsage(DynamicDrawUsage);
    quad.setAttribute("iColor", this.fleckCol);
    this.flecks = new InstancedMesh(
      quad,
      new ShaderMaterial({
        ...fleckShader,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: CustomBlending,
        blendSrc: OneMinusDstAlphaFactor,
        blendDst: OneFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
      }),
      this.cap,
    );
    this.flecks.instanceMatrix.setUsage(DynamicDrawUsage);
    this.flecks.frustumCulled = false;
    this.flecks.renderOrder = 9;
    this.flecks.count = 0;
    scene.add(this.flecks);
  }

  /** `stageLevel`: the stage show's level this frame, 0..1. */
  update(bt: Beat, fx: Fixtures, stageLevel: number): void {
    const lvl = clamp((0.12 + 0.88 * stageLevel) * (0.4 + 0.6 * bt.black), 0, 1);
    const beat = bt.beat;
    const ang = beat * 0.115;
    this.ball.rotation.y = ang;
    this.ball.updateMatrixWorld();
    this.turn.setFromMatrix4(this.ball.matrixWorld);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const si = this.si;
    const pulse = 0.65 + 0.35 * bt.kp;
    const dropK = bt.isDrop ? 1 : 0.55;
    for (let k = 0; k < 3; k++) {
      /* the pinspots fade up and down in turn across the bar */
      const seq = 0.5 + 0.5 * Math.sin(fposmod(bt.bar * 0.5 + k / 3, 1) * TAU);
      si[k] = clamp(lvl * (0.45 + 0.55 * seq) * pulse * dropK, 0, 1);
    }
    this.material.uniforms.lvl.value = lvl;
    /* visible beams from each pinspot onto the ball, and a glow on the lens */
    for (let k = 0; k < 3; k++) {
      const [ox, oy, oz] = SPOTS[k];
      let dx = -ox;
      let dy = BALL_Y - oy;
      let dz = BALL_Z - oz;
      const l = Math.hypot(dx, dy, dz);
      dx /= l;
      dy /= l;
      dz /= l;
      const b = si[k];
      fx.cone(ox, oy, oz, dx, dy, dz, l - RADIUS * 0.8, 0.55, 0.25 * b, 0.025 * b, 0.015 * b);
      fx.cone(ox, oy, oz, dx, dy, dz, l - RADIUS * 0.8, 0.3, 0.18 * b, 0.09 * b, 0.072 * b);
      fx.glowBB(ox + dx * 0.25, oy + dy * 0.25, oz + dz * 0.25, 0.6, b, 0.3 * b, 0.2 * b);
    }
    const halo = 0.05 + 0.35 * lvl * bt.kp;
    fx.glowBB(0, BALL_Y, BALL_Z, 5, halo, 0.08 * halo, 0.05 * halo);

    /* flecks */
    let n = 0;
    const col = this.fleckCol.array as Float32Array;
    const m = this.m;
    for (let i = 0; i < this.facetH.length && n < this.cap; i++) {
      const fx0 = this.facets[i * 3];
      const ny = this.facets[i * 3 + 1];
      const fz0 = this.facets[i * 3 + 2];
      /* the tile's normal, turned with the ball about y */
      const nx = ca * fx0 + sa * fz0;
      const nz = -sa * fx0 + ca * fz0;
      const px = nx * RADIUS;
      const py = BALL_Y + ny * RADIUS;
      const pz = BALL_Z + nz * RADIUS;
      let best = -1;
      let bl = 0.1;
      let lx = 0;
      let ly = 0;
      let lz = 0;
      for (let k = 0; k < 3; k++) {
        let ix = px - SPOTS[k][0];
        let iy = py - SPOTS[k][1];
        let iz = pz - SPOTS[k][2];
        const il = Math.hypot(ix, iy, iz);
        ix /= il;
        iy /= il;
        iz /= il;
        const w = -(nx * ix + ny * iy + nz * iz) * si[k];
        if (w > bl) {
          bl = w;
          best = k;
          lx = ix;
          ly = iy;
          lz = iz;
        }
      }
      if (best < 0) continue;
      const d = 2 * (lx * nx + ly * ny + lz * nz);
      const rx = lx - nx * d;
      const ry = ly - ny * d;
      const rz = lz - nz * d;
      /* where the reflected ray meets the hall box, and the face it lands on (0 a wall, 1 floor or ceiling, 2 an end) */
      let t = 1e5;
      let face = 0;
      let sign = 1;
      if (rx > 0.001) {
        t = (HALF_W - 0.05 - px) / rx;
        sign = -1;
      } else if (rx < -0.001) {
        t = (-HALF_W + 0.05 - px) / rx;
      }
      if (ry > 0.001) {
        const ty = (WALL_H - 0.02 - py) / ry;
        if (ty < t) {
          t = ty;
          face = 1;
          sign = -1;
        }
      } else if (ry < -0.001) {
        let ty = -py / ry;
        if (pz + rz * ty < ST_Z0) ty = (DECK_H - py) / ry;
        if (ty < t) {
          t = ty;
          face = 1;
          sign = 1;
        }
      }
      if (rz > 0.001) {
        const tz = (HALL_Z0 - 0.1 - pz) / rz;
        if (tz < t) {
          t = tz;
          face = 2;
          sign = -1;
        }
      } else if (rz < -0.001) {
        const tz = (ST_Z1 + 0.15 - pz) / rz;
        if (tz < t) {
          t = tz;
          face = 2;
          sign = 1;
        }
      }
      if (t > 46) continue;
      const h = this.facetH[i];
      const tw = 0.55 + 0.45 * Math.sin(beat * 3 + h * 40);
      const br = (bl * tw) / (1 + t * 0.045);
      if (br < 0.025) continue;
      const sz = 0.3 + 0.2 * h + t * 0.02;
      const off = 0.03 * sign;
      const hx = px + rx * t + (face === 0 ? off : 0);
      const hy = py + ry * t + (face === 1 ? off : 0);
      const hz = pz + rz * t + (face === 2 ? off : 0);
      /* a quad lying on that face */
      if (face === 0) m.set(0, 0, 1, hx, 0, sz, 0, hy, sz, 0, 0, hz, 0, 0, 0, 1);
      else if (face === 1) m.set(sz, 0, 0, hx, 0, 0, 1, hy, 0, sz, 0, hz, 0, 0, 0, 1);
      else m.set(sz, 0, 0, hx, 0, sz, 0, hy, 0, 0, 1, hz, 0, 0, 0, 1);
      this.flecks.setMatrixAt(n, m);
      const k9 = br * 9;
      const mix = 0.35 * h;
      col[n * 3] = k9;
      col[n * 3 + 1] = (0.1 + (0.55 - 0.1) * mix) * k9;
      col[n * 3 + 2] = (0.06 + (0.45 - 0.06) * mix) * k9;
      n++;
    }
    this.flecks.count = n;
    this.flecks.instanceMatrix.needsUpdate = true;
    this.fleckCol.needsUpdate = true;
  }
}
