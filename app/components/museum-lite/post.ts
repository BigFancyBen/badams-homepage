import {
  BufferAttribute,
  BufferGeometry,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer,
} from "three";
import { ART_ALPHA } from "./shaders";

/**
 * The look of the final image, after museum/scripts/post.gd: the hall is drawn into a linear
 * half-float buffer (so a hundred additive beams add up as light does), then one pass adds the
 * glow, applies the tone curve and draws the vignette and grain. The desktop tier has
 * the glow and 4x MSAA; the mobile tier skips the glow and uses 2x.
 *
 * Pictures are shown true-colour: they are drawn with alpha 1 and everything else with alpha 0,
 * and the final pass leaves alpha-1 pixels out of the tonemap. (The Godot scene gets the same
 * result with a 3D lookup table that undoes its tonemap, 0.5 MB per tier.)
 */

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Halve the image with a 5-tap filter. With a threshold, keep only what is brighter than it (and no pictures). */
const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 texel;
uniform float threshold;
varying vec2 vUv;
vec3 pick(vec2 uv) {
	vec4 c = texture2D(tSrc, uv);
	vec3 v = c.rgb;
	if (threshold > 0.0) {
		float m = max(v.r, max(v.g, v.b));
		v *= max(m - threshold, 0.0) / max(m, 0.0001) * (1.0 - c.a);
	}
	return min(v, vec3(24.0));
}
void main() {
	vec3 s = pick(vUv) * 4.0 + pick(vUv + texel * vec2(-1.0, -1.0)) + pick(vUv + texel * vec2(1.0, -1.0)) + pick(vUv + texel * vec2(-1.0, 1.0)) + pick(vUv + texel * vec2(1.0, 1.0));
	gl_FragColor = vec4(s / 8.0, 0.0);
}
`;

/** Double the smaller level with a tent filter and add this level, weighted. */
const UP = /* glsl */ `
uniform sampler2D tSrc;
uniform sampler2D tBase;
uniform vec2 texel;
uniform float weight;
uniform float gain;
varying vec2 vUv;
void main() {
	vec3 s = texture2D(tSrc, vUv + texel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + texel * vec2(1.0, 0.0)).rgb + texture2D(tSrc, vUv + texel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(0.0, 1.0)).rgb;
	s += (texture2D(tSrc, vUv + texel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + texel * vec2(0.5, -0.5)).rgb + texture2D(tSrc, vUv + texel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + texel * vec2(0.5, 0.5)).rgb) * 2.0;
	gl_FragColor = vec4(texture2D(tBase, vUv).rgb * weight + s * (gain / 12.0), 0.0);
}
`;

const FINAL = /* glsl */ `
#define ART_A ${ART_ALPHA.toFixed(2)}
uniform sampler2D tScene;
uniform sampler2D tGlow;
uniform float glow;
uniform float grade;
uniform float toe;
uniform float gain;
uniform float time;
uniform float fade;
varying vec2 vUv;
float hash(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}
void main() {
	vec4 hdr = texture2D(tScene, vUv);
	vec3 lit = hdr.rgb;
	if (glow > 0.0) lit += texture2D(tGlow, vUv).rgb * glow;
	/* The Godot scene's response (its AgX at white 6 and exposure 1.3, then its grade), per channel:
	   black below the toe, straight through the middle, a soft shoulder to white. Fitted to the grey
	   axis of museum/textures/art_lut_*.bin, which is that pipeline measured and inverted. The result
	   is display-encoded, so there is no colour-space step after it. */
	vec3 y = max(lit - toe, 0.0) * gain;
	vec3 c = y / pow(1.0 + pow(y, vec3(2.14)), vec3(1.0 / 2.14));
	c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.0 + 0.06 * grade);
	c = mix(max(c, 0.0), sRGBTransferOETF(vec4(hdr.rgb, 1.0)).rgb, clamp(hdr.a / ART_A, 0.0, 1.0));
	vec2 p = vUv * 2.0 - 1.0;
	float r2 = dot(p * vec2(0.8, 1.0), p * vec2(0.8, 1.0));
	c *= 1.0 - smoothstep(0.35, 1.7, r2 * 1.3) * 0.55;
	c += (hash(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.012;
	gl_FragColor = vec4(c * (1.0 - fade), 1.0);
}
`;

/** Glow levels at 1/2, 1/4 ... of the frame, and how much each adds (post.gd's glow levels, normalised). */
const LEVELS = [0.07, 0.14, 0.24, 0.24, 0.19, 0.12];

export class Post {
  private target: WebGLRenderTarget;
  private down: WebGLRenderTarget[] = [];
  private up: WebGLRenderTarget[] = [];
  private quad: Mesh;
  private quadScene = new Scene();
  private quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private downMat: ShaderMaterial;
  private upMat: ShaderMaterial;
  private finalMat: ShaderMaterial;
  private bloom: boolean;

  constructor(
    private renderer: WebGLRenderer,
    mobile: boolean,
  ) {
    this.bloom = !mobile;
    this.target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: mobile ? 2 : 4, depthBuffer: true, stencilBuffer: false });
    const opts = { type: HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter };
    if (this.bloom) {
      for (let i = 0; i < LEVELS.length; i++) {
        this.down.push(new WebGLRenderTarget(1, 1, opts));
        if (i < LEVELS.length - 1) this.up.push(new WebGLRenderTarget(1, 1, opts));
      }
    }
    const pass = (fragmentShader: string, uniforms: ShaderMaterial["uniforms"]) =>
      new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.downMat = pass(DOWN, { tSrc: { value: null }, texel: { value: new Vector2() }, threshold: { value: 0 } });
    this.upMat = pass(UP, { tSrc: { value: null }, tBase: { value: null }, texel: { value: new Vector2() }, weight: { value: 1 }, gain: { value: 1 } });
    this.finalMat = pass(FINAL, {
      tScene: { value: this.target.texture },
      tGlow: { value: null },
      glow: { value: this.bloom ? 0.9 : 0 },
      grade: { value: mobile ? 0 : 1 },
      toe: { value: mobile ? 0.03 : 0.08 },
      gain: { value: mobile ? 1.22 : 1.47 },
      time: { value: 0 },
      fade: { value: 0 },
    });
    /* one triangle that covers the screen */
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.quad = new Mesh(g, this.finalMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** Whether the browser can draw into a half-float buffer; without it the caller draws straight to the canvas. */
  static supported(renderer: WebGLRenderer): boolean {
    return renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
  }

  setSize(w: number, h: number): void {
    this.target.setSize(w, h);
    let lw = w;
    let lh = h;
    for (let i = 0; i < this.down.length; i++) {
      lw = Math.max(1, lw >> 1);
      lh = Math.max(1, lh >> 1);
      this.down[i].setSize(lw, lh);
      if (i < this.up.length) this.up[i].setSize(lw, lh);
    }
  }

  private draw(material: ShaderMaterial, to: WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  /**
   * Compiles the scene's shaders as they will be drawn here. A program is built for the target it
   * draws into, so a warm-up against the canvas would build a set that is never used and leave the
   * real ones to compile, one after another, inside the first frame.
   */
  warm(scene: Scene, camera: Camera): Promise<unknown> {
    const r = this.renderer;
    r.setRenderTarget(this.target);
    const jobs: Promise<unknown>[] = [r.compileAsync(scene, camera)];
    const pass = (material: ShaderMaterial, to: WebGLRenderTarget | null) => {
      this.quad.material = material;
      r.setRenderTarget(to);
      jobs.push(r.compileAsync(this.quadScene, this.quadCamera));
    };
    if (this.bloom) {
      pass(this.downMat, this.down[0]);
      if (this.up.length) pass(this.upMat, this.up[0]);
    }
    pass(this.finalMat, null);
    r.setRenderTarget(null);
    return Promise.all(jobs);
  }

  /** `fade`: 0 the picture, 1 black (the dip on a long jump). */
  render(scene: Scene, camera: Camera, seconds: number, fade = 0): void {
    const r = this.renderer;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    if (this.bloom) {
      const d = this.downMat.uniforms;
      for (let i = 0; i < this.down.length; i++) {
        const src = i === 0 ? this.target : this.down[i - 1];
        d.tSrc.value = src.texture;
        d.texel.value.set(1 / src.width, 1 / src.height);
        /* post.gd: glow_hdr_threshold 0.85 */
        d.threshold.value = i === 0 ? 0.85 : 0;
        this.draw(this.downMat, this.down[i]);
      }
      const u = this.upMat.uniforms;
      let src = this.down[this.down.length - 1];
      for (let i = this.up.length - 1; i >= 0; i--) {
        u.tSrc.value = src.texture;
        u.tBase.value = this.down[i].texture;
        u.texel.value.set(1 / src.width, 1 / src.height);
        u.weight.value = LEVELS[i];
        u.gain.value = i === this.up.length - 1 ? LEVELS[i + 1] : 1;
        this.draw(this.upMat, this.up[i]);
        src = this.up[i];
      }
      this.finalMat.uniforms.tGlow.value = src.texture;
    }
    this.finalMat.uniforms.time.value = seconds;
    this.finalMat.uniforms.fade.value = fade;
    this.draw(this.finalMat, null);
  }

  dispose(): void {
    for (const t of [this.target, ...this.down, ...this.up]) t.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.finalMat.dispose();
    this.quad.geometry.dispose();
  }
}
