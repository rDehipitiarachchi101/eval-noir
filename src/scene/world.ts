import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { DisposeBag } from './disposables'
import { rng } from './disposables'
import { makeRadialTexture, makePavingTexture, makePlazaTexture, ROAD_HALF } from './textures'
import type { Lot } from './skyline'
import { DISTRICTS } from '../districts'

/**
 * Street life for the noir city: traffic, police cruisers, Deco street lamps,
 * neon blade signs, and rain. Everything that repeats is an InstancedMesh, so
 * the whole layer costs a handful of draw calls.
 *
 * Street layout (see makeStreetTexture and buildCity): building lots sit on
 * multiples of 10, so roads run along x = 5 + 10k and z = 5 + 10k.
 */

const ROAD_R = 112 // traffic stays inside the dense city disc
const LANE = 0.7 // offset of each lane from the road centre line (asphalt is ±ROAD_HALF)
const KERB = 0.14 // sidewalk slab height
const PLAZA_Y = 0.18 // landmark plaza height
const CAR = { len: 1.9, wid: 0.82 }

/** Landmark plazas: raised Deco squares where the lot grid was cleared. Traffic stops at the kerb. */
export const PLAZAS = DISTRICTS.map((d) => ({ x: d.x, z: d.z, r: (d.id === 'foundry' ? 24 : 20) - 1.5 }))
export const inPlaza = (x: number, z: number) => PLAZAS.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r)

interface Car {
  axis: 'x' | 'z' // the axis the car drives along
  c: number // fixed coordinate on the other axis (lane centre)
  dir: 1 | -1
  s: number // position along the axis
  speed: number
  half: number // the lane runs from -half to +half
  police: number // -1 for civilians, else index into the light-bar arrays
}

/** Low-poly 1930s sedan: long hood, set-back cabin, rounded-ish fenders. Faces +X. */
function sedanGeometry() {
  const parts: THREE.BufferGeometry[] = []
  const box = (w: number, h: number, d: number, x: number, y: number, z = 0) => {
    const g = new THREE.BoxGeometry(w, h, d)
    g.translate(x, y, z)
    parts.push(g)
  }
  box(CAR.len, 0.3, CAR.wid, 0, 0.3) // chassis
  box(0.8, 0.12, CAR.wid * 0.92, 0.42, 0.5) // hood
  box(0.78, 0.36, CAR.wid * 0.86, -0.22, 0.63) // cabin
  box(0.3, 0.2, CAR.wid * 0.8, -0.74, 0.52) // trunk hump
  // fenders: four squat octagonal drums
  for (const [x, z] of [[0.6, 1], [0.6, -1], [-0.58, 1], [-0.58, -1]] as const) {
    const f = new THREE.CylinderGeometry(0.2, 0.2, 0.16, 8)
    f.rotateX(Math.PI / 2)
    f.translate(x, 0.2, z * (CAR.wid / 2 - 0.02))
    parts.push(f)
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()), false)!
  parts.forEach((p) => p.dispose())
  return g
}

/** Head- and taillights as one geometry with HDR vertex colours, so bloom catches them. */
function lightsGeometry() {
  const parts: THREE.BufferGeometry[] = []
  const lamp = (x: number, z: number, rgb: [number, number, number], w = 0.06) => {
    const g = new THREE.BoxGeometry(w, 0.1, 0.16).toNonIndexed()
    g.translate(x, 0.42, z)
    const n = g.attributes.position.count
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) col.set(rgb, i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    parts.push(g)
  }
  const head: [number, number, number] = [6, 5, 3.6]
  const tail: [number, number, number] = [4, 0.25, 0.15]
  for (const s of [1, -1]) {
    lamp(CAR.len / 2 + 0.01, s * 0.26, head)
    lamp(-CAR.len / 2 - 0.01, s * 0.3, tail)
  }
  const g = mergeGeometries(parts, false)!
  parts.forEach((p) => p.dispose())
  return g
}

/** Tall vertical neon text for blade signs, one canvas per word. */
function neonTexture(bag: DisposeBag, word: string, color: string) {
  const W = 96 // matches the 1.25 x (0.85 per letter) panel aspect
  const H = 64 * word.length + 32
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  g.clearRect(0, 0, W, H)
  g.font = '700 48px "Limelight", "IBM Plex Sans", serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  // tube glow first (blurred), then the bright core
  for (const [blur, alpha, col] of [[18, 0.9, color], [4, 1, color], [0, 0.85, '#ffe2d6']] as const) {
    g.shadowColor = color
    g.shadowBlur = blur
    g.globalAlpha = alpha
    g.fillStyle = col
    ;[...word].forEach((ch, i) => g.fillText(ch, W / 2, 48 + i * 64))
  }
  // border tube
  g.globalAlpha = 1
  g.shadowBlur = 10
  g.strokeStyle = color
  g.lineWidth = 3
  g.strokeRect(5, 5, W - 10, H - 10)
  const t = bag.track(new THREE.CanvasTexture(c))
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** Eval-flavoured signage: the city's businesses all moonlight as eval jargon. */
const SIGNS: [string, string][] = [
  ['HOTEL', '#ff3b5c'],
  ['RUBRIC', '#46d6ff'],
  ['BAR', '#ffb347'],
  ['OPEN', '#ff3b5c'],
  ['KAPPA', '#c86bff'],
  ['GOLDEN', '#ffcf5a'],
  ['TRACES', '#46d6ff'],
  ['JUDGE', '#ff6a3b'],
  ['DINER', '#ff3b5c'],
  ['ORACLE', '#7dffb0'],
  ['RECALL', '#ffb347'],
  ['NOIR', '#ff3b5c'],
]

export interface WorldOptions {
  rainDrops: number
}

/**
 * Build the street layer. Returns the group to add to the scene, the police
 * point lights (also in the group), and update/setRain hooks.
 */
export function buildWorld(bag: DisposeBag, lots: Lot[], opts: WorldOptions) {
  const group = new THREE.Group()
  const r = rng(1947)
  const glowTex = makeRadialTexture(bag, 'rgba(255,214,150,1)', 'rgba(255,170,90,0)')
  const dummy = new THREE.Object3D()

  /* ---------------------------------------------------------------- traffic */
  const cars: Car[] = []
  const policeCount = 3
  for (const axis of ['x', 'z'] as const) {
    for (let k = -11; k <= 10; k++) {
      const road = 5 + 10 * k
      const half = Math.sqrt(Math.max(0, ROAD_R * ROAD_R - road * road))
      if (half < 30) continue
      for (const dir of [1, -1] as const) {
        // one speed per lane so cars on it never overlap; 0–2 cars per lane
        const n = r() < 0.25 ? 0 : r() < 0.6 ? 1 : 2
        const speed = 5 + r() * 6
        const phase = r()
        for (let i = 0; i < n; i++) {
          cars.push({ axis, c: road + dir * LANE, dir, s: -half + ((phase + i / n) % 1) * 2 * half, speed, half, police: -1 })
        }
      }
    }
  }
  // a few cruisers, a little faster than traffic
  const lanes = cars.filter((_, i) => i % 11 === 3).slice(0, policeCount)
  lanes.forEach((c, i) => {
    cars.push({ ...c, s: -c.s, speed: c.speed + 4, police: i })
  })

  // two cruisers parked outside the Hall of Verdicts, light bars turning
  const hall = DISTRICTS.find((d) => d.id === 'tribunal')!
  const parked = [
    { x: hall.x - 7, z: hall.z + 14.2, rot: 0.5 },
    { x: hall.x + 6.5, z: hall.z + 13.6, rot: Math.PI - 0.35 },
  ]

  const bodyGeo = bag.track(sedanGeometry())
  const lightGeo = bag.track(lightsGeometry())
  const total = cars.length + parked.length
  const bodyMat = bag.track(
    new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.75, roughness: 0.28, envMapIntensity: 1.3, flatShading: true }),
  )
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, total)
  const lightMat = bag.track(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }))
  const lights = new THREE.InstancedMesh(lightGeo, lightMat, total)
  // light pools thrown on the road ahead of each car
  const poolGeo = bag.track(new THREE.PlaneGeometry(4.2, 2.6))
  poolGeo.rotateX(-Math.PI / 2)
  poolGeo.translate(CAR.len / 2 + 2, 0.06, 0)
  const poolMat = bag.track(
    new THREE.MeshBasicMaterial({ map: glowTex, color: '#ffd9a0', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
  )
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, cars.length)

  // paint: black, oxblood, bottle green, gunmetal; police are black with a white roof band below
  const paints = ['#0b0b0e', '#0b0b0e', '#3a0d10', '#0f2219', '#262a31', '#1a1410'].map((h) => new THREE.Color(h))
  const policePaint = new THREE.Color('#101218')
  for (let i = 0; i < total; i++) {
    const isPolice = i >= cars.length || cars[i].police >= 0
    bodies.setColorAt(i, isPolice ? policePaint : paints[Math.floor(r() * paints.length)])
  }
  for (const m of [bodies, lights, pools]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    m.frustumCulled = false // instances move across the whole city
    group.add(m)
  }

  // police light bars: a red and a blue block per cruiser, plus a point light that alternates
  const allPolice = policeCount + parked.length
  const barGeo = bag.track(new THREE.BoxGeometry(0.12, 0.1, 0.22))
  const redMat = bag.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.2, 0.15), toneMapped: false }))
  const blueMat = bag.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.6, 6), toneMapped: false }))
  const redBars = new THREE.InstancedMesh(barGeo, redMat, allPolice)
  const blueBars = new THREE.InstancedMesh(barGeo, blueMat, allPolice)
  const flareMat = bag.track(new THREE.SpriteMaterial({ map: glowTex, color: '#ff2a2a', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
  const flareMatB = bag.track(new THREE.SpriteMaterial({ map: glowTex, color: '#3a6bff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
  const flares: { red: THREE.Sprite; blue: THREE.Sprite; light: THREE.PointLight }[] = []
  for (let i = 0; i < allPolice; i++) {
    const red = new THREE.Sprite(flareMat)
    const blue = new THREE.Sprite(flareMatB)
    const light = new THREE.PointLight('#ff2020', 0, 22, 1.6)
    group.add(red, blue, light)
    flares.push({ red, blue, light })
  }
  for (const m of [redBars, blueBars]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    m.frustumCulled = false
    group.add(m)
  }

  /* ------------------------------------------------- sidewalks and plazas */
  // One raised flagstone slab per city block, inset to the kerb line, so the
  // roads between them read as real streets with a step up to the pavement.
  const blockSize = 10 - 2 * ROAD_HALF
  const slabGeo = bag.track(new THREE.BoxGeometry(blockSize, KERB, blockSize).translate(0, KERB / 2, 0))
  const paving = makePavingTexture(bag)
  const slabMat = bag.track(new THREE.MeshStandardMaterial({ map: paving, roughness: 0.7, metalness: 0.1, envMapIntensity: 0.5 }))
  const blocks: THREE.Vector2[] = []
  for (let i = -13; i <= 13; i++) {
    for (let j = -13; j <= 13; j++) {
      const x = i * 10
      const z = j * 10
      // the plaza covers any block it touches, so skip those
      if (x * x + z * z > 130 * 130 || PLAZAS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 5)) continue
      blocks.push(new THREE.Vector2(x, z))
    }
  }
  const blockKeys = new Set(blocks.map((b) => `${b.x / 10},${b.y / 10}`))
  const slabs = new THREE.InstancedMesh(slabGeo, slabMat, blocks.length)
  blocks.forEach((b, i) => {
    dummy.position.set(b.x, 0, b.y)
    dummy.updateMatrix()
    slabs.setMatrixAt(i, dummy.matrix)
  })
  group.add(slabs)

  const plazaTex = makePlazaTexture(bag)
  const plazaMat = bag.track(
    new THREE.MeshStandardMaterial({ map: plazaTex.map, emissive: '#ffffff', emissiveMap: plazaTex.emissiveMap, emissiveIntensity: 0.8, roughness: 0.35, metalness: 0.4 }),
  )
  const kerbMat = bag.track(new THREE.MeshStandardMaterial({ color: '#4a4640', roughness: 0.6, flatShading: true }))
  for (const p of PLAZAS) {
    // octagonal stone square with a pale kerb ring; top face carries the Deco paving
    const top = new THREE.Mesh(bag.track(new THREE.CircleGeometry(p.r, 8).rotateX(-Math.PI / 2).rotateY(Math.PI / 8)), plazaMat)
    top.position.set(p.x, PLAZA_Y, p.z)
    const kerb = new THREE.Mesh(bag.track(new THREE.CylinderGeometry(p.r, p.r + 0.15, PLAZA_Y, 8, 1, true).rotateY(Math.PI / 8)), kerbMat)
    kerb.position.set(p.x, PLAZA_Y / 2, p.z)
    group.add(top, kerb)
  }

  /* ---------------------------------------------------------- street lamps */
  // Deco lamp posts on alternate corners: a thin post and a stepped lantern.
  const lampPos: THREE.Vector2[] = []
  for (let i = -11; i <= 10; i++) {
    for (let j = -11; j <= 10; j++) {
      const x = 5 + 10 * i
      const z = 5 + 10 * j
      if (x * x + z * z > ROAD_R * ROAD_R || (i + j) % 2 !== 0) continue
      const px = x + 1.75
      const pz = z + 1.75
      // only on blocks that have a sidewalk slab (the lamp stands on its corner)
      if (!blockKeys.has(`${Math.round(px / 10)},${Math.round(pz / 10)}`)) continue
      lampPos.push(new THREE.Vector2(px, pz))
    }
  }
  const postParts = [new THREE.CylinderGeometry(0.06, 0.1, 3.2, 6).translate(0, 1.6, 0), new THREE.BoxGeometry(0.34, 0.1, 0.34).translate(0, 3.25, 0)]
  const postGeo = bag.track(mergeGeometries(postParts, false)!)
  postParts.forEach((p) => p.dispose())
  const headGeo = bag.track(new THREE.CylinderGeometry(0.14, 0.2, 0.42, 6).translate(0, 3.5, 0))
  const postMat = bag.track(new THREE.MeshStandardMaterial({ color: '#2a2218', metalness: 0.8, roughness: 0.45, flatShading: true }))
  const headMat = bag.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 2.9, 1.5), toneMapped: false }))
  const posts = new THREE.InstancedMesh(postGeo, postMat, lampPos.length)
  const heads = new THREE.InstancedMesh(headGeo, headMat, lampPos.length)
  const lampPoolGeo = bag.track(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2).translate(0, KERB + 0.02, 0))
  const lampPoolMat = bag.track(
    new THREE.MeshBasicMaterial({ map: glowTex, color: '#ff9a50', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }),
  )
  const lampPools = new THREE.InstancedMesh(lampPoolGeo, lampPoolMat, lampPos.length)
  lampPos.forEach((p, i) => {
    dummy.position.set(p.x, 0, p.y)
    dummy.rotation.set(0, 0, 0)
    dummy.updateMatrix()
    posts.setMatrixAt(i, dummy.matrix)
    heads.setMatrixAt(i, dummy.matrix)
    lampPools.setMatrixAt(i, dummy.matrix)
  })
  group.add(posts, heads, lampPools)

  /* ------------------------------------------------------------ neon signs */
  // Blade signs that stick out from a facade over the street, readable from both directions.
  const signMats = SIGNS.map(([word, col]) => {
    const tex = neonTexture(bag, word, col)
    const m = bag.track(
      new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.45, 1.45, 1.45), transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
    )
    return { m, len: word.length, flicker: r() < 0.3 ? r() * 10 : -1 }
  })
  const plateMat = bag.track(new THREE.MeshStandardMaterial({ color: '#0d0d10', metalness: 0.6, roughness: 0.4 }))
  const candidates = lots.filter((l) => l.base.h >= 6 && Math.hypot(l.x, l.z) < 100 && !inPlaza(l.x, l.z))
  // deterministic shuffle, then take the first lots a sign fits on
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[candidates[i], candidates[j]] = [candidates[j], candidates[i]]
  }
  const LETTER = 0.85
  let signCount = 0
  for (const lot of candidates) {
    if (signCount >= 48) break
    const sm = signMats[signCount % signMats.length]
    const h = Math.min(sm.len * LETTER + 0.4, lot.base.h - 2.4)
    if (h < sm.len * LETTER * 0.8) continue
    const face = Math.floor(r() * 4) // +x, -x, +z, -z
    const sx = face < 2 ? 1 : 0
    const sgn = face % 2 === 0 ? 1 : -1
    const out = 0.8
    const holder = new THREE.Group()
    const px = sx ? lot.x + sgn * (lot.base.w / 2 + out) : lot.x
    const pz = sx ? lot.z : lot.z + sgn * (lot.base.d / 2 + out)
    holder.position.set(px, 2.4 + h / 2 + r() * Math.max(0, lot.base.h - h - 4), pz)
    holder.rotation.y = sx ? 0 : Math.PI / 2 // panel plane spans the protrusion axis
    const plate = new THREE.Mesh(bag.track(new THREE.BoxGeometry(1.4, h + 0.25, 0.1)), plateMat)
    const face1 = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(1.25, h)), sm.m)
    face1.position.z = 0.06
    const face2 = face1.clone()
    face2.position.z = -0.06
    face2.rotation.y = Math.PI
    holder.add(plate, face1, face2)
    group.add(holder)
    signCount++
  }

  /* ------------------------------------------------------------------ rain */
  // Streaks as line segments; the vertex shader wraps every drop into a box
  // around the camera, so a few thousand drops cover the whole view.
  const N = opts.rainDrops
  const base = new Float32Array(N * 2 * 3)
  const end = new Float32Array(N * 2)
  for (let i = 0; i < N; i++) {
    const x = r() * 160
    const y = r() * 140
    const z = r() * 160
    base.set([x, y, z, x, y, z], i * 6)
    end[i * 2 + 1] = 1
  }
  const rainGeo = bag.track(new THREE.BufferGeometry())
  rainGeo.setAttribute('position', new THREE.BufferAttribute(base, 3))
  rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1))
  const rainMat = bag.track(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uOpacity: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aEnd;
        uniform float uTime;
        uniform vec3 uCenter;
        varying float vEnd;
        varying float vFade;
        const vec3 BOX = vec3(160.0, 140.0, 160.0);
        void main() {
          // fall, then wrap into a box around the camera (mostly below it)
          vec3 p = position - vec3(0.0, uTime * 62.0, 0.0);
          vec3 lo = uCenter - vec3(BOX.x * 0.5, BOX.y * 0.7, BOX.z * 0.5);
          p = lo + mod(p - lo, BOX);
          // slanted streak: wind drags the tail up and to one side
          p += aEnd * vec3(0.35, 2.6, 0.12);
          vEnd = aEnd;
          vFade = 1.0 - smoothstep(30.0, 150.0, distance(p, uCenter));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vEnd;
        varying float vFade;
        void main() {
          float a = (1.0 - vEnd) * 0.5 * vFade * uOpacity;
          gl_FragColor = vec4(vec3(1.0, 0.82, 0.72) * a, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const rain = new THREE.LineSegments(rainGeo, rainMat)
  rain.frustumCulled = false
  group.add(rain)

  /* ---------------------------------------------------------------- update */
  const fwd = new THREE.Vector3()
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
  const placeCar = (i: number, x: number, z: number, rot: number, show: boolean, y = 0) => {
    if (!show) {
      bodies.setMatrixAt(i, hidden)
      lights.setMatrixAt(i, hidden)
      if (i < cars.length) pools.setMatrixAt(i, hidden)
      return
    }
    dummy.position.set(x, y, z)
    dummy.rotation.set(0, rot, 0)
    dummy.updateMatrix()
    bodies.setMatrixAt(i, dummy.matrix)
    lights.setMatrixAt(i, dummy.matrix)
    if (i < cars.length) pools.setMatrixAt(i, dummy.matrix)
  }
  const placeBar = (k: number, x: number, z: number, rot: number, t: number, show: boolean, y = 0) => {
    const f = flares[k]
    if (!show) {
      redBars.setMatrixAt(k, hidden)
      blueBars.setMatrixAt(k, hidden)
      f.red.visible = f.blue.visible = false
      f.light.intensity = 0
      return
    }
    // alternating flash: red, blue, with a quick double-strobe
    const ph = (t * 2.2 + k * 0.37) % 1
    const redOn = ph < 0.5 && (ph < 0.18 || ph > 0.28)
    const blueOn = ph >= 0.5 && (ph < 0.68 || ph > 0.78)
    fwd.set(Math.cos(rot), 0, -Math.sin(rot)) // local +X after rotation about Y
    const side = new THREE.Vector3(-fwd.z, 0, fwd.x)
    for (const [mesh, s, on, spr] of [[redBars, 1, redOn, f.red], [blueBars, -1, blueOn, f.blue]] as const) {
      dummy.position.set(x - fwd.x * 0.2 + side.x * s * 0.14, 0.86 + y, z - fwd.z * 0.2 + side.z * s * 0.14)
      dummy.rotation.set(0, rot, 0)
      dummy.scale.setScalar(on ? 1 : 0.55)
      dummy.updateMatrix()
      mesh.setMatrixAt(k, dummy.matrix)
      dummy.scale.setScalar(1)
      spr.visible = on
      spr.position.copy(dummy.position)
      spr.scale.setScalar(4.5)
    }
    f.light.position.set(x, 3, z)
    f.light.color.set(redOn ? '#ff2a1a' : '#2a55ff')
    f.light.intensity = redOn || blueOn ? 32 : 0
  }

  function update(t: number, dt: number, camera: THREE.Camera) {
    cars.forEach((car, i) => {
      car.s += car.dir * car.speed * dt
      if (car.s > car.half) car.s -= 2 * car.half
      if (car.s < -car.half) car.s += 2 * car.half
      const x = car.axis === 'x' ? car.s : car.c
      const z = car.axis === 'x' ? car.c : car.s
      // heading: +X model axis → direction of travel
      const rot = car.axis === 'x' ? (car.dir > 0 ? 0 : Math.PI) : car.dir > 0 ? -Math.PI / 2 : Math.PI / 2
      const show = !inPlaza(x, z) && Math.abs(car.s) < car.half - 2
      placeCar(i, x, z, rot, show)
      if (car.police >= 0) placeBar(car.police, x, z, rot, t, show)
    })
    parked.forEach((p, k) => {
      placeCar(cars.length + k, p.x, p.z, p.rot, true, PLAZA_Y)
      placeBar(policeCount + k, p.x, p.z, p.rot, t + 0.5 * k, true, PLAZA_Y)
    })
    for (const m of [bodies, lights, pools, redBars, blueBars]) m.instanceMatrix.needsUpdate = true

    for (const s of signMats) {
      if (s.flicker < 0) continue
      // a dying tube: mostly on, with bursts of stutter every few seconds
      const w = Math.sin(t * 0.7 + s.flicker)
      const stutter = w > 0.85 ? (Math.sin(t * 47 + s.flicker) > 0 ? 1 : 0.15) : 1
      s.m.color.setScalar(1.45 * stutter)
    }

    rainMat.uniforms.uTime.value = t
    rainMat.uniforms.uCenter.value.copy(camera.position)
  }

  function setRain(on: boolean) {
    rain.visible = on
  }

  // materials with a wet/glossy finish, for the Reflections toggle in CityScene
  const glossy = [bodyMat, plazaMat]

  return { group, update, setRain, glossy, counts: { cars: total, lamps: lampPos.length, signs: signCount, police: allPolice } }
}
