import { useEffect, useRef, useState } from 'react'
import { CityScene } from '../scene/CityScene'
import type { DistrictId } from '../districts'

/**
 * Mounts the WebGL city and hands the imperative CityScene to the parent.
 * The effect's cleanup calls dispose(), so StrictMode's dev double-mount and HMR
 * both leave no GPU resources or listeners behind.
 */
export function SceneHost({ onReady, onPick }: { onReady: (s: CityScene | null) => void; onPick: (id: DistrictId) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const pickRef = useRef(onPick)
  pickRef.current = onPick
  const readyRef = useRef(onReady)
  readyRef.current = onReady
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    const el = ref.current!
    let scene: CityScene | null = null
    try {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      let quality: 'high' | 'low' = 'high'
      try {
        if (localStorage.getItem('evalnoir.quality') === 'low') quality = 'low'
      } catch {
        /* storage unavailable */
      }
      scene = new CityScene(el, { onPick: (id) => pickRef.current(id), reducedMotion: reduced, quality })
      readyRef.current(scene)
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
    return () => {
      readyRef.current(null)
      scene?.dispose()
    }
  }, [])

  return (
    <div className="scene" ref={ref}>
      {failed && (
        <div className="scene-fail">
          The 3D city needs WebGL2, which isn’t available here ({failed}). All the lessons still work.
        </div>
      )}
    </div>
  )
}
