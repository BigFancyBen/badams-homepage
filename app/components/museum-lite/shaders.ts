/**
 * The spike's shaders, ported from museum/shaders/*.gdshader. The Godot scene already draws every
 * surface `unshaded` and lights it by hand (lite.gdshaderinc: an ambient colour, one spot, one
 * omni), and draws every beam, pool and flare as additive geometry, so the GLSL moves over with
 * little more than renamed built-ins. Written in three.js's ShaderMaterial dialect.
 */

export const OUT = /* glsl */ `
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
`;

/** lite.gdshaderinc, in world space. Ends with the hall's thin distance haze. */
export const LITE = /* glsl */ `
uniform vec3 ltAmbient;
uniform vec4 ltSpotPos;
uniform vec4 ltSpotDir;
uniform vec4 ltSpotCol;
uniform vec4 ltOmniPos;
uniform vec4 ltOmniCol;
const float LITE_DIFFUSE = 6.0;
const float LITE_SPECULAR = 11.0;

float liteFalloff(float d, float range, float decay) {
	float nd = d / range;
	nd *= nd;
	nd *= nd;
	nd = max(1.0 - nd, 0.0);
	float steep = pow(5.0 / max(d, 1.0), 2.0);
	return nd * nd * pow(max(d, 0.0001), -decay) * steep;
}

vec3 liteLight(vec3 L, float att, vec3 lc, vec3 N, vec3 Vv, vec3 diff, vec3 f0, float rough) {
	float nl = clamp(dot(N, L), 0.0, 1.0);
	vec3 H = normalize(L + Vv);
	float nh = clamp(dot(N, H), 0.0, 1.0);
	float vh = clamp(dot(Vv, H), 0.0, 1.0);
	float a2 = pow(rough, 4.0);
	float dd = nh * nh * (a2 - 1.0) + 1.0;
	float D = a2 / (3.14159265 * dd * dd);
	vec3 F = f0 + (vec3(1.0) - f0) * pow(1.0 - vh, 5.0);
	vec3 spec = F * (D * 0.25 * 3.14159265);
	return lc * (att * nl) * (diff * LITE_DIFFUSE + spec * LITE_SPECULAR);
}

vec3 liteShade(vec3 alb, float rough, float metal, float spec, float ao, vec3 N, vec3 wp) {
	vec3 toCam = cameraPosition - wp;
	float camDist = length(toCam);
	vec3 Vv = toCam / camDist;
	rough = clamp(rough, 0.04, 1.0);
	float nv = clamp(dot(N, Vv), 0.001, 1.0);
	vec3 f0 = mix(vec3(0.16 * spec * spec), alb, metal);
	vec3 diff = alb * (1.0 - metal);
	vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
	float a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
	vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
	vec3 col = ltAmbient * ao * (diff + f0 * ab.x + ab.y);
	if (ltSpotCol.r + ltSpotCol.g + ltSpotCol.b > 0.0) {
		vec3 Lv = ltSpotPos.xyz - wp;
		float d = length(Lv);
		if (d < ltSpotPos.w) {
			vec3 L = Lv / d;
			float att = liteFalloff(d, ltSpotPos.w, ltSpotCol.a);
			float scos = max(dot(-L, ltSpotDir.xyz), ltSpotDir.w);
			float rim = max(0.0001, (1.0 - scos) / (1.0 - ltSpotDir.w));
			att *= pow(1.0 - rim, 1.4);
			col += liteLight(L, att, ltSpotCol.rgb, N, Vv, diff, f0, rough);
		}
	}
	if (ltOmniCol.r + ltOmniCol.g + ltOmniCol.b > 0.0) {
		vec3 Lv = ltOmniPos.xyz - wp;
		float d = length(Lv);
		if (d < ltOmniPos.w) {
			float att = liteFalloff(d, ltOmniPos.w, ltOmniCol.a);
			col += liteLight(Lv / d, att, ltOmniCol.rgb, N, Vv, diff, f0, rough);
		}
	}
	return mix(col, vec3(0.0023, 0.0005, 0.0005), 1.0 - exp(-camDist * 0.0055));
}
`;

const WORLD_VERT = /* glsl */ `
varying vec3 wp;
varying vec3 wn;
void main() {
	vec4 w = modelMatrix * vec4(position, 1.0);
	wp = w.xyz;
	wn = normalize(mat3(modelMatrix) * normal);
	gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/** mat_floor.gdshader: black marble in 0.8 m slabs with hairline seams. USE_N adds the scan's normal map. */
export const floorShader = {
  vertexShader: WORLD_VERT,
  fragmentShader: /* glsl */ `
uniform sampler2D texA;
uniform sampler2D texR;
#ifdef USE_N
uniform sampler2D texN;
#endif
uniform vec3 tint;
varying vec3 wp;
${LITE}
float hash21(vec2 c) {
	return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453);
}
void main() {
	const float slab = 0.8;
	const float texScale = 0.5;
	const float seamW = 0.0025;
	vec2 p = wp.xz;
	vec2 g = p / slab;
	vec2 cell = floor(g);
	vec2 f = fract(g);
	float h = hash21(cell);
	vec2 uv = p * texScale + vec2(h, hash21(cell + 17.0)) * 4.0;
	vec2 dx = dFdx(p) * texScale;
	vec2 dy = dFdy(p) * texScale;
	vec3 alb = textureGrad(texA, uv, dx, dy).rgb;
	float rgh = textureGrad(texR, uv, dx, dy).r;
	vec2 e = min(f, 1.0 - f) * slab;
	float edge = min(e.x, e.y);
	float aa = max(length(dFdx(p)), length(dFdy(p)));
	float farFade = 1.0 - smoothstep(0.02, 0.06, aa);
	float seam = (1.0 - smoothstep(seamW - aa, seamW + aa, edge)) * farFade;
	float xs = e.x < e.y ? 1.0 : 0.0;
	vec2 sd = vec2(xs * (f.x < 0.5 ? -1.0 : 1.0), (1.0 - xs) * (f.y < 0.5 ? -1.0 : 1.0));
	float cham = (1.0 - smoothstep(seamW, seamW * 3.0 + aa, edge)) * farFade;
	vec2 tn = vec2(0.0);
	#ifdef USE_N
	tn = (textureGrad(texN, uv, dx, dy).xy * 2.0 - 1.0) * 0.35;
	#endif
	vec3 n = normalize(vec3(tn.x + sd.x * cham * 0.5, 1.0, -tn.y + sd.y * cham * 0.5));
	float tone = 0.88 + 0.24 * h;
	vec3 albedo = pow(alb, vec3(0.85)) * tint * tone * (1.0 - 0.9 * seam);
	float rough = clamp(mix(rgh * 0.3, 0.55, seam), 0.04, 1.0);
	vec3 V = normalize(cameraPosition - wp);
	float fr = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0);
	vec3 col = liteShade(albedo, rough, 0.0, 0.75, 1.0, n, wp) + vec3(0.0116, 0.0092, 0.0084) * fr * (1.0 - seam);
	gl_FragColor = vec4(col, 0.0);
	${OUT}
}
`,
};

/** mat_common.gdshaderinc: world-space triplanar sampling, one fetch on a flat axis-aligned face. */
const TRI = /* glsl */ `
struct Tri {
	vec3 w;
	vec2 uv[3];
	vec2 dx[3];
	vec2 dy[3];
};
Tri triSetup(vec3 p0, vec3 n, float scale, bool swapY, float sharp) {
	Tri t;
	vec3 a = pow(abs(n), vec3(sharp));
	#ifdef CHEAP
	if (a.x >= a.y && a.x >= a.z) a = vec3(1.0, 0.0, 0.0);
	else if (a.y >= a.z) a = vec3(0.0, 1.0, 0.0);
	else a = vec3(0.0, 0.0, 1.0);
	#endif
	t.w = a / max(a.x + a.y + a.z, 0.0001);
	vec3 p = p0 * scale;
	t.uv[0] = vec2(p.z, p.y);
	t.uv[1] = swapY ? vec2(p.z, p.x) : vec2(p.x, p.z);
	t.uv[2] = vec2(p.x, p.y);
	vec3 ddx = dFdx(p);
	vec3 ddy = dFdy(p);
	t.dx[0] = vec2(ddx.z, ddx.y); t.dy[0] = vec2(ddy.z, ddy.y);
	t.dx[1] = swapY ? vec2(ddx.z, ddx.x) : vec2(ddx.x, ddx.z);
	t.dy[1] = swapY ? vec2(ddy.z, ddy.x) : vec2(ddy.x, ddy.z);
	t.dx[2] = vec2(ddx.x, ddx.y); t.dy[2] = vec2(ddy.x, ddy.y);
	return t;
}
#define TRI_FETCH(s, t, i) (t.w[i] > 0.001 ? textureGrad(s, t.uv[i], t.dx[i], t.dy[i]) * t.w[i] : vec4(0.0))
#define triSample(s, t) (TRI_FETCH(s, t, 0) + TRI_FETCH(s, t, 1) + TRI_FETCH(s, t, 2))
#define TRI_FETCH_N(s, t, i) (t.w[i] > 0.001 ? textureGrad(s, t.uv[i], t.dx[i], t.dy[i]).xyz * 2.0 - 1.0 : vec3(0.0))
/* whiteout-blended; the scans are OpenGL normal maps sampled with image-space v, so green is flipped */
vec3 triNormal(vec3 tx, vec3 ty, vec3 tz, Tri t, vec3 n0, float strength) {
	vec3 n = vec3(0.0);
	if (t.w.x > 0.001) {
		vec2 d = vec2(tx.x, -tx.y) * strength;
		n += vec3(abs(tx.z) * n0.x, d.y + n0.y, d.x + n0.z) * t.w.x;
	}
	if (t.w.y > 0.001) {
		vec2 d = vec2(ty.x, -ty.y) * strength;
		n += vec3(d.x + n0.x, abs(ty.z) * n0.y, d.y + n0.z) * t.w.y;
	}
	if (t.w.z > 0.001) {
		vec2 d = vec2(tz.x, -tz.y) * strength;
		n += vec3(d.x + n0.x, d.y + n0.y, abs(tz.z) * n0.z) * t.w.z;
	}
	return normalize(n);
}
`;

/**
 * mat_pbr.gdshader: a scanned surface (albedo, roughness, optionally a normal map with USE_N) laid on in
 * world space, with a tint, a grazing-angle sheen (velvet) and the baked occlusion in the vertex
 * colour. Works for a merged world-space mesh and for an InstancedMesh. CHEAP samples one axis only.
 */
export const pbrShader = {
  vertexShader: /* glsl */ `
attribute vec4 aColor;
varying vec3 wp;
varying vec3 wn;
varying vec3 vCol;
void main() {
	vec4 w = vec4(position, 1.0);
	vec3 n = normal;
	#ifdef USE_INSTANCING
	w = instanceMatrix * w;
	n = mat3(instanceMatrix) * n;
	#endif
	w = modelMatrix * w;
	wp = w.xyz;
	wn = normalize(mat3(modelMatrix) * n);
	vCol = aColor.rgb;
	gl_Position = projectionMatrix * viewMatrix * w;
}
`,
  fragmentShader: /* glsl */ `
uniform sampler2D texA;
uniform sampler2D texR;
#ifdef USE_N
uniform sampler2D texN;
uniform float normalStrength;
#endif
uniform float uvScale;
uniform float sharp;
uniform bool grainSwap;
uniform vec3 tint;
uniform float roughMult;
uniform float metallic;
uniform float spec;
uniform vec3 sheenColor;
uniform float sheenPow;
uniform vec3 emission;
varying vec3 wp;
varying vec3 wn;
varying vec3 vCol;
${TRI}
${LITE}
void main() {
	vec3 n0 = normalize(wn);
	if (!gl_FrontFacing) n0 = -n0;
	Tri t = triSetup(wp, n0, uvScale, grainSwap, sharp);
	vec3 alb = triSample(texA, t).rgb;
	float rgh = triSample(texR, t).r;
	vec3 n = n0;
	#ifdef USE_N
	n = triNormal(TRI_FETCH_N(texN, t, 0), TRI_FETCH_N(texN, t, 1), TRI_FETCH_N(texN, t, 2), t, n0, normalStrength);
	#endif
	vec3 V = normalize(cameraPosition - wp);
	float fr = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), sheenPow);
	vec3 lit = liteShade(alb * tint * vCol, clamp(rgh * roughMult, 0.03, 1.0), metallic, spec, 1.0, n, wp);
	gl_FragColor = vec4(lit + sheenColor * fr + emission, 0.0);
	${OUT}
}
`,
};

/** arch_contact.gdshader: a soft dark quad multiplied onto what is behind it. The vertex colour's alpha is the shadow amount. */
export const contactShader = {
  vertexShader: /* glsl */ `
attribute vec4 aColor;
varying vec4 vc;
void main() {
	vc = aColor;
	gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
`,
  fragmentShader: /* glsl */ `
varying vec4 vc;
void main() {
	float a = clamp(vc.a, 0.0, 1.0);
	a = a * a * (3.0 - 2.0 * a);
	gl_FragColor = vec4(mix(vec3(1.0), vc.rgb, a), 1.0);
}
`,
};

/** Every static box and column, merged into one mesh: colour, roughness and metalness ride on the vertices. */
export const solidShader = {
  vertexShader: /* glsl */ `
#ifdef MOVING
/* a part that moves (the DJ): placed by its matrix, one surface per instance or per mesh */
#ifdef USE_INSTANCING
attribute vec3 iCol;
attribute vec2 iMr;
#else
uniform vec3 uCol;
uniform vec2 uMr;
#endif
#else
attribute vec3 aCol;
attribute vec2 aMr;
#endif
varying vec3 wp;
varying vec3 wn;
varying vec3 vCol;
varying vec2 vMr;
void main() {
	#ifdef MOVING
	mat4 m = modelMatrix;
	#ifdef USE_INSTANCING
	m = m * instanceMatrix;
	vCol = iCol;
	vMr = iMr;
	#else
	vCol = uCol;
	vMr = uMr;
	#endif
	vec4 w = m * vec4(position, 1.0);
	wp = w.xyz;
	/* the scales here are not uniform: the normal goes through the inverse scale */
	mat3 m3 = mat3(m);
	wn = normalize(m3 * (normal / vec3(dot(m3[0], m3[0]), dot(m3[1], m3[1]), dot(m3[2], m3[2]))));
	#else
	wp = position;
	wn = normal;
	vCol = aCol;
	vMr = aMr;
	#endif
	gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`,
  fragmentShader: /* glsl */ `
varying vec3 wp;
varying vec3 wn;
varying vec3 vCol;
varying vec2 vMr;
uniform float rig;
${LITE}
void main() {
	vec3 n = normalize(wn);
	if (!gl_FrontFacing) n = -n;
	vec3 c = liteShade(vCol, vMr.x, vMr.y, 0.5, 1.0, n, wp);
	/* stage_solid.gdshader: a fake red spill from the rig and the screen on the stage hardware, since
	   the hall has no real lights there: edges toward the viewer catch red, and the show level drives it */
	if (wp.z < -101.5) {
		float fr = pow(1.0 - clamp(dot(n, normalize(cameraPosition - wp)), 0.0, 1.0), 2.5);
		float zs = smoothstep(-100.0, -122.0, wp.z);
		float up = 0.35 + 0.65 * clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
		c += vec3(1.0, 0.07, 0.05) * rig * (0.14 + 0.5 * zs) * up * (0.25 + 1.3 * fr) * 0.7;
	}
	gl_FragColor = vec4(c, 0.0);
	${OUT}
}
`,
};

const INSTANCE_VERT_HEAD = /* glsl */ `
attribute vec4 iColor;
varying vec4 vc;
`;

/** glow.gdshader: every soft additive quad. The instance colour's alpha is the sprite kind. */
export const glowShader = {
  vertexShader: /* glsl */ `
${INSTANCE_VERT_HEAD}
varying float sz;
varying vec2 guv;
void main() {
	vc = iColor;
	sz = length(instanceMatrix[0].xyz);
	guv = vec2(uv.x, 1.0 - uv.y);
	gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}
`,
  fragmentShader: /* glsl */ `
uniform float haloBoost;
varying vec4 vc;
varying float sz;
varying vec2 guv;
float hash11(float p) {
	p = fract(p * 0.1031);
	p *= p + 33.33;
	p *= p + p;
	return fract(p);
}
void main() {
	vec2 p = guv * 2.0 - 1.0;
	int kind = int(vc.a + 0.5);
	vec3 col = vc.rgb;
	float m = max(col.r, max(col.g, col.b));
	vec3 hotC = vec3(1.0, 0.86, 0.8);
	vec3 o = vec3(0.0);
	if (kind == 0) {
		float r = length(p);
		float a = exp(-r * r * 3.4) * (1.0 - smoothstep(0.6, 1.0, r));
		float h = pow(a, 7.0) * clamp(m - 0.5, 0.0, 2.0);
		o = col * a + hotC * h * 0.55;
	} else if (kind == 1) {
		float hb = haloBoost;
		float r = length(p);
		float core = exp(-r * r * 90.0);
		float mid = exp(-r * r * (30.0 / hb));
		float tail = exp(-r * 6.0 / hb);
		float strk = exp(-abs(p.y) * 38.0) * exp(-abs(p.x) * 2.4) * smoothstep(0.5, 1.5, sz) * (1.0 - smoothstep(0.5, 1.0, abs(p.x)));
		float edge = 1.0 - smoothstep(0.7, 1.0, r);
		o = col * (mid * 0.5 + tail * 0.22) * edge + col * strk * 0.5;
		o += mix(col, hotC * m, 0.85) * core * 1.6;
		o += hotC * pow(core, 4.0) * clamp(m - 0.9, 0.0, 3.0);
	} else if (kind == 2) {
		float q = (0.94 - guv.y) / 0.94;
		float along = exp(-max(q, 0.0) * 2.8) * smoothstep(-0.12, 0.02, q);
		float wid = 16.0 - 9.0 * clamp(q, 0.0, 1.0);
		float across = exp(-p.x * p.x * wid);
		float wob = 0.8 + 0.4 * hash11(floor(guv.y * 46.0) + sz * 3.7);
		float a = along * across * wob * (1.0 + 1.6 * exp(-max(q, 0.0) * 12.0));
		o = col * a + hotC * pow(across, 4.0) * exp(-max(q, 0.0) * 14.0) * clamp(m - 0.6, 0.0, 2.0) * 0.15;
	} else {
		float up = clamp(guv.y, 0.0, 1.0);
		float a = exp(-p.x * p.x * (1.6 + 5.5 * (1.0 - up))) * pow(up, 1.7) * (1.0 - smoothstep(0.85, 1.0, abs(p.x)));
		o = col * a;
	}
	gl_FragColor = vec4(o, 0.0);
	${OUT}
}
`,
};

/** cone.gdshader: a beam in haze. Soft silhouette from the view angle, hot core at the lens, scrolling noise. */
export const coneShader = {
  vertexShader: /* glsl */ `
${INSTANCE_VERT_HEAD}
varying float vt;
varying vec3 wp;
varying vec3 wn;
void main() {
	vc = iColor;
	vt = clamp(0.5 - position.y, 0.0, 1.0);
	vec4 w = instanceMatrix * vec4(position, 1.0);
	wp = w.xyz;
	vec3 c0 = instanceMatrix[0].xyz;
	vec3 c1 = instanceMatrix[1].xyz;
	vec3 c2 = instanceMatrix[2].xyz;
	wn = c0 * (normal.x / dot(c0, c0)) + c1 * (normal.y / dot(c1, c1)) + c2 * (normal.z / dot(c2, c2));
	gl_Position = projectionMatrix * viewMatrix * w;
}
`,
  fragmentShader: /* glsl */ `
uniform float t;
uniform int noiseOct;
varying vec4 vc;
varying float vt;
varying vec3 wp;
varying vec3 wn;
float h3(vec3 p) {
	p = fract(p * 0.3183099 + 0.1);
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vnoise(vec3 x) {
	vec3 i = floor(x);
	vec3 f = fract(x);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y),
		f.z);
}
void main() {
	vec3 toCam = cameraPosition - wp;
	float camDist = length(toCam);
	float f = abs(dot(normalize(wn), toCam / camDist));
	float edge = pow(f, 1.7);
	float fall = 1.8 * exp(-vt * 1.5) * (1.0 - smoothstep(0.8, 1.0, vt));
	float core = exp(-vt * 9.0) * 2.2;
	float haze = 1.0;
	if (noiseOct > 0) {
		vec3 q = wp * 0.55 + vec3(0.0, -t * 0.22, t * 0.13);
		float n = vnoise(q);
		if (noiseOct > 1) {
			n = n * 0.65 + 0.35 * vnoise(q * 2.7 + vec3(t * 0.3, 0.0, 3.1));
		}
		haze = 0.45 + 1.1 * n;
	}
	float near = smoothstep(0.4, 3.5, camDist);
	float a = edge * (fall * haze + core * edge) * smoothstep(0.0, 0.05, vt) * near;
	vec3 c = vc.rgb;
	float m = max(c.r, max(c.g, c.b));
	gl_FragColor = vec4(c * a + vec3(1.0, 0.8, 0.75) * (core * edge * edge * clamp(m - 0.25, 0.0, 1.0) * 0.5), 0.0);
	${OUT}
}
`,
};

/** stick.gdshader: a laser as a ribbon turned to the camera, its core never thinner than a pixel. */
export const stickShader = {
  vertexShader: /* glsl */ `
${INSTANCE_VERT_HEAD}
uniform float pixel;
varying float lenm;
varying vec2 guv;
void main() {
	vc = iColor;
	guv = uv;
	vec3 c = instanceMatrix[3].xyz;
	vec3 zc = instanceMatrix[2].xyz;
	lenm = length(zc);
	vec3 a = zc / lenm;
	float w = length(instanceMatrix[0].xyz);
	vec3 pw = c + a * (position.z * lenm);
	vec3 to = pw - cameraPosition;
	float dist = max(length(to), 0.1);
	float px = max(w * 0.5, dist * pixel);
	vec3 side = cross(a, to / dist);
	side = side / max(length(side), 0.0001);
	pw += side * (position.x * 2.0) * px * 14.0;
	gl_Position = projectionMatrix * viewMatrix * vec4(pw, 1.0);
}
`,
  fragmentShader: /* glsl */ `
varying vec4 vc;
varying float lenm;
varying vec2 guv;
void main() {
	float x = abs(guv.x * 2.0 - 1.0) * 14.0;
	float core = exp(-x * x * 0.55);
	float glow = exp(-x * 0.55) * 0.3;
	float haze = exp(-x * 0.22) * (1.0 - smoothstep(9.0, 14.0, x)) * 0.1;
	float along = guv.y * lenm;
	float shim = 0.85 + 0.15 * sin(along * 1.7 + vc.r * 40.0);
	float ends = smoothstep(0.0, 0.25, along) * smoothstep(0.0, 0.25, lenm - along);
	vec3 c = vc.rgb;
	float m = max(c.r, max(c.g, c.b));
	vec3 hot = mix(c, vec3(1.0, 0.82, 0.78) * m, 0.65);
	gl_FragColor = vec4((hot * core * 1.8 + c * (glow + haze * shim)) * ends, 0.0);
	${OUT}
}
`,
};

/** light_head.gdshader without the yoke: a dark barrel with a top key and a red rim, and a glowing lens. */
export const headShader = {
  vertexShader: /* glsl */ `
${INSTANCE_VERT_HEAD}
attribute float lens;
varying float vLens;
varying vec3 wp;
varying vec3 wn;
void main() {
	vc = iColor;
	vLens = lens;
	vec4 w = instanceMatrix * vec4(position, 1.0);
	wp = w.xyz;
	wn = mat3(instanceMatrix) * normal;
	gl_Position = projectionMatrix * viewMatrix * w;
}
`,
  fragmentShader: /* glsl */ `
varying vec4 vc;
varying float vLens;
varying vec3 wp;
varying vec3 wn;
void main() {
	vec3 n = normalize(wn);
	vec3 v = normalize(cameraPosition - wp);
	if (dot(n, v) < 0.0) n = -n;
	vec3 o;
	if (vLens > 0.5) {
		vec3 c = vc.rgb;
		float m = max(c.r, max(c.g, c.b));
		float face = pow(clamp(dot(n, v), 0.0, 1.0), 0.6);
		o = vec3(0.02) + c * (1.5 + 2.0 * face) + vec3(1.0, 0.85, 0.8) * clamp(m - 0.6, 0.0, 2.0) * face;
	} else {
		vec3 up = normalize(vec3(0.15, 1.0, 0.25));
		float key = max(dot(n, up), 0.0);
		float fr = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.5);
		float spec = pow(max(dot(reflect(-up, n), v), 0.0), 18.0);
		o = vec3(0.045, 0.047, 0.055) * (0.35 + 0.9 * key) + vec3(0.3, 0.04, 0.035) * fr * 0.4 + vec3(0.5, 0.5, 0.55) * spec * 0.18 + vec3(0.02, 0.025, 0.035) * fr;
	}
	gl_FragColor = vec4(o, 0.0);
	${OUT}
}
`,
};

/** stage_px.gdshader: the stage's LED cells (pixel bars, strobe tubes, blinder lamps). */
export const pxShader = {
  vertexShader: /* glsl */ `
${INSTANCE_VERT_HEAD}
varying vec2 guv;
void main() {
	vc = iColor;
	guv = uv;
	gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}
`,
  fragmentShader: /* glsl */ `
varying vec4 vc;
varying vec2 guv;
void main() {
	vec2 p = abs(guv - 0.5) * 2.0;
	float m = 1.0 - smoothstep(0.78, 1.0, max(p.x, p.y));
	gl_FragColor = vec4(vc.rgb * (0.25 + 0.75 * m) + vec3(0.01, 0.0, 0.0), 0.0);
	${OUT}
}
`,
};

/** stage_screen.gdshaderinc: the LED wall's patterns as `stScreen(uv)`, a pure function of the beat uniforms it declares. The mirror ball reflects the same wall. */
export const SCREEN_FN = /* glsl */ `
uniform vec2 res;
uniform float beat;
uniform float bar;
uniform float energy;
uniform float kick;
uniform float down;
uniform float build;
uniform float mode;
uniform float blk;

float stH(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float stDigit(int d, vec2 p) {
	float t = 0.17;
	float a = step(1.0 - t, p.y);
	float g = step(abs(p.y - 0.5), t * 0.5);
	float dd = step(p.y, t);
	float f = step(p.x, t) * step(0.5, p.y);
	float b = step(1.0 - t, p.x) * step(0.5, p.y);
	float e = step(p.x, t) * step(p.y, 0.5);
	float c = step(1.0 - t, p.x) * step(p.y, 0.5);
	float m = a + b + c + dd + e + f;
	if (d == 1) {
		m = b + c;
	} else if (d == 2) {
		m = a + b + g + e + dd;
	} else if (d == 3) {
		m = a + b + g + c + dd;
	} else if (d == 4) {
		m = f + g + b + c;
	}
	return clamp(m, 0.0, 1.0) * step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);
}
vec3 stRamp(float v) {
	v = max(v, 0.0);
	vec3 c = vec3(0.55, 0.0, 0.015) * smoothstep(0.0, 0.35, v);
	c += vec3(1.0, 0.04, 0.03) * smoothstep(0.2, 0.75, v) * 1.2;
	c += vec3(1.0, 0.45, 0.35) * smoothstep(0.95, 1.5, v) * 0.9;
	return c;
}
vec3 stScreen(vec2 uv) {
	vec2 q = (floor(uv * res) + 0.5) / res;
	float asp = res.x / res.y;
	vec2 c = (q - 0.5) * vec2(asp * 0.54, 1.0);
	float ph = floor(bar);
	float pm = mod(ph, 4.0);
	float drop = step(3.5, mode);
	float bld = step(2.5, mode) * (1.0 - drop);
	float grv = step(1.5, mode) * (1.0 - step(2.5, mode));
	float intro = step(0.5, mode) * (1.0 - step(1.5, mode));
	float idle = 1.0 - step(0.5, mode);
	float px = floor(uv.x * res.x);

	float col = floor(px / 3.0);
	float gapm = 1.0 - step(1.5, mod(px, 3.0));
	float r1 = stH(vec2(col, 3.0));
	float r2 = stH(vec2(col, 9.0));
	float amp = 0.18 + 0.5 * abs(sin(beat * (0.35 + r1 * 0.5) * 3.1416 + r2 * 6.2832));
	amp = amp * (0.55 + 0.7 * energy) + kick * 0.3 * r2;
	float eq = step(q.y, amp) * gapm * (0.75 + 0.25 * step(0.5, fract(q.y * res.y * 0.25)));
	eq += step(abs(q.y - amp - 0.02), 0.012) * gapm * 1.2;

	float cd = q.y * 1.3 + abs(c.x) * 0.9;
	float spd = 0.5 + 1.5 * build * bld;
	float ch = step(0.62, fract(cd * 3.5 - beat * 0.25 * spd)) * (1.0 - clamp(eq, 0.0, 1.0));
	float chd = step(0.62, fract((1.0 - q.y) * 1.3 * 3.5 + abs(c.x) * 3.2 - beat * 0.25)) * (1.0 - clamp(eq, 0.0, 1.0));

	float rr = length(c);
	float rg = step(0.55, fract(rr * 4.0 - beat * 0.5)) * smoothstep(0.85, 0.15, rr);
	rg += step(abs(rr - fract(bar * 4.0) * 1.1), 0.03) * 1.2;

	float wx = fract(bar);
	wx = wx * wx * (3.0 - 2.0 * wx);
	float wpe = step(abs(q.x - wx), 0.035 + 0.02 * down) + step(q.x, wx) * step(wx - 0.3, q.x) * 0.25;

	float chk = step(0.5, mod(floor(q.x * 12.0) + floor(q.y * 7.0) + floor(beat * 2.0), 2.0));

	float v = 0.0;
	float dp0 = 1.0 - step(0.5, pm);
	float dp1 = step(0.5, pm) * (1.0 - step(1.5, pm));
	float dp2 = step(1.5, pm) * (1.0 - step(2.5, pm));
	float dp3 = step(2.5, pm);
	v += drop * (dp0 * (eq * 0.95 + ch * 0.45) + dp1 * (rg * 0.9 + wpe * 0.9 + chk * 0.25 * down) + dp2 * (ch * 0.7 + chd * 0.7 + chk * 0.35 * kick + eq * 0.3) + dp3 * (eq * 0.9 + wpe * 1.0 + chk * 0.2));
	v += grv * (eq * 0.6 + ch * 0.35 + rg * 0.2 + wpe * 0.3);
	v += intro * (rg * 0.45 + eq * 0.25);
	v += idle * (rg * 0.22 + step(abs(q.y - fract(beat * 0.02)), 0.01) * 0.5);
	v += bld * (ch * (0.15 + 0.5 * build) + eq * (0.1 + 0.35 * build) * step(q.y, 0.2 + 0.8 * build));

	float dg = clamp(4.0 - floor(build * 3.999), 1.0, 4.0);
	vec2 dp = (q - vec2(0.5 - 0.09, 0.3)) / vec2(0.18, 0.4);
	float dgm = stDigit(int(dg), dp);
	float pulse = 0.55 + 0.45 * exp(-fract(beat) * 3.0);
	v += bld * dgm * (0.7 + 0.5 * pulse);
	v *= 1.0 - bld * 0.55 * (1.0 - dgm) * step(abs(dp.x - 0.5), 0.75) * step(abs(dp.y - 0.5), 0.65);
	float pb = step(q.y, 0.07) * step(0.04, q.y) * step(q.x, 0.06 + 0.88 * build) * step(0.06, q.x);
	pb += step(q.y, 0.07) * step(0.04, q.y) * step(0.06, q.x) * step(q.x, 0.94) * 0.12;
	v += bld * pb * 0.9;

	float hit = down * (drop * 0.5 + grv * 0.12 + bld * 0.2);
	v += hit * (0.4 + 0.6 * stH(vec2(floor(q.y * 26.0), floor(bar))));
	float stut = drop * step(6.5, mod(ph, 8.0)) * step(fract(bar * 8.0), 0.4);
	v = mix(v, 1.2, stut * 0.55);
	v += kick * 0.08 * (grv + drop);
	v *= (0.35 + 0.65 * energy + 0.1 * drop) * blk;
	return stRamp(v);
}
`;

/** stage_screen.gdshader and its include: the LED wall's patterns, a pure function of the beat. */
export const screenShader = {
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`,
  fragmentShader: /* glsl */ `
${SCREEN_FN}
varying vec2 vUv;
void main() {
	vec3 col = stScreen(vUv);
	vec2 g = fract(vUv * res) - 0.5;
	float m = smoothstep(0.5, 0.34, max(abs(g.x), abs(g.y)));
	float cellpx = 1.0 / max(fwidth(vUv.x) * res.x, 0.0001);
	float mm = mix(1.0, 0.25 + 0.75 * m, smoothstep(2.0, 5.0, cellpx));
	gl_FragColor = vec4(col * mm, 0.0);
	${OUT}
}
`,
};

/** How much of a picture's pixel is the picture: the rest lets a beam crossing it show faintly (see post.ts). */
export const ART_ALPHA = 0.9;

/**
 * A picture on the wall, true-colour: no lighting, no tonemap. Its alpha marks it for the final
 * pass. `shown` fades the image in once it has loaded (a dark board until then); `video` with
 * `videoMix` plays an exhibit's loop over the still (the video's pixels are sRGB, decoded here).
 */
export const artShader = {
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`,
  fragmentShader: /* glsl */ `
uniform sampler2D map;
uniform sampler2D video;
uniform float videoMix;
uniform vec4 videoUv;
uniform float level;
uniform float shown;
varying vec2 vUv;
void main() {
	vec3 c = vec3(0.012, 0.01, 0.01);
	if (shown > 0.0) c = mix(c, texture2D(map, vUv).rgb, shown);
	if (videoMix > 0.0) {
		vec3 v = texture2D(video, (vUv - 0.5) * videoUv.xy + 0.5).rgb;
		v = mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v));
		c = mix(c, v, videoMix);
	}
	gl_FragColor = vec4(c * level, ${ART_ALPHA.toFixed(2)});
	#include <colorspace_fragment>
}
`,
};
