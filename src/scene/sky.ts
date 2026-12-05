import * as THREE from 'three'
import type { DisposeBag } from './disposables'

/**
 * Sky dome: an inverted sphere with a fragment shader that paints
 *  1. a vertical gradient — near-black zenith → blood red → bright crimson horizon,
 *  2. a hot horizon glow toward -Z (behind the skyline from the default view),
 *  3. sharp horizontal cloud bands: a sine stack in elevation, warped by fbm noise
 *     in azimuth and cut with a narrow smoothstep so the edges stay crisp
 *     (airbrushed-poster look rather than soft volumetric clouds).
 * The dome ignores fog and depth so it always sits behind everything; the scene
 * moves it with the camera every frame.
 */
const vert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // depth = far plane
  }
`

const frag = /* glsl */ `
  uniform float uTime;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float az = atan(d.z, d.x);

    // 1. base gradient
    vec3 zenith  = vec3(0.045, 0.012, 0.02);
    vec3 upper   = vec3(0.32, 0.025, 0.035);
    vec3 horizon = vec3(0.95, 0.12, 0.08);
    vec3 col = mix(horizon, upper, smoothstep(0.0, 0.22, h));
    col = mix(col, zenith, smoothstep(0.18, 0.75, h));

    // 2. hot glow behind the city (toward -Z)
    float toward = max(dot(normalize(vec2(d.x, d.z)), vec2(0.0, -1.0)), 0.0);
    col += vec3(0.9, 0.22, 0.08) * pow(toward, 6.0) * exp(-max(h, 0.0) * 9.0) * 0.9;

    // 3. cloud bands
    float drift = uTime * 0.004;
    float warp = fbm(vec2(az * 2.2 + drift, h * 5.0));
    float bands = sin(h * 62.0 + warp * 5.0);
    float cloud = smoothstep(0.58, 0.64, bands);
    cloud *= smoothstep(0.015, 0.06, h) * (1.0 - smoothstep(0.32, 0.5, h));
    cloud *= smoothstep(0.38, 0.55, fbm(vec2(az * 3.5 - drift * 2.0, h * 18.0)));
    vec3 cloudCol = mix(vec3(0.08, 0.02, 0.03), vec3(0.03, 0.01, 0.015), smoothstep(0.05, 0.3, h));
    col = mix(col, cloudCol, cloud * 0.92);
    // thin lit rims on the underside of bands
    float rim = smoothstep(0.52, 0.58, bands) - smoothstep(0.58, 0.6, bands);
    col += vec3(1.0, 0.35, 0.18) * rim * 0.25 * smoothstep(0.015, 0.06, h) * (1.0 - smoothstep(0.2, 0.4, h));

    // below the horizon: dark haze matching the fog
    col = mix(col, vec3(0.16, 0.05, 0.045), smoothstep(0.0, -0.08, h));

    gl_FragColor = vec4(col, 1.0);
  }
`

export function makeSky(bag: DisposeBag) {
  const geo = bag.track(new THREE.SphereGeometry(900, 48, 24))
  const mat = bag.track(
    new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { uTime: { value: 0 } },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  )
  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = -10
  mesh.frustumCulled = false
  return { mesh, uniforms: mat.uniforms as { uTime: { value: number } } }
}
