import * as THREE from 'three'
import { rng, type DisposeBag } from './disposables'

/**
 * Procedural CanvasTextures. Nothing is loaded from disk: every texture is
 * painted once into a <canvas> at start-up and uploaded to the GPU.
 */

// The window atlas is a grid of ATLAS_COLS × ATLAS_ROWS cells, 16 px each.
// skyline.ts maps building faces onto it at a constant world density, so one
// cell = one window bay, whatever the size of the tower.
export const ATLAS_COLS = 32
export const ATLAS_ROWS = 64
const CELL = 16

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}

/**
 * Window atlas: returns { map, emissiveMap }.
 *  - map (albedo): stone-grey wall with darker glass and faint pilasters.
 *  - emissiveMap: only the lit windows, in warm yellow/white. The material's
 *    `emissive` colour and intensity scale it; values above the bloom
 *    threshold are what make the windows glow.
 * The cell border (incl. uv 0,0) is always wall/unlit, so roofs and crowns
 * can sample it to get a plain surface.
 */
export function makeWindowAtlas(bag: DisposeBag) {
  const W = ATLAS_COLS * CELL
  const H = ATLAS_ROWS * CELL
  const [ac, a] = canvas(W, H)
  const [ec, e] = canvas(W, H)
  const r = rng(7)

  a.fillStyle = '#8d929c'
  a.fillRect(0, 0, W, H)
  e.fillStyle = '#000'
  e.fillRect(0, 0, W, H)

  const warm = ['#ffd27a', '#ffc45e', '#fff0c8', '#ffb04a', '#ffe3a0']
  for (let row = 0; row < ATLAS_ROWS; row++) {
    // occupancy varies in 3-row "floors groups" so towers read as inhabited floors
    const band = Math.floor(row / 3)
    const bandRand = rng(band * 977 + 3)()
    const p = 0.025 + bandRand * bandRand * bandRand * 0.5
    for (let col = 0; col < ATLAS_COLS; col++) {
      const x = col * CELL
      const y = row * CELL
      // pilaster every 4 bays: a slightly lighter vertical strip
      if (col % 4 === 0) {
        a.fillStyle = '#9da2ab'
        a.fillRect(x, y, 3, CELL)
      }
      a.fillStyle = '#1d222c'
      a.fillRect(x + 5, y + 3, 7, 10)
      if (r() < p) {
        const c = warm[Math.floor(r() * warm.length)]
        e.globalAlpha = 0.55 + r() * 0.45
        e.fillStyle = c
        e.fillRect(x + 5, y + 3, 7, 10)
        // a lit window also brightens the glass in the albedo map
        a.fillStyle = '#3a3426'
        a.fillRect(x + 5, y + 3, 7, 10)
      }
    }
  }
  e.globalAlpha = 1

  const map = bag.track(new THREE.CanvasTexture(ac))
  const emissiveMap = bag.track(new THREE.CanvasTexture(ec))
  for (const t of [map, emissiveMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
  }
  return { map, emissiveMap }
}

/** Road geometry shared with world.ts: half-width of the asphalt either side of a road centre line. */
export const ROAD_HALF = 1.45

/**
 * Street tile for the ground plane: one tile = one 10-unit city lot, with the
 * tile edges on road centre lines (the ground offsets it by half a tile).
 * Paints asphalt, dashed centre lines, zebra crossings, stop lines, kerbs,
 * gutters and the odd manhole. Returns a colour map and an emissive map: the
 * emissive map carries faint markings and a sodium wash along the kerbs, so
 * the grid still reads from the overview at night.
 */
export function makeStreetTexture(bag: DisposeBag) {
  const S = 256
  const U = S / 10 // px per world unit
  const R = Math.round(ROAD_HALF * U) // asphalt half-width in px
  const r = rng(77)
  const [mc, m] = canvas(S, S)
  const [ec, e] = canvas(S, S)

  // Draw a rect on both canvases (or one), wrapping across tile edges so roads
  // centred on the edge join up seamlessly with the neighbouring tile.
  const wrap = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) g.fillRect(x + dx, y + dy, w, h)
  }

  // sidewalk concrete (the raised slabs in world.ts sit on top inside the city)
  m.fillStyle = '#2d2b2b'
  m.fillRect(0, 0, S, S)
  e.fillStyle = '#000'
  e.fillRect(0, 0, S, S)

  // asphalt: both roads, then speckle
  m.fillStyle = '#0d0d0f'
  wrap(m, -R, 0, 2 * R, S)
  wrap(m, 0, -R, S, 2 * R)
  for (let i = 0; i < 1400; i++) {
    const x = r() * S
    const y = r() * S
    const onRoad = x < R || x > S - R || y < R || y > S - R
    if (!onRoad) continue
    m.fillStyle = r() < 0.5 ? '#1c1c20' : '#0b0b0d'
    m.fillRect(x, y, 1 + r() * 2, 1 + r() * 2)
  }
  // a few tar-seam patches
  m.fillStyle = '#18181b'
  wrap(m, -R + 6, 90, 18, 30)
  wrap(m, 150, R - 16, 40, 12)

  // kerb lines (pale concrete edge) and a sodium wash in the gutters
  m.fillStyle = '#5a5652'
  for (const k of [-R - 2, R]) {
    wrap(m, k, R, 2, S - 2 * R)
    wrap(m, R, k, S - 2 * R, 2)
  }
  const gutter = (x0: number, y0: number, w: number, h: number, horiz: boolean, flip: boolean) => {
    const g = horiz ? e.createLinearGradient(0, y0 + (flip ? h : 0), 0, y0 + (flip ? 0 : h)) : e.createLinearGradient(x0 + (flip ? w : 0), 0, x0 + (flip ? 0 : w), 0)
    g.addColorStop(0, 'rgba(255,140,60,0.26)')
    g.addColorStop(1, 'rgba(255,140,60,0)')
    e.fillStyle = g
    wrap(e, x0, y0, w, h)
  }
  const G = 14
  gutter(R - G, R, G, S - 2 * R, false, true) // vertical road, right kerb
  gutter(-R, R, G, S - 2 * R, false, false) // vertical road, left kerb
  gutter(R, R - G, S - 2 * R, G, true, true)
  gutter(R, -R, S - 2 * R, G, true, false)

  // markings: [colour map, emissive map]
  const mark = (x: number, y: number, w: number, h: number, col = '#c9c3b6', glow = 'rgba(255,236,210,0.16)') => {
    m.fillStyle = col
    wrap(m, x, y, w, h)
    e.fillStyle = glow
    wrap(e, x, y, w, h)
  }
  const CW = 30 // zebra crossing depth (px), just outside each intersection
  const dashFrom = R + CW + 14
  const dashTo = S - R - CW - 14
  for (let p = dashFrom; p < dashTo; p += 26) {
    const len = Math.min(14, dashTo - p)
    mark(-1, p, 2, len, '#b89a52', 'rgba(255,200,110,0.26)') // centre line, vertical road
    mark(p, -1, len, 2, '#b89a52', 'rgba(255,200,110,0.26)') // centre line, horizontal road
  }
  for (let k = -R + 4; k < R - 4; k += 9) {
    // zebra stripes on all four approaches
    mark(k, R + 4, 5, CW - 6)
    mark(k, S - R - CW + 2, 5, CW - 6)
    mark(R + 4, k, CW - 6, 5)
    mark(S - R - CW + 2, k, CW - 6, 5)
  }
  // stop lines on the inbound lane of each approach
  mark(0, R + CW + 2, R - 4, 3)
  mark(-R + 4, S - R - CW - 5, R - 4, 3)
  mark(R + CW + 2, -R + 4, 3, R - 4)
  mark(S - R - CW - 5, 0, 3, R - 4)

  // manholes, steaming faintly in the emissive map
  for (const [x, y] of [[-R / 2, 150], [70, R / 2]] as const) {
    m.fillStyle = '#26241f'
    m.beginPath()
    m.arc(x < 0 ? x + S : x, y, 7, 0, Math.PI * 2)
    m.fill()
    m.strokeStyle = '#3a362e'
    m.lineWidth = 1.5
    m.stroke()
  }

  const make = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = bag.track(new THREE.CanvasTexture(c))
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }
  return { map: make(mc, true), emissiveMap: make(ec, true) }
}

/** Square paving for the raised sidewalk slabs: a 7×7 grid of worn flagstones. */
export function makePavingTexture(bag: DisposeBag) {
  const S = 128
  const [c, g] = canvas(S, S)
  const r = rng(91)
  const n = 7
  const cell = S / n
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = 62 + Math.floor(r() * 14)
      g.fillStyle = `rgb(${v},${v - 3},${v - 5})`
      g.fillRect(i * cell, j * cell, cell, cell)
    }
  }
  g.strokeStyle = '#1b1a19'
  g.lineWidth = 1.2
  for (let i = 0; i <= n; i++) {
    g.beginPath()
    g.moveTo(i * cell, 0)
    g.lineTo(i * cell, S)
    g.moveTo(0, i * cell)
    g.lineTo(S, i * cell)
    g.stroke()
  }
  const t = bag.track(new THREE.CanvasTexture(c))
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/**
 * Deco plaza paving for the landmark squares: dark stone in concentric rings
 * and sunburst rays, with brass inlay rings (painted into an emissive map).
 */
export function makePlazaTexture(bag: DisposeBag) {
  const S = 512
  const [mc, m] = canvas(S, S)
  const [ec, e] = canvas(S, S)
  const c = S / 2
  m.fillStyle = '#272523'
  m.fillRect(0, 0, S, S)
  e.fillStyle = '#000'
  e.fillRect(0, 0, S, S)
  // alternating stone rings
  for (let k = 12; k > 0; k--) {
    m.fillStyle = k % 2 ? '#2e2b28' : '#22201e'
    m.beginPath()
    m.arc(c, c, (k / 12) * c, 0, Math.PI * 2)
    m.fill()
  }
  // sunburst rays
  m.strokeStyle = '#191817'
  m.lineWidth = 2
  for (let k = 0; k < 32; k++) {
    const a = (k / 32) * Math.PI * 2
    m.beginPath()
    m.moveTo(c + Math.cos(a) * c * 0.2, c + Math.sin(a) * c * 0.2)
    m.lineTo(c + Math.cos(a) * c, c + Math.sin(a) * c)
    m.stroke()
  }
  // brass inlay rings
  for (const [rad, w] of [[0.97, 5], [0.62, 3], [0.2, 3]] as const) {
    for (const [g, col] of [[m, '#8a6a3a'], [e, 'rgba(255,190,110,0.5)']] as const) {
      g.strokeStyle = col
      g.lineWidth = w
      g.beginPath()
      g.arc(c, c, rad * c, 0, Math.PI * 2)
      g.stroke()
    }
  }
  const make = (cv: HTMLCanvasElement) => {
    const t = bag.track(new THREE.CanvasTexture(cv))
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }
  return { map: make(mc), emissiveMap: make(ec) }
}

/**
 * Tileable fbm cloud for the drifting ground mist: value noise on a wrapped
 * lattice, four octaves, density painted as greyscale.
 */
export function makeMistTexture(bag: DisposeBag) {
  const S = 256
  const [c, g] = canvas(S, S)
  const r = rng(404)
  const octave = (cells: number) => {
    const grid = Array.from({ length: cells * cells }, () => r())
    const at = (i: number, j: number) => grid[((j + cells) % cells) * cells + ((i + cells) % cells)]
    return (x: number, y: number) => {
      const fx = (x / S) * cells
      const fy = (y / S) * cells
      const i = Math.floor(fx)
      const j = Math.floor(fy)
      const u = fx - i
      const v = fy - j
      const su = u * u * (3 - 2 * u)
      const sv = v * v * (3 - 2 * v)
      const top = at(i, j) * (1 - su) + at(i + 1, j) * su
      const bot = at(i, j + 1) * (1 - su) + at(i + 1, j + 1) * su
      return top * (1 - sv) + bot * sv
    }
  }
  const octs = [octave(4), octave(8), octave(16), octave(32)]
  const img = g.createImageData(S, S)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let n = 0
      let amp = 0.55
      for (const o of octs) {
        n += o(x, y) * amp
        amp *= 0.5
      }
      // carve it into wisps: clear gaps between soft banks
      const a = Math.max(0, Math.min(1, (n - 0.42) * 2.6))
      const k = (y * S + x) * 4
      // used as an alphaMap, which samples the green channel: store density in RGB
      const v = Math.round(a * a * 255)
      img.data[k] = v
      img.data[k + 1] = v
      img.data[k + 2] = v
      img.data[k + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const t = bag.track(new THREE.CanvasTexture(c))
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Soft radial dot, used for beacons and the warm street-haze layer. */
export function makeRadialTexture(bag: DisposeBag, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const S = 128
  const [c, g] = canvas(S, S)
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  grad.addColorStop(0, inner)
  grad.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.45)'))
  grad.addColorStop(1, outer)
  g.fillStyle = grad
  g.fillRect(0, 0, S, S)
  const t = bag.track(new THREE.CanvasTexture(c))
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
