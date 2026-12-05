import * as THREE from 'three'
import type { DisposeBag } from './disposables'

/**
 * Fake volumetric light: an open-ended cone (or cylinder) drawn with
 * AdditiveBlending and no depth writes.
 *
 * Softness comes from two falloffs multiplied together:
 *  - `edge`: |N·V|. Where the surface faces the camera (the middle of the
 *    cone's silhouette) the beam is dense; at the grazing edges it fades to 0,
 *    so you never see a hard outline.
 *  - `along`: uv.y runs from 1 at the source to 0 at the far end, so the beam
 *    thins out with distance.
 * A slow sine "dust" term breaks up the gradient. Both faces are drawn
 * (DoubleSide), which roughly doubles the core density, like a real shaft.
 */
const vert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`
const frag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  uniform float uAlongPow;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vWorld;
  void main() {
    vec3 V = normalize(cameraPosition - vWorld);
    float edge = pow(abs(dot(normalize(vNormalW), V)), 2.4);
    float along = pow(clamp(vUv.y, 0.0, 1.0), uAlongPow);
    float dust = 0.82 + 0.18 * sin(vWorld.y * 0.8 + vWorld.x * 0.27 + uTime * 0.9);
    float a = edge * along * dust * uIntensity;
    gl_FragColor = vec4(uColor, a);
  }
`

export function makeBeamMaterial(bag: DisposeBag, color: THREE.ColorRepresentation, intensity: number, alongPow = 1.6) {
  return bag.track(
    new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uIntensity: { value: intensity },
        uTime: { value: 0 },
        uAlongPow: { value: alongPow },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  )
}
