import { LITE, OUT } from "./shaders";

/**
 * The signs' shaders, ported from museum/shaders/sign_*.gdshader and plate.gdshader: the glass
 * neon script (drawn from a signed-distance texture), its wide glow, the enamel face behind it,
 * the chaser bulbs and their halos, and the engraved brass plaques.
 *
 * `gUv` is the Godot UV (v down the quad from its top edge); the sign and mask textures are loaded
 * unflipped so `texture2D(tex, gUv)` reads what the Godot shader read. They ship at a lower
 * resolution than the Godot project's, so the explicit mip levels here are lower to match.
 */

const QUAD_VERT = /* glsl */ `
varying vec2 gUv;
varying vec3 wp;
varying vec3 wn;
varying vec3 wt;
varying vec3 wb;
void main() {
	gUv = vec2(uv.x, 1.0 - uv.y);
	vec4 w = modelMatrix * vec4(position, 1.0);
	wp = w.xyz;
	wn = normalize(mat3(modelMatrix) * normal);
	wt = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));
	wb = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
	gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/** Which letter this column of the script belongs to, and its level. */
const GLYPH = /* glsl */ `
uniform sampler2D sdf;
uniform sampler2D idt;
uniform float lv[12];
uniform float level;
uniform float flash;
vec2 glyphId(float u) {
	return texture2D(idt, vec2(u, 0.5)).rg;
}
float glyphLevel(vec2 id) {
	int gi = int(clamp(id.r * 255.0 / 16.0 + 0.5, 0.0, 11.0));
	return lv[gi];
}
`;

/** sign_neon.gdshader: the glass tubes. Alpha-blended. */
export const neonShader = {
  vertexShader: QUAD_VERT,
  fragmentShader: /* glsl */ `
${GLYPH}
uniform float hw;
uniform vec2 sdfSize;
varying vec2 gUv;
const float dil = 0.011;
void main() {
	float d = texture2D(sdf, gUv).r - 0.5;
	vec2 id = glyphId(gUv.x);
	float L = glyphLevel(id);
	float t = d + dil;
	float w = fwidth(t) * 0.8 + 0.0004;
	float cover = smoothstep(-w, w, t);
	float R = hw + dil;
	float q = clamp(t / R, 0.0, 1.0);
	float r = 1.0 - q;
	float nz = sqrt(max(1.0 - r * r, 0.0));
	/* glint: the tube side facing up-left */
	vec2 px = 2.5 / sdfSize;
	vec2 g = vec2(textureLod(sdf, gUv + vec2(px.x, 0.0), 0.0).r - textureLod(sdf, gUv - vec2(px.x, 0.0), 0.0).r,
			textureLod(sdf, gUv + vec2(0.0, px.y), 0.0).r - textureLod(sdf, gUv - vec2(0.0, px.y), 0.0).r);
	float gl = dot(normalize(g + vec2(1e-5)), normalize(vec2(1.0, 1.0)));
	float band = smoothstep(0.18, 0.3, q) * (1.0 - smoothstep(0.42, 0.6, q));
	float glint = smoothstep(0.55, 0.95, gl) * band;
	vec3 edge = vec3(1.0, 0.035, 0.03);
	vec3 hot = vec3(1.0, 0.8, 0.76);
	vec3 lit = mix(edge * 0.5, edge * 1.25, smoothstep(0.0, 0.55, nz));
	lit = mix(lit, hot * 1.5, pow(nz, 3.2));
	lit = mix(lit, vec3(1.6, 1.15, 1.1), flash * pow(nz, 2.0));
	vec3 off = vec3(0.16, 0.025, 0.022) * (0.5 + 0.8 * nz);
	float Lk = L * level;
	vec3 col = mix(off, lit * (0.75 + 0.35 * level), clamp(Lk, 0.0, 1.0));
	col += vec3(1.0, 0.92, 0.9) * glint * (0.25 + 0.75 * L);
	/* dark paint-out where one tube jumps to the next */
	col = mix(col, vec3(0.025, 0.006, 0.006) * (0.6 + 0.6 * nz), id.g);
	gl_FragColor = vec4(col, cover);
	${OUT}
}
`,
};

/** sign_glow.gdshader: the soft wide glow around the letters. Additive. */
export const neonGlowShader = {
  vertexShader: QUAD_VERT,
  fragmentShader: /* glsl */ `
${GLYPH}
varying vec2 gUv;
void main() {
	float d = textureLod(sdf, gUv, 0.0).r - 0.5;
	float db = textureLod(sdf, gUv, 2.0).r - 0.5;
	float L = glyphLevel(glyphId(gUv.x)) * level;
	float o = max(-d, 0.0);
	float ob = max(-db, 0.0);
	float g = exp(-o * 70.0) * 0.55 + exp(-o * 22.0) * 0.35 + exp(-ob * 7.0) * 0.12 + exp(-ob * 2.4) * 0.05;
	vec3 c = vec3(1.0, 0.07, 0.05) * g;
	c += vec3(1.0, 0.45, 0.35) * exp(-o * 180.0) * 0.5;
	c *= L * (1.0 + 0.9 * flash);
	gl_FragColor = vec4(c, 0.0);
	${OUT}
}
`,
};

/** sign_face.gdshader: the marquee's recessed face, deep red enamel over the blackened-steel scan, with the neon's spill on it. */
export const neonFaceShader = {
  vertexShader: QUAD_VERT,
  fragmentShader: /* glsl */ `
${GLYPH}
${LITE}
uniform sampler2D alb;
uniform sampler2D rgh;
uniform vec2 psize;
varying vec2 gUv;
varying vec3 wp;
varying vec3 wn;
void main() {
	vec2 uvm = gUv * psize * 0.6;
	vec3 a = texture2D(alb, uvm).rgb;
	vec3 enamel = a * vec3(1.55, 0.085, 0.1);
	float d = textureLod(sdf, gUv, 1.0).r - 0.5;
	float ds = textureLod(sdf, gUv - vec2(0.002, 0.006), 1.2).r - 0.5;
	float L = glyphLevel(glyphId(gUv.x)) * level;
	float o = max(-d, 0.0);
	float spill = exp(-o * 14.0) * 0.5 + exp(-o * 4.0) * 0.22 + exp(-o * 1.5) * 0.05;
	float shadow = smoothstep(-0.03, 0.02, ds) * (1.0 - smoothstep(0.0, 0.03, d));
	float ex = min(gUv.x, 1.0 - gUv.x) * psize.x;
	float ey = min(gUv.y, 1.0 - gUv.y) * psize.y;
	float ao = mix(0.35, 1.0, smoothstep(0.0, 0.5, min(ex, ey * 1.4)));
	float vg = mix(1.0, 0.7, gUv.y);
	vec3 red = vec3(1.0, 0.05, 0.035);
	vec3 lit = liteShade(enamel * ao * (1.0 - shadow * 0.12), clamp(texture2D(rgh, uvm).r * 0.55 + 0.1, 0.1, 0.6), 0.15, 0.5, 1.0, normalize(wn), wp);
	gl_FragColor = vec4(lit + red * spill * L * (1.0 + flash) * 0.8 * ao + enamel * ao * 0.22 * vg, 0.0);
	${OUT}
}
`,
};

/** The chase both the bulbs and their halos follow: a pure function of the song beat. */
const CHASE = /* glsl */ `
uniform float beat;
uniform float level;
uniform float speed;
uniform float count;
float chase(float t) {
	float ph = fract(t * count - beat * speed * 2.0);
	float on = smoothstep(0.6, 0.0, ph);
	return on * on * (3.0 - 2.0 * on);
}
`;

/** sign_bulb.gdshader: a glass sphere with a hot filament core. Instanced; `aT` is its place along the run (0..1). */
export const bulbShader = {
  vertexShader: /* glsl */ `
attribute float aT;
varying float vT;
varying vec3 wp;
varying vec3 wn;
void main() {
	vT = aT;
	vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
	wp = w.xyz;
	wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
	gl_Position = projectionMatrix * viewMatrix * w;
}
`,
  fragmentShader: /* glsl */ `
${CHASE}
varying float vT;
varying vec3 wp;
varying vec3 wn;
void main() {
	float on = chase(vT);
	vec3 N = normalize(wn);
	float nv = clamp(dot(N, normalize(cameraPosition - wp)), 0.0, 1.0);
	vec3 glassOff = vec3(0.2, 0.07, 0.055) * (0.4 + 0.6 * pow(1.0 - nv, 1.5));
	vec3 glassOn = mix(vec3(1.0, 0.18, 0.08), vec3(1.0, 0.55, 0.25), pow(nv, 2.0));
	vec3 c = mix(glassOff, glassOn * (0.8 + 0.6 * level), on);
	/* filament: a small bright core, a dull orange wire when off */
	c += vec3(1.0, 0.9, 0.7) * pow(nv, 14.0) * (0.12 + 2.2 * on);
	/* glass rim and window highlight (the highlight is fixed in view space) */
	c += vec3(1.0, 0.5, 0.35) * pow(1.0 - nv, 3.0) * (0.15 + 0.5 * on);
	float hl = smoothstep(0.93, 0.985, dot(normalize(mat3(viewMatrix) * N), normalize(vec3(-0.45, 0.6, 0.66))));
	c += vec3(1.0) * hl * 0.8;
	gl_FragColor = vec4(c, 0.0);
	${OUT}
}
`,
};

/** sign_halo.gdshader: an additive halo billboard behind each bulb, on the same chase. */
export const haloShader = {
  vertexShader: /* glsl */ `
attribute float aT;
${CHASE}
varying float vOn;
varying vec2 vUv;
void main() {
	vOn = chase(aT);
	vUv = uv;
	vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
	float s = length(instanceMatrix[0].xyz);
	vec4 v = viewMatrix * c;
	v.xy += position.xy * s;
	gl_Position = projectionMatrix * v;
}
`,
  fragmentShader: /* glsl */ `
uniform float level;
varying float vOn;
varying vec2 vUv;
void main() {
	float a = clamp(1.0 - length(vUv * 2.0 - 1.0), 0.0, 1.0);
	a = a * a * a;
	gl_FragColor = vec4(vec3(1.0, 0.3, 0.14) * a * (0.06 + 0.9 * vOn) * (0.5 + 0.7 * level), 0.0);
	${OUT}
}
`,
};

/**
 * plate.gdshader: an engraved brass plaque. Over the brass scan (toned to aged gold, brushing
 * turned along the plate) the baked text mask becomes engraving: dark patinated recesses, a lit
 * bevel edge and a normal from the mask's gradient. Corner screws, edge wear and corner patina are
 * drawn here too. `shown` fades the engraving in once the mask has loaded.
 */
export const plateShader = {
  vertexShader: QUAD_VERT,
  fragmentShader: /* glsl */ `
${LITE}
uniform sampler2D mask;
uniform sampler2D alb;
uniform sampler2D rgh;
uniform sampler2D tx;
uniform float seed;
uniform float shown;
uniform vec2 msize;
varying vec2 gUv;
varying vec3 wp;
varying vec3 wn;
varying vec3 wt;
varying vec3 wb;
const vec2 PS = vec2(2.64, 1.09);
const float SCREW_R = 0.043;
void main() {
	vec2 uv = gUv;
	vec2 p = uv * PS;
	float m = 0.0;
	vec2 g = vec2(0.0);
	if (shown > 0.0) {
		m = texture2D(mask, uv).r * shown;
		vec2 px = 1.6 / msize;
		g = vec2(textureLod(mask, uv + vec2(px.x, 0.0), 0.2).r - textureLod(mask, uv - vec2(px.x, 0.0), 0.2).r,
				textureLod(mask, uv + vec2(0.0, px.y), 0.2).r - textureLod(mask, uv - vec2(0.0, px.y), 0.2).r) * shown;
	}
	float rec = smoothstep(0.3, 0.7, m);
	float edgeband = clamp(abs(g.x) + abs(g.y), 0.0, 1.0);

	/* brushed brass scan, brushing along the plate (scan streaks are vertical, so swap uv axes) */
	vec2 bu = vec2(p.y, p.x) * 0.55 + seed;
	vec3 a = texture2D(alb, bu).rgb;
	a = mix(a, max(a, vec3(0.74, 0.68, 0.5)), 0.85);
	float br = texture2D(rgh, bu).r;
	float fine = texture2D(tx, uv * vec2(1.0, 60.0) + seed * 3.0).r;
	float low = texture2D(tx, uv * 2.2 + seed).r;
	vec3 brass = a * vec3(0.84, 0.67, 0.35);
	brass *= 0.88 + 0.24 * fine;
	brass *= mix(0.9, 1.04, smoothstep(0.25, 0.8, low));

	/* edge wear and corner patina */
	float e = min(min(uv.x, 1.0 - uv.x) * PS.x, min(uv.y, 1.0 - uv.y) * PS.y);
	float wear = (1.0 - smoothstep(0.0, 0.035, e)) * (0.4 + 0.9 * texture2D(tx, uv * 9.0 + seed).r);
	float cdist = length((abs(uv - 0.5) * PS) - PS * 0.5);
	float patina = (1.0 - smoothstep(0.0, 0.55, cdist)) * (0.5 + 0.8 * low);
	vec3 verd = vec3(0.16, 0.2, 0.12);
	brass = mix(brass, brass * vec3(0.6, 0.5, 0.38), patina * 0.7);
	brass = mix(brass, verd * (0.5 + a.r * 0.5), clamp(patina - 0.55, 0.0, 1.0) * 0.5);
	brass = mix(brass, brass * 1.4 + vec3(0.12, 0.08, 0.02), wear * 0.5);

	/* recess: dark filled engraving with patina */
	float pat2 = texture2D(tx, uv * vec2(5.0, 9.0) + seed * 2.0).r;
	vec3 recC = mix(vec3(0.035, 0.022, 0.012), vec3(0.05, 0.075, 0.055), smoothstep(0.35, 0.8, pat2));
	recC *= 0.7 + 0.5 * a.r;
	vec3 col = mix(brass, recC, rec);
	/* lit bevel: the wall of the cut facing the top-left catches the light */
	float hl = clamp(-(g.x + g.y) * 3.0, -1.0, 1.0);
	col += vec3(1.0, 0.82, 0.5) * max(hl, 0.0) * 0.55 * (1.0 - rec);
	col *= 1.0 - max(-hl, 0.0) * 0.4 * (1.0 - rec * 0.5);

	/* corner screws */
	vec2 sgn = sign(uv - 0.5);
	vec2 sc = (abs(uv - 0.5) * PS - (PS * 0.5 - vec2(0.135, 0.135))) * sgn;
	float sr = length(sc);
	float screw = 1.0 - smoothstep(SCREW_R - 0.002, SCREW_R + 0.002, sr);
	float ring = smoothstep(SCREW_R + 0.011, SCREW_R, sr) * (1.0 - screw);
	float ang = (sgn.x * 0.6 + sgn.y * 1.1 + seed * 5.0);
	vec2 sd = vec2(cos(ang), sin(ang));
	float slot = (1.0 - smoothstep(0.0035, 0.006, abs(dot(sc, vec2(-sd.y, sd.x))))) * (1.0 - smoothstep(0.034, 0.038, abs(dot(sc, sd))));
	float dome = sqrt(max(1.0 - pow(sr / SCREW_R, 2.0), 0.0));
	vec3 screwC = brass * (0.8 + 0.7 * dome) * vec3(1.0, 0.95, 0.85) + vec3(0.25, 0.18, 0.07) * pow(dome, 6.0);
	screwC = mix(screwC, vec3(0.02, 0.012, 0.008), slot);
	col = mix(col, vec3(0.03, 0.02, 0.01), ring * 0.8);
	col = mix(col, screwC, screw);

	/* normal: engraving walls + screw dome */
	vec2 gn = g * 1.7 * (1.0 - screw);
	vec3 n = normalize(vec3(-vec2(gn.x, -gn.y), 1.0));
	n.xy += -sc * (screw * 7.0) * vec2(1.0, -1.0) * (1.0 - slot);
	n = normalize(n);
	vec3 N = normalize(wt * n.x + wb * n.y + normalize(wn) * n.z);

	float rBrass = clamp(0.25 + br * 0.55 + 0.25 * fine + wear * 0.2, 0.2, 0.8);
	float rough = mix(rBrass, 0.82, rec);
	float metal = mix(0.92, 0.25, rec);

	/* fake environment: soft strip reflections that slide across the brass as the camera moves */
	vec3 rw = reflect(-normalize(cameraPosition - wp), N);
	float up = pow(max(rw.y, 0.0), 1.2);
	float strips = 0.3 + 0.7 * smoothstep(0.45, 0.9, 0.5 + 0.5 * sin(rw.z * 6.0 + rw.x * 2.5));
	vec3 sheen = mix(vec3(1.0, 0.9, 0.7), vec3(1.0, 0.35, 0.25), 0.1) * up * strips;
	float shine = (1.0 - rec) * (1.0 - ring * 0.5) * (1.1 - rBrass);
	vec3 emis = col * sheen * shine * 0.95 + col * 0.22 + vec3(1.0, 0.8, 0.45) * edgeband * (1.0 - rec) * 0.12;
	gl_FragColor = vec4(liteShade(col, rough, metal, 0.5, 1.0, N, wp) + emis, 0.0);
	${OUT}
}
`,
};
