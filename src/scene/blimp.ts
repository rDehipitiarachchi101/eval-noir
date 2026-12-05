import * as THREE from 'three'
import type { DisposeBag } from './disposables'
import { makeBeamMaterial } from './beam'

/**
 * Retro-futurist blimp: a faceted lathe hull (10 radial segments, so no smooth
 * curves), brass hoops, cruciform fins, and a gondola with lit portholes.
 *
 * The searchlight has two parts that always point the same way:
 *  - `cone`: the visible additive beam (see beam.ts), a unit cone scaled to
 *    the distance to the aim point,
 *  - `spot`: a real THREE.SpotLight that lights the facades it sweeps over.
 */
export function makeBlimp(bag: DisposeBag) {
  const group = new THREE.Group()

  const hullMat = bag.track(new THREE.MeshStandardMaterial({ color: '#41444c', metalness: 0.55, roughness: 0.5, flatShading: true }))
  const brassMat = bag.track(new THREE.MeshStandardMaterial({ color: '#b08a50', metalness: 0.85, roughness: 0.35, flatShading: true }))
  const glowMat = bag.track(new THREE.MeshStandardMaterial({ color: '#2a1e10', emissive: '#ffcf80', emissiveIntensity: 3 }))
  const navMat = bag.track(new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff2a1a', emissiveIntensity: 4 }))

  // Hull profile (radius, along-axis). Lathed around Y, then laid along +X.
  const profile = [
    [0, -11], [1.5, -10], [2.6, -8], [3.3, -5], [3.5, -1], [3.4, 3], [2.9, 6.5], [1.9, 9], [0, 11],
  ].map(([rad, y]) => new THREE.Vector2(rad, y))
  const hullGeo = bag.track(new THREE.LatheGeometry(profile, 10))
  hullGeo.rotateZ(-Math.PI / 2) // +Y (nose) → +X
  group.add(new THREE.Mesh(hullGeo, hullMat))

  // brass hoops at three stations
  for (const [x, rad] of [[-5, 3.32], [0, 3.52], [5, 3.2]] as const) {
    const g = bag.track(new THREE.CylinderGeometry(rad + 0.05, rad + 0.05, 0.35, 10, 1, true))
    g.rotateZ(Math.PI / 2)
    const m = new THREE.Mesh(g, brassMat)
    m.position.x = x
    group.add(m)
  }

  // cruciform tail fins
  const finGeo = bag.track(new THREE.BoxGeometry(3.4, 3.2, 0.18))
  for (let k = 0; k < 4; k++) {
    const f = new THREE.Mesh(finGeo, hullMat)
    f.position.x = -8.6
    f.rotation.x = (k * Math.PI) / 2
    f.translateY(2.6)
    group.add(f)
  }

  // gondola + portholes
  const gond = new THREE.Mesh(bag.track(new THREE.BoxGeometry(5, 1.3, 1.7)), hullMat)
  gond.position.set(0.6, -4, 0)
  group.add(gond)
  const winGeo = bag.track(new THREE.BoxGeometry(0.45, 0.35, 1.75))
  for (let k = 0; k < 5; k++) {
    const w = new THREE.Mesh(winGeo, glowMat)
    w.position.set(-1.2 + k * 0.85, -3.9, 0)
    group.add(w)
  }
  const strut = bag.track(new THREE.BoxGeometry(0.15, 1.2, 0.15))
  for (const sx of [-1.5, 2.5]) {
    const s = new THREE.Mesh(strut, brassMat)
    s.position.set(sx, -3.1, 0)
    group.add(s)
  }

  // blinking navigation light on the upper tail fin
  const nav = new THREE.Mesh(bag.track(new THREE.OctahedronGeometry(0.28, 0)), navMat)
  nav.position.set(-9.6, 4.2, 0)
  group.add(nav)

  // Light source origin, under the gondola nose (local space).
  const lampLocal = new THREE.Vector3(2.8, -4.8, 0)

  // Visible beam: unit-height cone with its apex at the origin, pointing down -Y.
  // The base radius sets the half-angle: atan(0.2) ≈ 11°.
  const beamGeo = bag.track(new THREE.CylinderGeometry(0.02, 0.2, 1, 32, 1, true))
  beamGeo.translate(0, -0.5, 0)
  const beamMat = makeBeamMaterial(bag, '#ffe2b0', 0.55, 1.3)
  const cone = new THREE.Mesh(beamGeo, beamMat)
  cone.frustumCulled = false
  cone.renderOrder = 5

  const spot = new THREE.SpotLight('#ffd9a0', 150, 0, Math.atan(0.2) * 1.15, 0.55, 1)
  const target = new THREE.Object3D()
  spot.target = target

  // scratch objects reused every frame (no per-frame allocations)
  const lampW = new THREE.Vector3()
  const aim = new THREE.Vector3()
  const dir = new THREE.Vector3()
  const down = new THREE.Vector3(0, -1, 0)

  /** Advance the blimp along its ellipse and sweep the light across lower facades. */
  function update(t: number) {
    const th = t * 0.022
    const rx = 92
    const rz = 64
    group.position.set(Math.cos(th) * rx, 84 + Math.sin(t * 0.3) * 1.4, Math.sin(th) * rz)
    const dx = -Math.sin(th) * rx
    const dz = Math.cos(th) * rz
    group.rotation.y = Math.atan2(-dz, dx)
    group.rotation.z = Math.sin(t * 0.25) * 0.02

    group.updateMatrixWorld()
    lampW.copy(lampLocal).applyMatrix4(group.matrixWorld)
    // Aim point: wanders over the lower third of the buildings near the blimp.
    aim.set(
      group.position.x * 0.5 + Math.sin(t * 0.31) * 34,
      7 + Math.sin(t * 0.47) * 5,
      group.position.z * 0.5 + Math.cos(t * 0.23) * 34,
    )
    dir.subVectors(aim, lampW)
    const dist = dir.length()
    dir.normalize()

    cone.position.copy(lampW)
    cone.quaternion.setFromUnitVectors(down, dir)
    cone.scale.setScalar(dist * 1.05)
    beamMat.uniforms.uTime.value = t

    spot.position.copy(lampW)
    target.position.copy(aim)
    target.updateMatrixWorld()

    navMat.emissiveIntensity = Math.sin(t * 3) > 0.7 ? 6 : 0.3
  }

  return { group, cone, spot, target, update }
}
