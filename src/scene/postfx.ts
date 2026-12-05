import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import type { DisposeBag } from './disposables'

/**
 * Post-processing chain
 * ---------------------
 *   RenderPass      scene → HDR (HalfFloat) target, MSAA on "high" quality
 *   UnrealBloomPass glow on anything brighter than `threshold` (lit windows,
 *                   searchlight, beacons, brass highlights). Kept subtle: the
 *                   look is airbrushed poster, not neon.
 *   OutputPass      ACES tone mapping + linear → sRGB conversion
 *   GrainPass       custom shader, runs last in display (sRGB) space so the
 *                   grain looks the same at any exposure. See GrainShader.
 *
 * FilmPass would also work, but its parameters changed between Three.js releases and
 * it doesn't do speckle or the tonal "crush", so this app uses its own shader.
 */

export const GrainShader = {
  name: 'GrainShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uAmount: { value: 0.085 }, // grain strength (±)
    uSpeckle: { value: 0.0016 }, // fraction of pixels that become dust specks per frame
    uVignette: { value: 1.05 },
    uCrush: { value: 0.32 }, // S-curve contrast blend (0 = off)
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uAmount, uSpeckle, uVignette, uCrush;
    uniform vec2 uRes;
    varying vec2 vUv;

    // cheap, well-distributed hash (no texture lookups)
    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec4 c = texture2D(tDiffuse, vUv);

      // Grain is quantised to ~1.5px cells and re-rolled at 24 fps, like film.
      vec2 cell = floor(vUv * uRes / 1.5);
      float frame = floor(uTime * 24.0);
      float g = hash(cell + frame * 17.13) - 0.5;
      g += (hash(cell * 1.7 + frame * 3.71) - 0.5) * 0.6; // second octave → less regular

      // More grain in the midtones, less in crushed blacks and blown highlights.
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      float w = mix(0.45, 1.0, 1.0 - abs(l - 0.45) * 1.8);
      c.rgb += g * uAmount * w;

      // Speckle: rare bright dust and dark scratches.
      float s = hash(cell * 0.37 + frame * 9.1);
      c.rgb += step(1.0 - uSpeckle, s) * 0.22;
      c.rgb -= step(s, uSpeckle * 0.6) * 0.18;

      // Airbrushed-noir tonal crush: blend toward a smoothstep S-curve.
      vec3 sc = clamp(c.rgb, 0.0, 1.0);
      c.rgb = mix(c.rgb, sc * sc * (3.0 - 2.0 * sc), uCrush);

      // Vignette
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - dot(d, d) * uVignette;

      gl_FragColor = vec4(c.rgb, 1.0);
    }
  `,
}

export function makePostFX(bag: DisposeBag, renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number, msaa: number) {
  // HalfFloat keeps HDR values (> 1) around until bloom and tone mapping run.
  const target = bag.track(new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: msaa }))
  const composer = bag.track(new EffectComposer(renderer, target))

  const render = bag.track(new RenderPass(scene, camera))
  // strength, radius, threshold (threshold is in linear HDR units, pre tone-map)
  const bloom = bag.track(new UnrealBloomPass(new THREE.Vector2(w, h), 0.62, 0.55, 0.82))
  const output = bag.track(new OutputPass())
  const grain = bag.track(new ShaderPass(GrainShader))

  composer.addPass(render)
  composer.addPass(bloom)
  composer.addPass(output)
  composer.addPass(grain)

  return { composer, bloom, grain, target }
}
