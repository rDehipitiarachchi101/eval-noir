import { useEffect, useState } from 'react'
import { CLUSTERS, MAX_WEEKS, advanceWeek, ciSeconds, discoveryDelay, initialSim, leak, weeklySpend, type SimState } from '../eval/ratchet'
import { RATCHET_CHECKS } from '../eval/checks'
import { Code, Section } from './common'

/** District V: the engineering loop. Production → open evals → clusters → triage → closed checks → CI. */

const STAGES = [
  { k: 'open', t: 'Production traces', d: '20k agent runs / week' },
  { k: 'open', t: 'Sample', d: 'stratified by task type' },
  { k: 'open', t: 'Open evals', d: 'judge: trajectory, rubric, grounding' },
  { k: 'open', t: 'Cluster', d: 'embed failure labels, group' },
  { k: 'human', t: 'Human triage', d: 'name it, decide the fix' },
  { k: 'closed', t: 'Closed check', d: 'assertion + fixture' },
  { k: 'closed', t: 'CI gate', d: 'blocks the merge' },
]

export function Foundry({ sim, setSim, onPromote }: { sim: SimState; setSim: (f: (s: SimState) => SimState) => void; onPromote: (id: string) => void }) {
  const [auto, setAuto] = useState(false)
  // stops by itself at the last week; only Reset goes back a week, and it turns auto off
  const running = auto && sim.week < MAX_WEEKS

  useEffect(() => {
    if (!running) return
    const t = setTimeout(() => setSim(advanceWeek), 1100)
    return () => clearTimeout(t)
  }, [running, sim.week, setSim])

  const last = sim.history[sim.history.length - 1]
  const peak = Math.max(30, ...sim.history.map((h) => h.escaped))
  const live = CLUSTERS.filter((c) => c.appears <= sim.week)
  const unknownLeak = live.filter((c) => sim.discovered[c.id] === undefined).reduce((a, c) => a + leak(c, sim), 0)
  const closedCount = 4 + sim.promoted.filter((id) => CLUSTERS.find((c) => c.id === id)?.mode === 'closed').length

  return (
    <div className="district">
      <p className="lede">
        Open evals <strong>discover</strong> failures; closed evals <strong>lock them out</strong>. Every pattern you can pin down gets ratcheted into a cheap,
        deterministic check, while open evals keep sampling production for the next unknown.
      </p>

      <div className="pipeline" aria-label="Ratchet loop">
        {STAGES.map((s, i) => (
          <div key={s.t} className={`stage ${s.k}`} style={{ animationDelay: `${i * 0.35}s` }}>
            <b>{s.t}</b>
            <span>{s.d}</span>
          </div>
        ))}
        <div className="loopback">open evals keep sampling for novel failure modes ↺</div>
      </div>

      <Section title={`Simulation · week ${sim.week} of ${MAX_WEEKS}`}>
        <div className="sim-controls">
          <label className="slider">
            <span>
              Open-eval sampling <b>{Math.round(sim.sampling * 100)}%</b> · finds new modes after {discoveryDelay(sim.sampling)} wk
            </span>
            <input type="range" min={1} max={20} step={1} value={Math.round(sim.sampling * 100)} onChange={(e) => setSim((s) => ({ ...s, sampling: Number(e.target.value) / 100 }))} />
          </label>
          <div className="btns">
            <button type="button" className="primary" disabled={sim.week >= MAX_WEEKS} onClick={() => setSim(advanceWeek)}>
              Advance a week
            </button>
            <button type="button" className="ghost" disabled={sim.week >= MAX_WEEKS} onClick={() => setAuto(!running)} aria-pressed={running}>
              {running ? 'Pause' : 'Auto-run'}
            </button>
            <button type="button" className="ghost" onClick={() => { setAuto(false); setSim(() => initialSim()) }}>
              Reset
            </button>
          </div>
        </div>

        <div className="tiles">
          <div className="tile">
            <span>Escaped incidents</span>
            <b className={last && last.escaped > 20 ? 'bad' : ''}>{last ? last.escaped : '–'}</b>
            <em>this week</em>
          </div>
          <div className="tile">
            <span>Open-eval spend</span>
            <b>${Math.round(weeklySpend(sim))}</b>
            <em>per week</em>
          </div>
          <div className="tile">
            <span>Closed checks</span>
            <b>{closedCount}</b>
            <em>CI {ciSeconds(sim)}s</em>
          </div>
        </div>

        <div className="bars" role="img" aria-label="Escaped incidents per week">
          {Array.from({ length: MAX_WEEKS }, (_, k) => {
            const h = sim.history[k]
            return (
              <div className="bar" key={k}>
                <div className="bar-fill" style={{ height: h ? `${(h.escaped / peak) * 100}%` : '0%' }}>
                  {h && <span>{Math.round(h.escaped)}</span>}
                </div>
                <em>w{k + 1}</em>
              </div>
            )
          })}
        </div>
        <p className="small">Escaped incidents per week: failures that reached users. Undiscovered modes leak at full rate; ratcheted ones almost stop.</p>
      </Section>

      <Section title="Failure clusters">
        {sim.week === 0 && <p className="small">Advance a week to start sampling production.</p>}
        {unknownLeak > 0 && (
          <div className="cluster unknown">
            <b>Undiscovered failure modes</b>
            <span>leaking ~{Math.round(unknownLeak)} incidents / week. Raise sampling to find them sooner.</span>
          </div>
        )}
        {live
          .filter((c) => sim.discovered[c.id] !== undefined)
          .map((c) => {
            const done = sim.promoted.includes(c.id)
            const rc = RATCHET_CHECKS[c.id]
            return (
              <div key={c.id} className={`cluster ${done ? 'done' : ''} ${c.mode}`}>
                <div className="cl-head">
                  <b>{c.name}</b>
                  <span className="mini">found w{sim.discovered[c.id]} · {c.perWeek}/wk</span>
                </div>
                <p className="cl-ex">e.g. {c.example}</p>
                <p className="small">Triage: {c.triage}</p>
                {done ? (
                  <div className="cl-done">
                    {c.mode === 'closed' ? `✓ ${c.checkName} runs in CI on every commit` : `✓ ${c.checkName}: stays open and judge-graded, on purpose`}
                    {rc && <span> · now live in the Eval Lab as {rc.id}</span>}
                  </div>
                ) : (
                  <button type="button" className={c.mode === 'closed' ? 'primary' : 'ghost'} onClick={() => onPromote(c.id)}>
                    {c.mode === 'closed' ? `Ratchet into closed check → ${c.checkName}` : `Add to hard open suite → ${c.checkName}`}
                  </button>
                )}
                {done && rc && <Code label={`${rc.id} · ${rc.name}`}>{rc.howto}</Code>}
              </div>
            )
          })}
      </Section>

      <Section title="What to take away">
        <ol className="rules">
          <li>Open evals cost per sample, so the sampling rate is a dial between discovery speed and spend.</li>
          <li>Ratcheting turns an expensive, sampled signal into a free check on every commit, and stops the bug from returning.</li>
          <li>Not everything should be ratcheted. Subjective qualities like refusal calibration stay in a calibrated open suite.</li>
          <li>The closed suite only ever grows. Keep it fast by pinning fixtures, not by deleting checks.</li>
        </ol>
      </Section>
    </div>
  )
}
