import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { DisposeBag } from './disposables'
import { rng } from './disposables'
import { ROAD_HALF } from './textures'
import type { Lot } from './skyline'
import { PLAZAS } from './world'

/**
 * Pedestrians: low-poly figures in long coats and fedoras, most under an
 * umbrella, walking laps of the sidewalk around their block. A few loiter
 * under awnings and lamps. Two InstancedMeshes (figures, umbrella canopies),
 * moved on the CPU each frame; a few hundred matrices is cheap.
 *
 * Scale: one window row is 1.5 units (~3.5 m), so a person is ~0.75 units tall.
 */

const KERB = 0.14 // sidewalk height (matches world.ts)
const BLOCK_HALF = 5 - ROAD_HALF // sidewalk slab half-size

interface Walker {
  cx: number // block centre
  cz: number
  a: number // half-size of this walker's square loop
  u: number // distance travelled round the loop
  speed: number // units/s (0 = standing)
  dir: 1 | -1
  phase: number // gait offset
  umbrella: boolean
  facing: number // heading for standers
}

/** A figure facing +X: legs, long coat, shoulders, head, fedora, umbrella shaft in the right hand. */
function figureGeometry() {
  const parts: THREE.BufferGeometry[] = []
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z))
  box(0.09, 0.22, 0.07, 0, 0.11, 0.06) // legs
  box(0.09, 0.22, 0.07, 0, 0.11, -0.06)
  // coat: slightly flared box from knee to shoulder
  const coat = new THREE.CylinderGeometry(0.11, 0.15, 0.36, 4, 1).rotateY(Math.PI / 4).scale(0.9, 1, 1.25).translate(0, 0.38, 0)
  parts.push(coat)
  box(0.16, 0.06, 0.3, 0, 0.58, 0) // shoulders
  box(0.1, 0.1, 0.1, 0, 0.66, 0) // head
  parts.push(new THREE.CylinderGeometry(0.11, 0.11, 0.015, 8).translate(0, 0.705, 0)) // hat brim
  parts.push(new THREE.CylinderGeometry(0.055, 0.065, 0.06, 6).translate(0, 0.74, 0)) // hat crown
  box(0.05, 0.2, 0.05, 0.06, 0.46, 0.15) // forearm, raised to hold the umbrella
  box(0.015, 0.5, 0.015, 0.06, 0.78, 0.15) // umbrella shaft
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()), false)!
  parts.forEach((p) => p.dispose())
  return g
}

/** Open umbrella canopy: a shallow 8-panel cone over the shaft, with a ferrule tip. */
function canopyGeometry() {
  const cone = new THREE.ConeGeometry(0.44, 0.22, 8, 1, true).translate(0.06, 0.98, 0.15)
  const tip = new THREE.CylinderGeometry(0.01, 0.01, 0.07, 4).translate(0.06, 1.12, 0.15)
  const g = mergeGeometries([cone.toNonIndexed(), tip.toNonIndexed()], false)!
  cone.dispose()
  tip.dispose()
  return g
}

export function buildPeople(bag: DisposeBag, lots: Lot[]) {
  const group = new THREE.Group()
  const r = rng(1949)

  // Only blocks that have a sidewalk slab (world.ts skips those touching a plaza).
  const blocks = lots.filter((l) => Math.hypot(l.x, l.z) < 112 && !PLAZAS.some((p) => Math.hypot(l.x - p.x, l.z - p.z) < p.r + 5))
  const walkers: Walker[] = []
  for (const b of blocks) {
    const n = r() < 0.35 ? 0 : 1 + Math.floor(r() * 3)
    // walk between the building face and the kerb
    const inner = Math.max(b.base.w, b.base.d) / 2 + 0.28
    for (let i = 0; i < n; i++) {
      const a = Math.min(BLOCK_HALF - 0.2, inner + r() * Math.max(0, BLOCK_HALF - 0.2 - inner))
      const standing = r() < 0.12
      walkers.push({
        cx: b.x,
        cz: b.z,
        a,
        u: r() * 8 * a,
        speed: standing ? 0 : 0.55 + r() * 0.45,
        dir: r() < 0.5 ? 1 : -1,
        phase: r() * 10,
        umbrella: r() < 0.8,
        facing: r() * Math.PI * 2,
      })
    }
  }

  const figMat = bag.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7, metalness: 0.1, flatShading: true }))
  const canMat = bag.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.22, metalness: 0.35, envMapIntensity: 1.6, flatShading: true, side: THREE.DoubleSide })) // wet sheen
  const figures = new THREE.InstancedMesh(bag.track(figureGeometry()), figMat, walkers.length)
  const canopies = new THREE.InstancedMesh(bag.track(canopyGeometry()), canMat, walkers.length)
  // coats: near-black, charcoal, a dark trench tan; umbrellas mostly black, one in ~8 noir red
  const coats = ['#0c0c0e', '#141416', '#1c1a18', '#2a2218', '#0c0c0e'].map((h) => new THREE.Color(h))
  const brollies = ['#0a0a0c', '#0a0a0c', '#121418', '#0a0a0c', '#16120e', '#0a0a0c', '#0a0a0c', '#8a0c14'].map((h) => new THREE.Color(h))
  walkers.forEach((_, i) => {
    figures.setColorAt(i, coats[Math.floor(r() * coats.length)])
    canopies.setColorAt(i, brollies[Math.floor(r() * brollies.length)])
  })
  for (const m of [figures, canopies]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    m.frustumCulled = false // instances span the whole city
    group.add(m)
  }

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const pos = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
  let umbrellasOpen = true

  /** Point and heading at distance u round a square loop of half-size a (counter-clockwise). */
  const onLoop = (a: number, u: number) => {
    const side = 2 * a
    const per = 4 * side
    const s = ((u % per) + per) % per
    const k = Math.floor(s / side)
    const f = s - k * side - a // −a..a along the current side
    switch (k) {
      case 0:
        return { x: f, z: a, h: 0 } // along +X on the +Z side
      case 1:
        return { x: a, z: -f, h: Math.PI / 2 } // along −Z on the +X side
      case 2:
        return { x: -f, z: -a, h: Math.PI }
      default:
        return { x: -a, z: f, h: -Math.PI / 2 }
    }
  }

  function update(t: number, dt: number) {
    walkers.forEach((w, i) => {
      w.u += w.dir * w.speed * dt
      const p = onLoop(w.a, w.u)
      let heading = w.speed > 0 ? p.h + (w.dir < 0 ? Math.PI : 0) : w.facing
      // gait: a small bob and sway while walking; standers shift their weight now and then
      const g = t * 6.5 + w.phase
      const bob = w.speed > 0 ? Math.abs(Math.sin(g)) * 0.025 : 0
      heading += w.speed > 0 ? Math.sin(g) * 0.04 : Math.sin(t * 0.3 + w.phase) * 0.3
      pos.set(w.cx + p.x, KERB + bob, w.cz + p.z)
      m4.compose(pos, q.setFromAxisAngle(up, heading), one)
      figures.setMatrixAt(i, m4)
      canopies.setMatrixAt(i, w.umbrella && umbrellasOpen ? m4 : hidden)
    })
    figures.instanceMatrix.needsUpdate = true
    canopies.instanceMatrix.needsUpdate = true
  }

  /** Umbrellas open in the rain and close (canopies hidden) when it stops. */
  function setRain(on: boolean) {
    umbrellasOpen = on
  }

  update(0, 0)
  return { group, update, setRain, glossy: [canMat], count: walkers.length }
}
