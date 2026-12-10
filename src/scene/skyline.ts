import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng, type DisposeBag } from './disposables'
import { ATLAS_COLS, ATLAS_ROWS } from './textures'
import { DISTRICTS, type DistrictId } from '../districts'

/**
 * Procedural Art Deco skyline.
 *
 * Every tower is a stack of axis-aligned boxes (stepped setbacks) plus a crown
 * made of low-segment cylinders/cones (octagons, 4-sided pyramids). No smooth
 * curves anywhere: all materials use flatShading.
 *
 * Draw-call budget: geometry is generated per tower, then merged with
 * mergeGeometries into one mesh per material (3 body tones + brass).
 * The whole generic city is about 5 draw calls.
 */

/** World size of one window bay. Tower dimensions snap to multiples of it so windows never get cut in half. */
export const CELL_W = 1.1
export const CELL_H = 1.5

const snapW = (v: number) => Math.max(2, Math.round(v / CELL_W)) * CELL_W
const snapH = (v: number) => Math.max(2, Math.round(v / CELL_H)) * CELL_H

/** Geometry lists waiting to be merged, one per material slot. */
export class Bucket {
  body: THREE.BufferGeometry[] = []
  brass: THREE.BufferGeometry[] = []
}

/**
 * Box with world-space window UVs. Side faces map onto the window atlas at a
 * constant density (1 bay = CELL_W × CELL_H). Top and bottom faces sample uv (0,0),
 * which is always plain wall in the atlas.
 */
function windowBox(out: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, uOff: number, vOff: number) {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(x, y + h / 2, z)
  const pos = g.getAttribute('position')
  const nor = g.getAttribute('normal')
  const uv = g.getAttribute('uv')
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.5) {
      uv.setXY(i, 0, 0)
      continue
    }
    const horiz = Math.abs(nor.getX(i)) > 0.5 ? pos.getZ(i) - z + d / 2 : pos.getX(i) - x + w / 2
    uv.setXY(i, (horiz / CELL_W + uOff) / ATLAS_COLS, (pos.getY(i) / CELL_H + vOff) / ATLAS_ROWS)
  }
  out.push(g)
}

/** Any primitive without windows: UVs collapsed to plain wall, then placed in world space. */
function solid(out: THREE.BufferGeometry[], g: THREE.BufferGeometry, x: number, y: number, z: number, rotY = 0) {
  const uv = g.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0, 0)
  if (rotY) g.rotateY(rotY)
  g.translate(x, y, z)
  out.push(g)
}

type Crown = 'flat' | 'ziggurat' | 'spire' | 'octa' | 'fins'

/** Crown on top of a tower whose last tier is w×d and ends at height y. */
function crown(b: Bucket, kind: Crown, x: number, y: number, z: number, w: number, d: number, r: () => number) {
  const m = Math.min(w, d)
  switch (kind) {
    case 'flat':
      solid(b.body, new THREE.BoxGeometry(w * 0.4, 1.4, d * 0.35), x + w * 0.15, y + 0.7, z)
      break
    case 'ziggurat': {
      let yy = y
      for (let k = 1; k <= 3; k++) {
        const s = 1 - k * 0.22
        solid(b.body, new THREE.BoxGeometry(w * s, 1.3, d * s), x, yy + 0.65, z)
        yy += 1.3
      }
      solid(b.brass, new THREE.BoxGeometry(w * 0.2, 0.5, d * 0.2), x, yy + 0.25, z)
      break
    }
    case 'spire': {
      solid(b.body, new THREE.CylinderGeometry(m * 0.33, m * 0.4, 3, 8), x, y + 1.5, z)
      const h = 6 + r() * 10
      solid(b.body, new THREE.ConeGeometry(m * 0.3, h, 4), x, y + 3 + h / 2, z, Math.PI / 4)
      solid(b.brass, new THREE.CylinderGeometry(0.04, 0.18, h * 0.6, 4), x, y + 3 + h + h * 0.3, z)
      break
    }
    case 'octa': {
      solid(b.body, new THREE.CylinderGeometry(m * 0.32, m * 0.44, 4, 8), x, y + 2, z)
      solid(b.brass, new THREE.CylinderGeometry(m * 0.34, m * 0.34, 0.4, 8), x, y + 4.2, z)
      solid(b.body, new THREE.ConeGeometry(m * 0.3, 6, 8), x, y + 7.4, z)
      solid(b.brass, new THREE.CylinderGeometry(0.03, 0.12, 4, 4), x, y + 12.4, z)
      break
    }
    case 'fins': {
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        solid(b.brass, new THREE.BoxGeometry(0.25, 7, 0.25), x + (sx * w) / 2, y + 2.5, z + (sz * d) / 2)
      }
      solid(b.body, new THREE.BoxGeometry(w * 0.55, 3, d * 0.55), x, y + 1.5, z)
      break
    }
  }
}

/**
 * One stepped tower. Tiers get narrower as they rise (Art Deco setback rule),
 * often with a brass band at each setback. Returns the top height and the
 * base tier's size (used to hang neon signs on facades).
 */
export function tower(b: Bucket, r: () => number, x: number, z: number, foot: number, height: number, crownKind: Crown, tiersHint?: number) {
  let w = snapW(foot * (0.85 + r() * 0.3))
  let d = snapW(foot * (0.85 + r() * 0.3))
  const tiers = tiersHint ?? (height < 24 ? 1 + (r() < 0.5 ? 1 : 0) : 2 + Math.floor(r() * 3))
  const uOff = Math.floor(r() * ATLAS_COLS)
  const vOff = Math.floor(r() * ATLAS_ROWS)
  let y = 0
  let remaining = height
  const base = { w, d, h: 0 }
  for (let t = 0; t < tiers; t++) {
    const last = t === tiers - 1
    const h = snapH(last ? remaining : remaining * (0.45 + r() * 0.2))
    windowBox(b.body, w, h, d, x, y, z, uOff, vOff)
    if (t === 0) base.h = h
    y += h
    remaining -= h
    if (last || remaining < CELL_H * 3) break
    if (r() < 0.75) solid(b.brass, new THREE.BoxGeometry(w + 0.3, 0.32, d + 0.3), x, y - 0.16, z)
    w = snapW(w * (0.66 + r() * 0.16))
    d = snapW(d * (0.66 + r() * 0.16))
  }
  crown(b, crownKind, x, y, z, w, d, r)
  return { top: y, base }
}

/** A generic city building, as seen by world.ts (neon signs, billboards). */
export interface Lot {
  x: number
  z: number
  top: number
  base: { w: number; d: number; h: number }
}

/** Merge a geometry list into one mesh and release the sources. */
function merged(bag: DisposeBag, list: THREE.BufferGeometry[], mat: THREE.Material) {
  if (!list.length) return null
  const g = bag.track(mergeGeometries(list, false)!)
  for (const src of list) src.dispose()
  g.computeBoundingSphere()
  return new THREE.Mesh(g, mat)
}

export interface CityMaterials {
  body: THREE.MeshStandardMaterial[] // slate-blue, charcoal, near-black
  brass: THREE.MeshStandardMaterial
}

/**
 * The generic city: a lot grid with taller towers near the centre, minus
 * clearings around each landmark, plus a far ring of low silhouettes for depth.
 * Lots are 10 units apart and footprints stay under ~8 units, which leaves a
 * street between every block for the traffic in world.ts.
 */
export function buildCity(bag: DisposeBag, mats: CityMaterials) {
  const r = rng(1931)
  const buckets = [new Bucket(), new Bucket(), new Bucket()]
  const brass: THREE.BufferGeometry[] = []
  const lots: Lot[] = []
  const clear = DISTRICTS.map((d) => ({ x: d.x, z: d.z, r: d.id === 'foundry' ? 24 : 20, h: d.height }))

  for (let i = -12; i <= 12; i++) {
    for (let j = -12; j <= 12; j++) {
      const x = i * 10
      const z = j * 10
      const dist = Math.hypot(x, z)
      if (dist > 122) continue
      if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue
      if (r() < 0.07) continue // plazas
      const core = Math.exp(-((dist / 62) ** 2))
      let h = 9 + core * 40 * (0.45 + r() * 0.85) + r() * 12
      if (r() < 0.05) h += 26 + r() * 20
      // Landmarks must dominate their district: cap neighbours near each one.
      for (const c of clear) {
        const dd = Math.hypot(x - c.x, z - c.z)
        if (dd < 48) h = Math.min(h, c.h * (0.35 + (dd / 48) * 0.35))
      }
      const tone = r() < 0.45 ? 0 : r() < 0.6 ? 1 : 2
      const crowns: Crown[] = h > 45 ? ['spire', 'octa', 'fins', 'ziggurat'] : h > 24 ? ['ziggurat', 'flat', 'fins'] : ['flat']
      const c = crowns[Math.floor(r() * crowns.length)]
      const b = buckets[tone]
      // Footprints top out at 5 bays (5.5 units), centred on the lot, so every
      // block keeps a 2.9-unit road and a sidewalk (see world.ts / makeStreetTexture).
      const lx = x
      const lz = z
      r()
      r()
      const t = tower(b, r, lx, lz, 3.6 + r() * 1.4, h, c)
      lots.push({ x: lx, z: lz, top: t.top, base: t.base })
      brass.push(...b.brass.splice(0))
    }
  }

  // Far ring: cheap 1–2 tier silhouettes that fade into the crimson haze.
  for (let k = 0; k < 260; k++) {
    const a = r() * Math.PI * 2
    const rad = 135 + r() * 200
    const x = Math.cos(a) * rad
    const z = Math.sin(a) * rad
    const h = 14 + r() * 50 * Math.exp(-((rad - 135) / 220))
    tower(buckets[2], r, x, z, 6 + r() * 6, h, r() < 0.2 ? 'spire' : 'flat', 1 + (r() < 0.5 ? 1 : 0))
    brass.push(...buckets[2].brass.splice(0))
  }

  const group = new THREE.Group()
  buckets.forEach((b, i) => {
    const m = merged(bag, b.body, mats.body[i])
    if (m) group.add(m)
  })
  const bm = merged(bag, brass, mats.brass)
  if (bm) group.add(bm)
  return { group, lots }
}

/* ------------------------------------------------------------------------- */
/* Landmarks                                                                  */
/* ------------------------------------------------------------------------- */

export interface Landmark {
  id: DistrictId
  group: THREE.Group
  /** invisible box used for picking with the raycaster */
  hit: THREE.Mesh
  /** world position of the beacon (top of the tower) */
  top: THREE.Vector3
  /** materials whose glow the scene animates for focus and highlights */
  glow: { body: THREE.MeshStandardMaterial; brass: THREE.MeshStandardMaterial; tag?: 'closed' | 'open' }[]
  /** optional spinning part (the Foundry gear) */
  spinner?: THREE.Object3D
}

function landmarkMesh(bag: DisposeBag, b: Bucket, mats: CityMaterials, group: THREE.Group, tag?: 'closed' | 'open') {
  const body = bag.track(mats.body[0].clone())
  const brass = bag.track(mats.brass.clone())
  const bm = merged(bag, b.body, body)
  const rm = merged(bag, b.brass, brass)
  if (bm) group.add(bm)
  if (rm) group.add(rm)
  return { body, brass, tag }
}

function hitBox(bag: DisposeBag, w: number, h: number, d: number, x: number, z: number, id: DistrictId) {
  const m = new THREE.Mesh(bag.track(new THREE.BoxGeometry(w, h, d)), bag.track(new THREE.MeshBasicMaterial({ visible: false })))
  m.position.set(x, h / 2, z)
  m.userData.district = id
  return m
}

export function buildLandmarks(bag: DisposeBag, mats: CityMaterials): Landmark[] {
  const r = rng(77)
  return DISTRICTS.map((dst) => {
    const group = new THREE.Group()
    const { x, z } = dst
    const glow: Landmark['glow'] = []
    let spinner: THREE.Object3D | undefined
    let top = new THREE.Vector3(x, dst.height, z)

    if (dst.id === 'concepts') {
      // THE OBSERVATORY. Two halves, so each can glow on its own:
      // VAULT (closed evals): a heavy stepped base, bounded and sealed with brass bands.
      const a = new Bucket()
      const sizes = [19.8, 16.5, 13.2, 9.9]
      let y = 0
      sizes.forEach((s, i) => {
        const h = snapH(i === 0 ? 21 : 12)
        windowBox(a.body, s, h, s, x, y, z, 3 + i, 11)
        y += h
        solid(a.brass, new THREE.BoxGeometry(s + 0.5, 0.6, s + 0.5), x, y - 0.3, z)
      })
      glow.push(landmarkMesh(bag, a, mats, group, 'closed'))
      // LENS (open evals): faceted dome and a telescope aimed at the open sky.
      const b = new Bucket()
      solid(b.body, new THREE.CylinderGeometry(4.6, 4.6, 4.5, 8), x, y + 2.25, z)
      solid(b.brass, new THREE.CylinderGeometry(4.9, 4.9, 0.45, 8), x, y + 4.6, z)
      // stepped, 8-sided dome: no smooth curves
      let dy = y + 4.8
      for (const [rad, h] of [[4.4, 1.6], [3.7, 1.4], [2.8, 1.2], [1.6, 1]] as const) {
        solid(b.body, new THREE.CylinderGeometry(rad * 0.88, rad, h, 8), x, dy + h / 2, z)
        dy += h
      }
      const tube = new THREE.CylinderGeometry(0.9, 1.25, 15, 8)
      tube.rotateX(-0.75) // tilt the barrel back toward the crimson horizon
      solid(b.brass, tube, x, dy + 3.5, z - 4.5)
      solid(b.brass, new THREE.CylinderGeometry(1.5, 1.5, 0.5, 8).rotateX(-0.75), x, dy - 1.2, z + 0.3)
      glow.push(landmarkMesh(bag, b, mats, group, 'open'))
      top = new THREE.Vector3(x, dst.height, z)
    }

    if (dst.id === 'lab') {
      // LAB EXCHANGE: broad tower, full-height brass corner fins, a fan crown.
      const b = new Bucket()
      const y = tower(b, r, x, z, 15.4, 70, 'flat', 4).top
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        solid(b.brass, new THREE.BoxGeometry(0.4, 40, 0.4), x + sx * 8.2, 20, z + sz * 8.2)
      }
      for (let k = -3; k <= 3; k++) {
        const fh = 10 - Math.abs(k) * 2.2
        solid(b.brass, new THREE.BoxGeometry(0.3, fh, 0.3), x + k * 1.1, y + 1.4 + fh / 2, z)
      }
      glow.push(landmarkMesh(bag, b, mats, group))
    }

    if (dst.id === 'workshop') {
      // DRAFTING HALL: a works hall with a sawtooth skylight roof, a stepped
      // drafting tower, and a brass gantry crane on top (things get built here).
      const b = new Bucket()
      windowBox(b.body, 24.2, 15, 17.6, x, 0, z, 2, 50)
      for (let k = 0; k < 5; k++) {
        // triangular prisms (3-sided cylinders) laid along X = sawtooth roof
        const prism = new THREE.CylinderGeometry(1.9, 1.9, 23, 3)
        prism.rotateZ(Math.PI / 2)
        solid(b.body, prism, x, 15.9, z - 7 + k * 3.5)
      }
      const t1 = snapH(18)
      windowBox(b.body, 11, t1, 11, x - 5, 15, z + 3, 7, 14)
      solid(b.brass, new THREE.BoxGeometry(11.5, 0.5, 11.5), x - 5, 15 + t1, z + 3)
      const t2 = snapH(12)
      windowBox(b.body, 7.7, t2, 7.7, x - 5, 15 + t1, z + 3, 4, 22)
      const roof = 15 + t1 + t2
      // gantry: two posts, a boom, a hook line
      for (const sz of [-3, 3]) solid(b.brass, new THREE.BoxGeometry(0.4, 7, 0.4), x - 7, roof + 3.5, z + 3 + sz)
      solid(b.brass, new THREE.BoxGeometry(16, 0.5, 0.6), x - 1, roof + 7, z + 3)
      solid(b.brass, new THREE.BoxGeometry(0.12, 6, 0.12), x + 6, roof + 4, z + 3)
      solid(b.brass, new THREE.BoxGeometry(1, 0.8, 1), x + 6, roof + 0.8, z + 3)
      glow.push(landmarkMesh(bag, b, mats, group))
    }

    if (dst.id === 'tribunal') {
      // HALL OF VERDICTS: wide podium with a brass colonnade, tower, pyramid crown.
      const b = new Bucket()
      windowBox(b.body, 24.2, 13.5, 17.6, x, 0, z, 5, 30)
      for (let k = 0; k < 9; k++) {
        solid(b.brass, new THREE.BoxGeometry(0.55, 11, 0.55), x - 10 + k * 2.5, 5.5, z + 9.6)
      }
      solid(b.body, new THREE.BoxGeometry(25.2, 1.2, 19.4), x, 13.5 + 0.6, z)
      const yy = 14.7
      windowBox(b.body, 11, snapH(40), 11, x, yy, z, 9, 2)
      const y2 = yy + snapH(40)
      solid(b.brass, new THREE.BoxGeometry(11.6, 0.5, 11.6), x, y2, z)
      solid(b.body, new THREE.ConeGeometry(7.8, 12, 4), x, y2 + 6, z, Math.PI / 4)
      solid(b.brass, new THREE.CylinderGeometry(0.06, 0.3, 6, 4), x, y2 + 15, z)
      glow.push(landmarkMesh(bag, b, mats, group))
    }

    if (dst.id === 'foundry') {
      // RATCHET WORKS: low works hall, two smokestacks, a brass ratchet gear on top.
      const b = new Bucket()
      windowBox(b.body, 26.4, 15, 19.8, x, 0, z, 1, 40)
      windowBox(b.body, 11, snapH(18), 11, x, 15, z, 6, 20)
      for (const sx of [-9, 9]) {
        solid(b.body, new THREE.CylinderGeometry(1.4, 1.9, 34, 8), sx + x, 17, z - 6)
        solid(b.brass, new THREE.CylinderGeometry(1.6, 1.6, 0.6, 8), sx + x, 33, z - 6)
      }
      glow.push(landmarkMesh(bag, b, mats, group))
      // gear: an extruded-looking 12-tooth ring built from boxes, spins slowly
      const gear = new Bucket()
      solid(gear.brass, new THREE.CylinderGeometry(5, 5, 1.2, 12), 0, 0, 0)
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2
        solid(gear.brass, new THREE.BoxGeometry(1.4, 1.2, 1.6), Math.cos(a) * 5.4, 0, Math.sin(a) * 5.4, -a)
      }
      const gm = merged(bag, gear.brass, glow[0].brass)!
      const pivot = new THREE.Group()
      pivot.position.set(x, 15 + snapH(18) + 3.5, z)
      pivot.rotation.x = Math.PI / 2 // stand the gear upright, facing the camera side
      pivot.add(gm)
      group.add(pivot)
      spinner = gm // spin around the gear's own axle
      top = new THREE.Vector3(x, dst.height, z)
    }

    const hit = hitBox(bag, 26, dst.height, 22, x, z, dst.id)
    group.add(hit)
    return { id: dst.id, group, hit, top, glow, spinner }
  })
}
