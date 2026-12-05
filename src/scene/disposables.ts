/**
 * DisposeBag — a tiny registry for GPU resources.
 *
 * Every geometry, material, texture, render target and post-processing pass the
 * scene creates goes through `bag.track(x)`. On unmount/reset `disposeAll()`
 * releases them in one sweep, so nothing leaks across React StrictMode double
 * mounts or hot reloads. Disposing twice is harmless in Three.js, so modules may
 * also dispose things themselves.
 */
export interface Disposable {
  dispose(): void
}

export class DisposeBag {
  private items = new Set<Disposable>()

  track<T extends Disposable>(item: T): T {
    this.items.add(item)
    return item
  }

  disposeAll(): void {
    for (const item of this.items) {
      try {
        item.dispose()
      } catch {
        /* a pass whose renderer is already gone may throw; ignore */
      }
    }
    this.items.clear()
  }
}

/** Deterministic PRNG (mulberry32) so the city looks the same on every load. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
