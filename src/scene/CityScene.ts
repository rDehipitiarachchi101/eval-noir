import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { DisposeBag } from './disposables'
import { makeWindowAtlas, makeStreetTexture, makeRadialTexture, makeMistTexture } from './textures'
import { makeSky } from './sky'
import { buildCity, buildLandmarks, type CityMaterials, type Landmark } from './skyline'
import { makeBlimp } from './blimp'
import { makeBeamMaterial } from './beam'
import { makePostFX } from './postfx'
import { buildWorld } from './world'
import { buildDetails } from './details'
import { buildPeople } from './people'
import { DISTRICTS, type DistrictId } from '../districts'

export type Quality = 'high' | 'low'
export type Highlight = 'closed' | 'open' | null

export interface CitySceneOptions {
  onPick?: (id: DistrictId) => void
  reducedMotion?: boolean
  quality?: Quality
}

interface Frame {
  pos: THREE.Vector3
  target: THREE.Vector3
}

const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2)

/**
 * CityScene owns everything WebGL: renderer, scene graph, controls, post-processing,
 * render loop, resize handling and teardown. React only creates it, calls the small
 * imperative API below, and calls dispose() on unmount.
 *
 * Public API: focus(), setHighlight(), pulse(), setLabel(), setQuality(),
 * setMotion(), setGrain(), setRain(), setReflections(), setGlare(), setFrameShift(), dispose().
 */
export class CityScene {
  private bag = new DisposeBag()
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private fx: ReturnType<typeof makePostFX>
  private sky: ReturnType<typeof makeSky>
  private blimp: ReturnType<typeof makeBlimp>
  private world: ReturnType<typeof buildWorld>
  private details: ReturnType<typeof buildDetails>
  private people: ReturnType<typeof buildPeople>
  // Wet-look materials and their original finish, so Reflections can be switched off and back.
  private glossy: { mat: THREE.MeshStandardMaterial; wet: { roughness: number; metalness: number; envMapIntensity: number } }[] = []
  private mist: { tex: THREE.Texture; vx: number; vz: number; mat: THREE.MeshBasicMaterial; base: number }[] = []
  private landmarks: Landmark[]
  private beacons = new Map<DistrictId, { sprite: THREE.Sprite; shaft: THREE.Mesh; mat: THREE.ShaderMaterial; level: number }>()
  private labels = new Map<DistrictId, HTMLElement>()
  private ro: ResizeObserver
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private down = { x: 0, y: 0 }
  private hovered: DistrictId | null = null

  private active: DistrictId | null = null
  private highlight: Highlight = null
  private pulses = new Map<DistrictId, number>()
  private tween: { from: Frame; to: Frame; start: number; dur: number } | null = null
  private frameShift = true
  private motion = true
  private reduced: boolean
  private quality: Quality
  private t = 0
  private last = performance.now()
  private size = { w: 1, h: 1 }
  private scratch = new THREE.Vector3()

  private host: HTMLElement
  private opts: CitySceneOptions

  constructor(host: HTMLElement, opts: CitySceneOptions = {}) {
    this.host = host
    this.opts = opts
    this.reduced = !!opts.reducedMotion
    this.quality = opts.quality ?? 'high'
    const { w, h } = this.measure()

    // ---- renderer -------------------------------------------------------
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(this.pixelRatio())
    this.renderer.setSize(w, h)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping // applied by OutputPass
    this.renderer.toneMappingExposure = 1.05
    this.renderer.domElement.className = 'city-canvas'
    host.appendChild(this.renderer.domElement)

    // ---- camera + controls ---------------------------------------------
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.5, 2400)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.06
    this.controls.minDistance = 25
    this.controls.maxDistance = 330
    this.controls.maxPolarAngle = Math.PI * 0.47 // never below street level
    this.controls.screenSpacePanning = false // pan across the ground plane
    this.controls.addEventListener('start', () => (this.tween = null)) // user grabs the camera → cancel flights
    const o = this.overviewFrame()
    this.camera.position.copy(o.pos)
    this.controls.target.copy(o.target)

    // ---- atmosphere -----------------------------------------------------
    this.scene.fog = new THREE.FogExp2('#3a1512', 0.0062) // warm street-level haze
    this.sky = makeSky(this.bag)
    this.scene.add(this.sky.mesh)
    this.scene.add(new THREE.HemisphereLight('#ff5a46', '#0a0507', 0.55))
    this.scene.add(new THREE.AmbientLight('#2a1820', 0.6))
    const rim = new THREE.DirectionalLight('#ff4030', 2.2) // backlight from the crimson horizon
    rim.position.set(-40, 60, -160)
    this.scene.add(rim)
    const fill = new THREE.DirectionalLight('#6f86b8', 0.7) // cool slate fill on the camera side
    fill.position.set(120, 90, 140)
    this.scene.add(fill)

    // Environment map from the sky alone, so brass and the blimp reflect crimson.
    const envScene = new THREE.Scene()
    envScene.add(new THREE.Mesh(this.sky.mesh.geometry, this.sky.mesh.material))
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const envRT = this.bag.track(pmrem.fromScene(envScene, 0.04, 0.1, 2000))
    pmrem.dispose()
    this.scene.environment = envRT.texture
    this.scene.environmentIntensity = 0.55

    // ---- city -----------------------------------------------------------
    const atlas = makeWindowAtlas(this.bag)
    const bodyMat = (color: string) =>
      this.bag.track(
        new THREE.MeshStandardMaterial({
          color,
          map: atlas.map,
          emissiveMap: atlas.emissiveMap,
          emissive: '#ffcf8a',
          emissiveIntensity: 1.7,
          roughness: 0.82,
          metalness: 0.12,
          flatShading: true,
        }),
      )
    const mats: CityMaterials = {
      body: [bodyMat('#36405a'), bodyMat('#262a33'), bodyMat('#16181d')],
      brass: this.bag.track(
        new THREE.MeshStandardMaterial({ color: '#b8925a', metalness: 0.9, roughness: 0.4, envMapIntensity: 0.7, flatShading: true, emissive: '#ffb347', emissiveIntensity: 0.05 }),
      ),
    }
    const city = buildCity(this.bag, mats)
    this.scene.add(city.group)
    this.landmarks = buildLandmarks(this.bag, mats)
    for (const l of this.landmarks) this.scene.add(l.group)

    // Rain-slick streets: asphalt, markings and kerbs (one texture tile = one
    // 10-unit lot, tile edges on road centre lines). Low roughness + metalness
    // lets the wet ground pick up the crimson sky; the emissive map keeps a
    // faint sodium wash in the gutters so the grid reads from the overview.
    const streets = makeStreetTexture(this.bag)
    for (const t of [streets.map, streets.emissiveMap]) {
      t.repeat.set(140, 140)
      t.offset.set(0.5, 0.5)
    }
    const ground = new THREE.Mesh(
      this.bag.track(new THREE.PlaneGeometry(1400, 1400)),
      this.bag.track(
        new THREE.MeshStandardMaterial({
          map: streets.map,
          roughness: 0.4,
          metalness: 0.5,
          envMapIntensity: 0.5,
          emissive: '#ffffff',
          emissiveMap: streets.emissiveMap,
          emissiveIntensity: 1,
        }),
      ),
    )
    ground.rotation.x = -Math.PI / 2
    this.scene.add(ground)
    const groundMat = ground.material as THREE.MeshStandardMaterial

    // ---- street life: traffic, police, lamps, neon, rain -----------------
    this.world = buildWorld(this.bag, city.lots, { rainDrops: this.quality === 'high' ? 9000 : 4000 })
    this.scene.add(this.world.group)
    // fire escapes, water towers, awnings, steaming manholes
    this.details = buildDetails(this.bag, city.lots)
    this.scene.add(this.details.group)
    // pedestrians in coats and fedoras, most under umbrellas
    this.people = buildPeople(this.bag, city.lots)
    this.scene.add(this.people.group)
    for (const mat of [groundMat, ...this.world.glossy, ...this.people.glossy]) {
      this.glossy.push({ mat, wet: { roughness: mat.roughness, metalness: mat.metalness, envMapIntensity: mat.envMapIntensity } })
    }

    // street haze: additive warm layers just above the ground, densest downtown
    const hazeTex = makeRadialTexture(this.bag, 'rgba(255,150,80,1)', 'rgba(255,120,60,0)')
    for (const [y, size, op] of [[2.5, 360, 0.22], [9, 300, 0.1]] as const) {
      const haze = new THREE.Mesh(
        this.bag.track(new THREE.PlaneGeometry(size, size)),
        this.bag.track(new THREE.MeshBasicMaterial({ map: hazeTex, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })),
      )
      haze.rotation.x = -Math.PI / 2
      haze.position.y = y
      this.scene.add(haze)
    }

    // ground mist: three sheets of tileable fbm cloud just above street level,
    // each drifting a different way so the wisps shear past one another
    const mistSrc = makeMistTexture(this.bag)
    const mistGeo = this.bag.track(new THREE.PlaneGeometry(320, 320).rotateX(-Math.PI / 2))
    for (const [y, rep, op, vx, vz, col] of [
      [1.2, 9, 0.5, 0.006, 0.002, '#b9a29c'],
      [3.4, 6, 0.36, -0.004, 0.003, '#a8908a'],
      [7.5, 4, 0.2, 0.003, -0.002, '#987c74'],
    ] as const) {
      const tex = this.bag.track(mistSrc.clone())
      tex.needsUpdate = true
      tex.repeat.set(rep, rep)
      const mat = this.bag.track(new THREE.MeshBasicMaterial({ color: col, alphaMap: tex, transparent: true, opacity: op, depthWrite: false }))
      const sheet = new THREE.Mesh(mistGeo, mat)
      sheet.position.y = y
      sheet.renderOrder = 1 // after opaque geometry, before the additive glows
      this.scene.add(sheet)
      this.mist.push({ tex, vx, vz, mat, base: op })
    }

    // ---- district beacons + light shafts --------------------------------
    const beaconTex = makeRadialTexture(this.bag, 'rgba(255,220,160,1)', 'rgba(255,170,80,0)')
    const shaftGeo = this.bag.track(new THREE.CylinderGeometry(1.2, 4.5, 160, 24, 1, true))
    shaftGeo.rotateX(Math.PI) // bright end (uv.y = 1) now at the bottom…
    shaftGeo.translate(0, 80, 0) // …which sits on the tower top
    for (const l of this.landmarks) {
      const sprite = new THREE.Sprite(this.bag.track(new THREE.SpriteMaterial({ map: beaconTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true })))
      sprite.position.copy(l.top).add(new THREE.Vector3(0, 4, 0))
      sprite.scale.setScalar(8)
      const mat = makeBeamMaterial(this.bag, '#ffc98a', 0, 2.2)
      const shaft = new THREE.Mesh(shaftGeo, mat)
      shaft.position.copy(l.top)
      shaft.frustumCulled = false
      this.scene.add(sprite, shaft)
      this.beacons.set(l.id, { sprite, shaft, mat, level: 0 })
    }

    // ---- blimp ------------------------------------------------------------
    this.blimp = makeBlimp(this.bag)
    this.scene.add(this.blimp.group, this.blimp.cone, this.blimp.spot, this.blimp.target)

    // ---- post-processing -------------------------------------------------
    this.fx = makePostFX(this.bag, this.renderer, this.scene, this.camera, w, h, this.quality === 'high' ? 4 : 0)
    this.fx.composer.setPixelRatio(this.pixelRatio())
    this.applySize(w, h)

    // ---- events ------------------------------------------------------------
    this.ro = new ResizeObserver(() => {
      const s = this.measure()
      this.applySize(s.w, s.h)
    })
    this.ro.observe(host)
    const el = this.renderer.domElement
    el.addEventListener('pointerdown', this.onDown)
    el.addEventListener('pointerup', this.onUp)
    el.addEventListener('pointermove', this.onMove)
    document.addEventListener('visibilitychange', this.onVisibility)

    this.renderer.setAnimationLoop(this.frame)
    // dev-only handle for poking at the camera from the console
    if (import.meta.env.DEV) (window as unknown as { __city?: CityScene }).__city = this
  }

  /* ------------------------------------------------------------------ API */

  /** Fly to a district (or the overview with null). */
  focus(id: DistrictId | null, instant = false) {
    this.active = id
    const to = id ? this.frameFor(id) : this.overviewFrame()
    if (instant) {
      this.camera.position.copy(to.pos)
      this.controls.target.copy(to.target)
      this.tween = null
      return
    }
    this.tween = {
      from: { pos: this.camera.position.clone(), target: this.controls.target.clone() },
      to,
      start: performance.now(),
      dur: this.reduced ? 0.5 : 1.9,
    }
  }

  /** Make the Observatory's Vault (closed) or Lens (open) glow. */
  setHighlight(h: Highlight) {
    this.highlight = h
  }

  /** Brief flare on a landmark, e.g. when a check is promoted in the Foundry. */
  pulse(id: DistrictId) {
    this.pulses.set(id, 1)
  }

  /** Register an HTML element positioned over a landmark every frame (or null to remove). */
  setLabel(id: DistrictId, el: HTMLElement | null) {
    if (el) this.labels.set(id, el)
    else this.labels.delete(id)
  }

  setQuality(q: Quality) {
    this.quality = q
    const pr = this.pixelRatio()
    this.renderer.setPixelRatio(pr)
    this.fx.composer.setPixelRatio(pr)
    const samples = q === 'high' ? 4 : 0
    // Changing MSAA samples requires reallocating the targets: dispose → lazily re-created.
    for (const rt of [this.fx.composer.renderTarget1, this.fx.composer.renderTarget2]) {
      rt.samples = samples
      rt.dispose()
    }
    this.applySize(this.size.w, this.size.h)
  }

  setMotion(on: boolean) {
    this.motion = on
  }

  setRain(on: boolean) {
    this.world.setRain(on)
    this.people.setRain(on) // umbrellas close when the rain stops
  }

  setGrain(on: boolean) {
    this.fx.grain.enabled = on
  }

  /**
   * Reflections off: wet streets, car paint, plazas and umbrellas go matte
   * (rough, non-metallic, no environment reflection). On restores the wet look.
   */
  setReflections(on: boolean) {
    for (const g of this.glossy) {
      g.mat.roughness = on ? g.wet.roughness : 0.92
      g.mat.metalness = on ? g.wet.metalness : 0.05
      g.mat.envMapIntensity = on ? g.wet.envMapIntensity : 0.2
    }
  }

  /** Glare off: drop the bloom pass, so lamps, neon and headlights stop haloing. */
  setGlare(on: boolean) {
    this.fx.bloom.enabled = on
  }

  /** When the side panel covers the right of the screen, frame landmarks left of centre. */
  setFrameShift(on: boolean) {
    if (on === this.frameShift) return
    this.frameShift = on
    this.focus(this.active)
  }

  /** Release every GPU resource and DOM listener. Safe to call twice. */
  dispose() {
    this.renderer.setAnimationLoop(null)
    this.ro.disconnect()
    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.onDown)
    el.removeEventListener('pointerup', this.onUp)
    el.removeEventListener('pointermove', this.onMove)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.controls.dispose()
    // Belt and braces: anything attached to the graph but not tracked.
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.geometry) m.geometry.dispose()
      const mat = m.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
      else mat?.dispose()
    })
    this.scene.environment = null
    this.bag.disposeAll() // geometries, materials, textures, targets, passes, composer
    this.labels.clear()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    el.remove()
  }

  /* ------------------------------------------------------------ internals */

  private pixelRatio() {
    return this.quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1
  }

  private measure() {
    return { w: Math.max(1, this.host.clientWidth), h: Math.max(1, this.host.clientHeight) }
  }

  private applySize(w: number, h: number) {
    this.size = { w, h }
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.fx.composer.setSize(w, h) // also resizes the bloom mip chain
    const pr = this.pixelRatio()
    this.fx.grain.uniforms.uRes.value.set(w * pr, h * pr)
  }

  private overviewFrame(): Frame {
    return this.shift({ pos: new THREE.Vector3(0, 52, 200), target: new THREE.Vector3(0, 34, -10) })
  }

  private frameFor(id: DistrictId): Frame {
    const d = DISTRICTS.find((x) => x.id === id)!
    const target = new THREE.Vector3(d.x, d.height * 0.62, d.z)
    const yaw = THREE.MathUtils.degToRad(d.view.yaw)
    const pitch = THREE.MathUtils.degToRad(d.view.pitch)
    const offset = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(d.view.dist)
    return this.shift({ pos: target.clone().add(offset), target })
  }

  /** Slide camera and target sideways so the subject sits in the part of the screen the panel leaves visible. */
  private shift(f: Frame): Frame {
    if (!this.frameShift) return f
    const fwd = f.target.clone().sub(f.pos)
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize()
    const k = fwd.length() * 0.2
    return { pos: f.pos.clone().addScaledVector(right, k), target: f.target.clone().addScaledVector(right, k) }
  }

  private pick(ev: PointerEvent): DistrictId | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.landmarks.map((l) => l.hit), false)
    return (hits[0]?.object.userData.district as DistrictId) ?? null
  }

  private onDown = (ev: PointerEvent) => {
    this.down = { x: ev.clientX, y: ev.clientY }
  }

  private onUp = (ev: PointerEvent) => {
    if (Math.hypot(ev.clientX - this.down.x, ev.clientY - this.down.y) > 5) return // that was a drag
    const id = this.pick(ev)
    if (id) this.opts.onPick?.(id)
  }

  private onMove = (ev: PointerEvent) => {
    if (ev.buttons) return
    this.hovered = this.pick(ev)
    this.renderer.domElement.style.cursor = this.hovered ? 'pointer' : 'grab'
  }

  private onVisibility = () => {
    // Stop rendering entirely in background tabs; resume without a time jump.
    if (document.hidden) this.renderer.setAnimationLoop(null)
    else {
      this.last = performance.now()
      this.renderer.setAnimationLoop(this.frame)
    }
  }

  /** One frame: animate, update controls, render through the composer, place labels. */
  private frame = () => {
    const now = performance.now()
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    const speed = this.motion ? (this.reduced ? 0.3 : 1) : 0
    this.t += dt * speed

    // camera flight: driven by wall-clock time so it lands on schedule even at low frame rates
    if (this.tween) {
      const tw = this.tween
      const p = Math.min(1, (now - tw.start) / 1000 / tw.dur)
      const k = easeInOutCubic(p)
      this.camera.position.lerpVectors(tw.from.pos, tw.to.pos, k)
      this.controls.target.lerpVectors(tw.from.target, tw.to.target, k)
      // lift the path a little mid-flight so it arcs over rooftops
      this.camera.position.y += Math.sin(k * Math.PI) * 18
      if (p >= 1) this.tween = null
    }
    this.controls.update()

    this.sky.mesh.position.copy(this.camera.position)
    this.sky.uniforms.uTime.value = this.t
    this.blimp.update(this.t)
    this.world.update(this.t, dt * speed, this.camera)
    this.details.update(this.t, this.camera, this.size.h * this.renderer.getPixelRatio())
    this.people.update(this.t, dt * speed)
    for (const m of this.mist) {
      m.tex.offset.set(this.t * m.vx, this.t * m.vz)
      // slow breathing so the banks thicken and thin
      m.mat.opacity = m.base * (0.85 + 0.15 * Math.sin(this.t * 0.21 + m.vx * 400))
    }

    // landmark glow: focus, closed/open highlight, pulses
    for (const l of this.landmarks) {
      const p = this.pulses.get(l.id) ?? 0
      if (p > 0) this.pulses.set(l.id, Math.max(0, p - dt * 0.8))
      const isActive = this.active === l.id
      for (const g of l.glow) {
        const lit = g.tag && g.tag === this.highlight
        const targetBody = 1.7 + (isActive ? 0.5 : 0) + (lit ? 2.2 : 0) + p * 2
        const targetBrass = 0.05 + (isActive ? 0.25 : 0) + (lit ? 1.1 : 0) + p * 1.5
        g.body.emissiveIntensity += (targetBody - g.body.emissiveIntensity) * Math.min(1, dt * 6)
        g.brass.emissiveIntensity += (targetBrass - g.brass.emissiveIntensity) * Math.min(1, dt * 6)
      }
      if (l.spinner) l.spinner.rotation.y += dt * speed * (0.25 + p * 3)
      const b = this.beacons.get(l.id)!
      const want = isActive ? 1 : this.hovered === l.id ? 0.6 : 0
      b.level += (want - b.level) * Math.min(1, dt * 4)
      b.mat.uniforms.uIntensity.value = b.level * 0.35 + p * 0.6
      b.mat.uniforms.uTime.value = this.t
      const throb = 1 + Math.sin(this.t * 2.2 + l.top.x) * 0.12
      b.sprite.scale.setScalar((7 + b.level * 6 + p * 14) * throb)
    }

    this.fx.grain.uniforms.uTime.value = this.reduced ? 0 : now / 1000
    this.fx.composer.render(dt)
    this.placeLabels()
  }

  private placeLabels() {
    const { w, h } = this.size
    for (const l of this.landmarks) {
      const el = this.labels.get(l.id)
      if (!el) continue
      const v = this.scratch.copy(l.top).setY(l.top.y + 6).project(this.camera)
      const behind = v.z > 1
      const x = (v.x * 0.5 + 0.5) * w
      const y = Math.max(96, (-v.y * 0.5 + 0.5) * h) // keep clear of the top bar
      const off = behind || x < -100 || x > w + 100 || y < -60 || y > h + 60
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`
      el.style.opacity = off ? '0' : ''
      el.style.pointerEvents = off ? 'none' : ''
    }
  }
}
