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

/**
 * Street grid for the ground plane: one tile = one city lot (10 world units).
 * Roads run along the tile edges with sodium-orange kerb lights.
 */
export function makeStreetTexture(bag: DisposeBag) {
  const S = 128
  const [c, g] = canvas(S, S)
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  // road glow (soft) then lamp dots (sharp)
  const grad = g.createLinearGradient(0, 0, 18, 0)
  grad.addColorStop(0, 'rgba(255,140,50,0.55)')
  grad.addColorStop(1, 'rgba(255,140,50,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 18, S)
  const grad2 = g.createLinearGradient(0, 0, 0, 18)
  grad2.addColorStop(0, 'rgba(255,140,50,0.55)')
  grad2.addColorStop(1, 'rgba(255,140,50,0)')
  g.fillStyle = grad2
  g.fillRect(0, 0, S, 18)
  g.fillStyle = '#ffd08a'
  for (let i = 0; i < S; i += 16) {
    g.fillRect(2, i, 2, 2)
    g.fillRect(i, 2, 2, 2)
  }
  const t = bag.track(new THREE.CanvasTexture(c))
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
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
