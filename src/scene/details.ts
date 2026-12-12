import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { DisposeBag } from './disposables'
import { rng } from './disposables'
import { ROAD_HALF } from './textures'
import type { Lot } from './skyline'
import { inPlaza } from './world'

/**
 * Small street furniture that makes the blocks feel inhabited: iron fire
 * escapes, wooden rooftop water towers, storefront awnings over lit windows,
 * and manholes breathing steam. Each kind is one or two InstancedMeshes; the
 * steam is a single Points cloud animated in its vertex shader.
 *
 * It uses its own seed, so adding or tuning details never reshuffles the
 * traffic, lamps or neon placed by world.ts.
 */

const KERB = 0.14 // sidewalk height (matches world.ts)
const FLOOR = 3 // fire-escape landing spacing: two window rows

/** Merge parts, then free them. */
function merge(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!
  parts.forEach((p) => p.dispose())
  return g
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, rotZ = 0) => {
  const g = new THREE.BoxGeometry(w, h, d)
  if (rotZ) g.rotateZ(rotZ)
  return g.translate(x, y, z)
}

/**
 * One fire-escape storey in facade space (wall in the XY plane, +Z out to the
 * street): a grated landing, railings, and a stair dropping to the landing
 * below. Mirroring X on alternate floors makes the familiar zig-zag.
 */
function fireEscapeModule() {
  const W = 2.4
  const D = 0.85
  const run = W - 0.7
  const len = Math.hypot(run, FLOOR)
  const parts = [
    box(W, 0.06, D, 0, 0, D / 2), // landing
    box(W, 0.05, 0.05, 0, 0.55, D), // top rail
    box(W, 0.03, 0.03, 0, 0.28, D), // mid rail
    box(0.05, 0.05, D, -W / 2, 0.55, D / 2), // end rails
    box(0.05, 0.05, D, W / 2, 0.55, D / 2),
    box(0.05, 0.55, 0.05, -W / 2, 0.28, D), // corner posts
    box(0.05, 0.55, 0.05, W / 2, 0.28, D),
    box(len, 0.05, 0.42, 0, -FLOOR / 2, D * 0.45, -Math.atan2(FLOOR, run)), // stair
    box(len, 0.04, 0.04, 0, -FLOOR / 2 + 0.5, D * 0.45 + 0.22, -Math.atan2(FLOOR, run)), // stair rail
  ]
  return merge(parts)
}

/** Rooftop water tank on a trestle: [timber tank + conical cap, iron legs]. */
function waterTowerGeometry() {
  const tank = new THREE.CylinderGeometry(0.95, 1.0, 1.7, 8).translate(0, 2.45, 0)
  const cap = new THREE.ConeGeometry(1.12, 0.8, 8).translate(0, 3.7, 0)
  const legs: THREE.BufferGeometry[] = []
  for (const [x, z] of [[0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]] as const) legs.push(box(0.09, 1.6, 0.09, x, 0.8, z))
  legs.push(box(1.3, 0.06, 0.06, 0, 0.9, 0.6), box(1.3, 0.06, 0.06, 0, 0.9, -0.6))
  legs.push(box(0.06, 0.06, 1.3, 0.6, 0.9, 0), box(0.06, 0.06, 1.3, -0.6, 0.9, 0))
  // iron hoops round the staves
  for (const y of [1.95, 2.45, 2.95]) legs.push(new THREE.CylinderGeometry(1.0, 1.0, 0.06, 8).translate(0, y, 0))
  return { wood: merge([tank, cap]), iron: merge(legs) }
}

/** Facade frame: position on a lot face and a Y rotation that turns local +Z outward. */
function facade(lot: Lot, face: number) {
  const { w, d } = lot.base
  switch (face) {
    case 0:
      return { x: lot.x + w / 2, z: lot.z, rot: Math.PI / 2, span: d }
    case 1:
      return { x: lot.x - w / 2, z: lot.z, rot: -Math.PI / 2, span: d }
    case 2:
      return { x: lot.x, z: lot.z + d / 2, rot: 0, span: w }
    default:
      return { x: lot.x, z: lot.z - d / 2, rot: Math.PI, span: w }
  }
}

export function buildDetails(bag: DisposeBag, lots: Lot[]) {
  const group = new THREE.Group()
  const r = rng(2024)
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const pos = new THREE.Vector3()
  const scl = new THREE.Vector3()
  const place = (x: number, y: number, z: number, rot: number, sx = 1, sy = 1, sz = 1) =>
    m4.compose(pos.set(x, y, z), q.setFromAxisAngle(up, rot), scl.set(sx, sy, sz))

  const city = lots.filter((l) => Math.hypot(l.x, l.z) < 118 && !inPlaza(l.x, l.z))
  // Each lot face gets at most one feature, so escapes, awnings and signs don't stack.
  const taken = new Set<string>()
  const claim = (lot: Lot, face: number) => {
    const k = `${lot.x},${lot.z},${face}`
    if (taken.has(k)) return false
    taken.add(k)
    return true
  }

  /* ------------------------------------------------------------ fire escapes */
  const escapes: THREE.Matrix4[] = []
  for (const lot of city) {
    if (lot.base.h < 10 || r() > 0.42) continue
    const face = Math.floor(r() * 4)
    const f = facade(lot, face)
    if (f.span < 3.2 || !claim(lot, face)) continue
    const top = lot.base.h - 1.2
    let k = 0
    for (let y = 4.5; y <= top; y += FLOOR, k++) {
      escapes.push(place(f.x, y, f.z, f.rot, k % 2 ? -1 : 1).clone())
    }
  }
  const ironMat = bag.track(new THREE.MeshStandardMaterial({ color: '#1a1816', metalness: 0.7, roughness: 0.55, side: THREE.DoubleSide }))
  const escGeo = bag.track(fireEscapeModule())
  const escMesh = new THREE.InstancedMesh(escGeo, ironMat, Math.max(1, escapes.length))
  escMesh.count = escapes.length
  escapes.forEach((m, i) => escMesh.setMatrixAt(i, m))
  group.add(escMesh)

  /* ------------------------------------------------------------ water towers */
  // Only on low, flat-roofed buildings (towers under 24 units always get a flat crown).
  const towers: THREE.Matrix4[] = []
  for (const lot of city) {
    if (lot.top >= 24 || r() > 0.38) continue
    const inset = Math.min(lot.base.w, lot.base.d) * 0.18
    const x = lot.x + (r() < 0.5 ? -1 : 1) * inset * r()
    const z = lot.z + (r() < 0.5 ? -1 : 1) * inset * r()
    const s = 0.8 + r() * 0.35
    towers.push(place(x, lot.top, z, r() * Math.PI, s, s, s).clone())
  }
  const wt = waterTowerGeometry()
  const woodMat = bag.track(new THREE.MeshStandardMaterial({ color: '#6a4a30', roughness: 0.8, metalness: 0.05, flatShading: true }))
  const wtWood = new THREE.InstancedMesh(bag.track(wt.wood), woodMat, Math.max(1, towers.length))
  const wtIron = new THREE.InstancedMesh(bag.track(wt.iron), ironMat, Math.max(1, towers.length))
  for (const mesh of [wtWood, wtIron]) {
    mesh.count = towers.length
    towers.forEach((m, i) => mesh.setMatrixAt(i, m))
    group.add(mesh)
  }

  /* ---------------------------------------------------- awnings + storefronts */
  // A sloped canvas awning over a warm shop window, on the street side of the
  // ground floor. Colours: oxblood, bottle green, navy, mustard, black.
  const awnings: { m: THREE.Matrix4; shop: THREE.Matrix4; col: THREE.Color; glow: THREE.Color }[] = []
  const canvasCols = ['#8a1c22', '#1c5236', '#263460', '#9a6c1c', '#2a2a2e', '#8a1c22'].map((h) => new THREE.Color(h))
  // just above the bloom threshold, so windows glow without flaring
  const glows = [new THREE.Color(1.05, 0.74, 0.4), new THREE.Color(0.95, 0.6, 0.3), new THREE.Color(0.62, 0.82, 0.76), new THREE.Color(1.0, 0.5, 0.36)]
  for (const lot of city) {
    if (r() > 0.55) continue
    const face = Math.floor(r() * 4)
    const f = facade(lot, face)
    if (!claim(lot, face)) continue
    const width = Math.min(f.span * 0.8, 4.2)
    awnings.push({
      // unit-size geometry scaled per instance; tilted down toward the street
      m: place(f.x, 2.55, f.z, f.rot, width, 1, 1).clone(),
      shop: place(f.x, KERB + 1.05, f.z, f.rot, width * 0.86, 1, 1).clone(),
      col: canvasCols[Math.floor(r() * canvasCols.length)],
      glow: glows[Math.floor(r() * glows.length)],
    })
  }
  const awnGeo = bag.track(
    merge([
      box(1, 0.06, 1.05, 0, 0, 0.5).rotateX(0.38).translate(0, 0, 0.02), // sloped canvas
      box(1, 0.28, 0.04, 0, -0.32, 0.98), // valance hanging at the front edge
    ]),
  )
  const awnMat = bag.track(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, flatShading: true }))
  const awnMesh = new THREE.InstancedMesh(awnGeo, awnMat, Math.max(1, awnings.length))
  // shop window: a glowing pane behind dark mullions (a door and three lights)
  const shopGeo = bag.track(new THREE.PlaneGeometry(1, 1.6).translate(0, 0, 0.03))
  const frameGeo = bag.track(
    merge([
      box(1.04, 0.08, 0.05, 0, 0.8, 0.05),
      box(1.04, 0.08, 0.05, 0, -0.8, 0.05),
      box(1.04, 0.04, 0.05, 0, 0.3, 0.05),
      ...[-0.5, -0.18, 0.12, 0.5].map((x) => box(0.05, 1.6, 0.05, x, 0, 0.05)),
    ]),
  )
  const shopMat = bag.track(new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }))
  const shopMesh = new THREE.InstancedMesh(shopGeo, shopMat, Math.max(1, awnings.length))
  const frameMesh = new THREE.InstancedMesh(frameGeo, ironMat, Math.max(1, awnings.length))
  awnMesh.count = shopMesh.count = frameMesh.count = awnings.length
  awnings.forEach((a, i) => {
    awnMesh.setMatrixAt(i, a.m)
    awnMesh.setColorAt(i, a.col)
    shopMesh.setMatrixAt(i, a.shop)
    shopMesh.setColorAt(i, a.glow)
    frameMesh.setMatrixAt(i, a.shop)
  })
  group.add(awnMesh, shopMesh, frameMesh)

  /* ------------------------------------------------------- manholes + steam */
  // Vents sit on road centre lines, mid-block, away from crossings and plazas.
  const vents: THREE.Vector3[] = []
  for (let tries = 0; vents.length < 26 && tries < 400; tries++) {
    const road = 5 + 10 * (Math.floor(r() * 22) - 11)
    const along = 10 * (Math.floor(r() * 22) - 11) + (r() - 0.5) * 3
    const alongX = r() < 0.5
    const x = alongX ? along : road
    const z = alongX ? road : along
    if (x * x + z * z > 105 * 105 || inPlaza(x, z)) continue
    if (vents.some((v) => v.distanceToSquared(new THREE.Vector3(x, 0, z)) < 400)) continue
    vents.push(new THREE.Vector3(x + (alongX ? 0 : (r() - 0.5) * ROAD_HALF), 0, z + (alongX ? (r() - 0.5) * ROAD_HALF : 0)))
  }
  const holeGeo = bag.track(new THREE.CircleGeometry(0.42, 10).rotateX(-Math.PI / 2).translate(0, 0.025, 0))
  const holeMat = bag.track(new THREE.MeshStandardMaterial({ color: '#2a2621', metalness: 0.8, roughness: 0.5, emissive: '#ff7a30', emissiveIntensity: 0.08 }))
  const holes = new THREE.InstancedMesh(holeGeo, holeMat, vents.length)
  vents.forEach((v, i) => holes.setMatrixAt(i, place(v.x, 0, v.z, r() * Math.PI)))
  group.add(holes)

  const PER = 18 // puffs per vent
  const n = vents.length * PER
  const pArr = new Float32Array(n * 3)
  const seed = new Float32Array(n)
  vents.forEach((v, i) => {
    for (let k = 0; k < PER; k++) {
      pArr.set([v.x, 0, v.z], (i * PER + k) * 3)
      seed[i * PER + k] = (k + r()) / PER
    }
  })
  const steamGeo = bag.track(new THREE.BufferGeometry())
  steamGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3))
  steamGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
  const steamMat = bag.track(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 500 } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        uniform float uScale;
        varying float vAlpha;
        void main() {
          // each puff loops: rises ~7 units, swells, leans downwind, fades
          float life = fract(uTime * 0.16 + aSeed);
          float wob = sin(aSeed * 91.0 + uTime * 0.9) * 0.35;
          vec3 p = position + vec3(life * 1.6 + wob, 0.2 + life * 7.0, sin(aSeed * 37.0) * 0.5 * life);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float size = 0.9 + life * 3.6;
          gl_PointSize = size * uScale / -mv.z;
          vAlpha = smoothstep(0.0, 0.12, life) * (1.0 - life) * 0.34;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.0, length(d)) * vAlpha;
          // lit from below by sodium lamps: warm at the root of each puff
          gl_FragColor = vec4(vec3(0.86, 0.74, 0.66), a);
        }`,
      transparent: true,
      depthWrite: false,
    }),
  )
  const steam = new THREE.Points(steamGeo, steamMat)
  steam.frustumCulled = false
  steam.renderOrder = 2 // over the ground mist
  group.add(steam)

  for (const m of [escMesh, wtWood, wtIron, awnMesh, shopMesh, frameMesh, holes]) m.computeBoundingSphere()

  /**
   * @param viewportH drawing-buffer height in px, so puffs keep their world size
   */
  function update(t: number, camera: THREE.PerspectiveCamera, viewportH: number) {
    steamMat.uniforms.uTime.value = t
    steamMat.uniforms.uScale.value = viewportH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))
  }

  return {
    group,
    update,
    counts: { escapeFloors: escapes.length, waterTowers: towers.length, awnings: awnings.length, steamVents: vents.length },
  }
}
