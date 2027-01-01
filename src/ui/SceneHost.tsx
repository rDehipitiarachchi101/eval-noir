import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CityScene } from '../scene/CityScene'
import type { DistrictId } from '../districts'

type Props = { ready: boolean; onReady: (s: CityScene | null) => void; onPick: (id: DistrictId) => void }

/**
 * Mounts the WebGL city and hands the imperative CityScene to the parent.
 * The import is dynamic so the 3D engine ships as its own file and the lessons
 * don't wait for it. Loading is async, so the cleanup sets `cancelled` as well as
 * calling dispose(): StrictMode's dev double-mount and HMR then never leave a second
 * city, GPU resources or listeners behind.
 */
export function SceneHost({ ready, onReady, onPick }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const pickRef = useRef(onPick)
  const readyRef = useRef(onReady)
  const [failed, setFailed] = useState<string | null>(null)

  // keep the latest callbacks without listing them as deps below, which would rebuild the city
  useLayoutEffect(() => {
    pickRef.current = onPick
    readyRef.current = onReady
  })

  useEffect(() => {
    const el = ref.current!
    let scene: CityScene | null = null
    let cancelled = false
    const start = async () => {
      let City: typeof CityScene
      try {
        City = (await import('../scene/CityScene')).CityScene
      } catch (e) {
        console.error(e)
        if (!cancelled) setFailed('The 3D city couldn’t be loaded. Reload the page to try again. All the lessons still work.')
        return
      }
      // Building the city blocks the page, so let the browser paint the lessons first:
      // the frame callback runs just before a paint, the timeout just after it.
      await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)))
      if (cancelled) return
      try {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        let quality: 'high' | 'low' = 'high'
        try {
          if (localStorage.getItem('evalnoir.quality') === 'low') quality = 'low'
        } catch {
          /* storage unavailable */
        }
        scene = new City(el, { onPick: (id) => pickRef.current(id), reducedMotion: reduced, quality })
        readyRef.current(scene)
      } catch (e) {
        const detail = e instanceof Error ? e.message : String(e)
        setFailed(`The 3D city needs WebGL2, which isn’t available here (${detail}). All the lessons still work.`)
      }
    }
    void start()
    return () => {
      cancelled = true
      readyRef.current(null)
      scene?.dispose()
    }
  }, [])

  // one message at a time: a failure replaces the loading note
  const note = failed ?? (ready ? null : 'Loading the city…')

  return (
    <div className="scene" ref={ref}>
      {note && <div className="scene-note">{note}</div>}
    </div>
  )
}
