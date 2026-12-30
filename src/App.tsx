import { useCallback, useEffect, useRef, useState } from 'react'
import { SceneHost } from './ui/SceneHost'
import { Concepts } from './ui/Concepts'
import { Lab } from './ui/Lab'
import { Workshop } from './ui/Workshop'
import { Tribunal } from './ui/Tribunal'
import { Foundry } from './ui/Foundry'
import { DISTRICTS, type DistrictId } from './districts'
import type { CityScene, Highlight, Quality } from './scene/CityScene'
import { initialSim, isSimState, type SimState } from './eval/ratchet'
import { load, loadSaved, store } from './storage'

const ids = DISTRICTS.map((d) => d.id) as string[]
const fromHash = (): DistrictId | null => {
  const h = location.hash.slice(1)
  return ids.includes(h) ? (h as DistrictId) : null
}

// bump the version if the simulation rules change while the cluster ids stay the same
const SAVED_SIM = 'evalnoir.foundry.v1'

export default function App() {
  const [district, setDistrict] = useState<DistrictId | null>(fromHash)
  const [panelOpen, setPanelOpen] = useState(true)
  const [uiHidden, setUiHidden] = useState(false)
  const [quality, setQuality] = useState<Quality>(() => {
    try {
      return localStorage.getItem('evalnoir.quality') === 'low' ? 'low' : 'high'
    } catch {
      return 'high'
    }
  })
  // display settings, remembered between visits; anything but 'off' means on
  const [motion, setMotion] = useState(() => load('evalnoir.motion') !== 'off')
  const [grain, setGrain] = useState(() => load('evalnoir.grain') !== 'off')
  const [rain, setRain] = useState(() => load('evalnoir.rain') !== 'off')
  const [reflections, setReflections] = useState(() => load('evalnoir.reflections') !== 'off')
  const [glare, setGlare] = useState(() => load('evalnoir.glare') !== 'off')
  const [sim, setSim] = useState<SimState>(() => loadSaved(SAVED_SIM, isSimState, initialSim))
  const [wide, setWide] = useState(() => window.innerWidth > 900)
  // the city loads after the lessons, so it can arrive late or not at all
  const [cityReady, setCityReady] = useState(false)
  const scene = useRef<CityScene | null>(null)
  const labels = useRef(new Map<DistrictId, HTMLElement>())
  // latest display settings, applied when the scene (re)mounts
  const settings = useRef({ quality, motion, grain, rain, reflections, glare, shift: panelOpen && !uiHidden && wide })
  settings.current = { quality, motion, grain, rain, reflections, glare, shift: panelOpen && !uiHidden && wide }
  const highlight = useRef<Highlight>(null)

  const go = useCallback((id: DistrictId | null) => {
    setDistrict(id)
    setPanelOpen(true)
  }, [])

  // scene ready → register labels, sync settings, frame the current district
  const onReady = useCallback(
    (s: CityScene | null) => {
      scene.current = s
      setCityReady(!!s)
      if (!s) return
      for (const [id, el] of labels.current) s.setLabel(id, el)
      s.setQuality(settings.current.quality)
      s.setMotion(settings.current.motion)
      s.setGrain(settings.current.grain)
      s.setRain(settings.current.rain)
      s.setReflections(settings.current.reflections)
      s.setGlare(settings.current.glare)
      s.setFrameShift(settings.current.shift)
      s.setHighlight(highlight.current)
      s.focus(fromHash(), true)
    },
    [],
  )

  // district ↔ URL hash ↔ camera
  useEffect(() => {
    const want = district ? `#${district}` : ''
    if (location.hash !== want) history.replaceState(null, '', want || location.pathname + location.search)
    scene.current?.focus(district)
  }, [district])
  useEffect(() => {
    const onHash = () => setDistrict(fromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const onResize = () => setWide(window.innerWidth > 900)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => scene.current?.setFrameShift(panelOpen && !uiHidden && wide), [panelOpen, uiHidden, wide])
  useEffect(() => {
    scene.current?.setQuality(quality)
    store('evalnoir.quality', quality)
  }, [quality])
  useEffect(() => {
    scene.current?.setMotion(motion)
    store('evalnoir.motion', motion ? 'on' : 'off')
  }, [motion])
  useEffect(() => {
    scene.current?.setGrain(grain)
    store('evalnoir.grain', grain ? 'on' : 'off')
  }, [grain])
  useEffect(() => {
    scene.current?.setRain(rain)
    store('evalnoir.rain', rain ? 'on' : 'off')
  }, [rain])
  useEffect(() => {
    scene.current?.setReflections(reflections)
    store('evalnoir.reflections', reflections ? 'on' : 'off')
  }, [reflections])
  useEffect(() => {
    scene.current?.setGlare(glare)
    store('evalnoir.glare', glare ? 'on' : 'off')
  }, [glare])

  useEffect(() => store(SAVED_SIM, JSON.stringify(sim)), [sim])

  // global keys: 0–4 districts, H hide UI, Esc collapse panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '0') go(null)
      const n = Number(e.key)
      if (n >= 1 && n <= DISTRICTS.length) go(DISTRICTS[n - 1].id)
      if (e.key.toLowerCase() === 'h') setUiHidden((v) => !v)
      if (e.key === 'Escape') setPanelOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  const onHighlight = useCallback((h: Highlight) => {
    highlight.current = h
    scene.current?.setHighlight(h)
  }, [])
  const onPromote = useCallback((id: string) => {
    setSim((s) => (s.promoted.includes(id) ? s : { ...s, promoted: [...s.promoted, id] }))
    scene.current?.pulse('foundry')
    setTimeout(() => scene.current?.pulse('lab'), 700)
  }, [])

  const cur = DISTRICTS.find((d) => d.id === district)

  return (
    <div className={`app ${uiHidden ? 'ui-hidden' : ''} ${panelOpen ? 'panel-open' : 'panel-closed'}`}>
      <SceneHost ready={cityReady} onReady={onReady} onPick={go} />

      {/* landmark labels, positioned every frame by CityScene.placeLabels(); hidden until there is a city to place them on */}
      <div className="labels" hidden={!cityReady} aria-hidden={uiHidden}>
        {DISTRICTS.map((d) => (
          <button
            key={d.id}
            type="button"
            className={`lm-label ${district === d.id ? 'on' : ''}`}
            ref={(el) => {
              if (el) labels.current.set(d.id, el)
              else labels.current.delete(d.id)
              scene.current?.setLabel(d.id, el)
            }}
            onClick={() => go(d.id)}
          >
            <span className="lm-num">{d.numeral}</span>
            {d.name}
          </button>
        ))}
      </div>

      <header className="top">
        <button type="button" className="brand" onClick={() => go(null)}>
          <span className="brand-name">Eval Noir</span>
          <span className="brand-sub">Closed &amp; open evals for agent engineers</span>
        </button>
        <div className="settings" role="group" aria-label="Display settings">
          <button type="button" aria-pressed={quality === 'high'} onClick={() => setQuality(quality === 'high' ? 'low' : 'high')}>
            {quality === 'high' ? 'High quality' : 'Low quality'}
          </button>
          <button type="button" aria-pressed={grain} onClick={() => setGrain(!grain)}>
            Grain
          </button>
          <button type="button" aria-pressed={rain} onClick={() => setRain(!rain)}>
            Rain
          </button>
          <button type="button" aria-pressed={reflections} onClick={() => setReflections(!reflections)} title="Wet-street and glossy reflections">
            Reflections
          </button>
          <button type="button" aria-pressed={glare} onClick={() => setGlare(!glare)} title="Bloom halo around lights and neon">
            Glare
          </button>
          <button type="button" aria-pressed={motion} onClick={() => setMotion(!motion)}>
            Motion
          </button>
          <button type="button" onClick={() => setUiHidden(true)} title="Hide the interface (H)">
            Hide UI
          </button>
        </div>
      </header>

      {uiHidden && (
        <button type="button" className="show-ui" onClick={() => setUiHidden(false)}>
          Show UI (H)
        </button>
      )}

      <aside className="panel" aria-label={cur ? cur.name : 'Overview'}>
        <div className="panel-cap" aria-hidden />
        <div className="panel-head">
          <div>
            <div className="panel-kicker">{cur ? `District ${cur.numeral} · ${cur.landmark}` : 'Overview'}</div>
            <h2>{cur ? cur.name : 'A city of evals'}</h2>
          </div>
          <button type="button" className="collapse" onClick={() => setPanelOpen(false)} aria-label="Collapse panel">
            ✕
          </button>
        </div>
        <div className="panel-body">
          {!cur && (
            <div className="district">
              <p className="lede">
                You ship agents that edit code, answer from docs and query warehouses. This city teaches you to prove they work, using two kinds of
                evaluation that do different jobs. Follow the districts in order: learn the ideas, build a suite yourself, then sharpen your judgment.
              </p>
              <div className="dcards">
                {DISTRICTS.map((d) => (
                  <button key={d.id} type="button" className="dcard" onClick={() => go(d.id)}>
                    <span className="dnum">{d.numeral}</span>
                    <span>
                      <b>{d.name}</b>
                      <em>{d.blurb}</em>
                      <i>After this you can: {d.outcome}</i>
                    </span>
                  </button>
                ))}
              </div>
              <p className="small">
                Drag to orbit, right-drag or two fingers to pan, scroll to zoom. Click a tower to fly there. Keys: 1–5 districts, 0 overview, H hide the interface.
              </p>
            </div>
          )}
          {/* All districts stay mounted so their state survives navigation. */}
          <div hidden={district !== 'concepts'}>
            <Concepts onHighlight={onHighlight} />
          </div>
          <div hidden={district !== 'workshop'}>
            <Workshop />
          </div>
          <div hidden={district !== 'lab'}>
            <Lab promoted={sim.promoted} />
          </div>
          <div hidden={district !== 'tribunal'}>
            <Tribunal active={district === 'tribunal' && panelOpen && !uiHidden} />
          </div>
          <div hidden={district !== 'foundry'}>
            <Foundry sim={sim} setSim={setSim} onPromote={onPromote} />
          </div>
        </div>
      </aside>

      {!panelOpen && (
        <button type="button" className="panel-tab" onClick={() => setPanelOpen(true)}>
          Open {cur ? cur.name : 'guide'}
        </button>
      )}

      <nav className="dnav" aria-label="Districts">
        <button type="button" className={!district ? 'on' : ''} onClick={() => go(null)}>
          <span className="dn">0</span>
          <span className="dl">Overview</span>
        </button>
        {DISTRICTS.map((d) => (
          <button key={d.id} type="button" className={district === d.id ? 'on' : ''} onClick={() => go(d.id)}>
            <span className="dn">{d.numeral}</span>
            <span className="dl">{d.name.replace('The ', '')}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
