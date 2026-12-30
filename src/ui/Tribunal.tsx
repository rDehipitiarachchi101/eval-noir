import { useEffect, useState } from 'react'
import { CHALLENGES, type Verdict } from '../eval/challenges'
import { loadSaved, store } from '../storage'
import { Code, Kind } from './common'

/** District IV: decision mode. Classify each failure mode, get the reasoning and an instrumentation sketch. */

const OPTIONS: { v: Verdict; label: string; key: string }[] = [
  { v: 'closed', label: 'Closed eval', key: 'c' },
  { v: 'open', label: 'Open eval', key: 'o' },
  { v: 'both', label: 'Both, in sequence', key: 'b' },
]

type Mark = 'right' | 'partial' | 'wrong'

interface Run {
  /** position in CHALLENGES; one past the end shows the verdicts */
  i: number
  /** card id → answer, null until answered */
  picks: Record<string, Verdict | null>
}

// bump the version if a card's meaning changes while its id stays the same
const SAVED_RUN = 'evalnoir.tribunal.v1'
const freshRun = (): Run => ({ i: 0, picks: Object.fromEntries(CHALLENGES.map((c) => [c.id, null])) })

/** A save must match today's cards exactly, so one from an older set of cards starts fresh. */
function isRun(v: unknown): v is Run {
  if (typeof v !== 'object' || v === null) return false
  const { i, picks } = v as Partial<Run>
  if (!Number.isInteger(i) || i! < 0 || i! > CHALLENGES.length) return false
  if (typeof picks !== 'object' || picks === null || Object.keys(picks).length !== CHALLENGES.length) return false
  return CHALLENGES.every((c) => Object.hasOwn(picks, c.id) && (picks[c.id] === null || OPTIONS.some((o) => o.v === picks[c.id])))
}

export function Tribunal({ active }: { active: boolean }) {
  const [run, setRun] = useState<Run>(() => loadSaved(SAVED_RUN, isRun, freshRun))
  useEffect(() => store(SAVED_RUN, JSON.stringify(run)), [run])
  const { i, picks } = run
  const setI = (n: number) => setRun((r) => ({ ...r, i: n }))
  const done = i >= CHALLENGES.length
  const card = CHALLENGES[Math.min(i, CHALLENGES.length - 1)]
  const pick = done ? null : picks[card.id]

  const grade = (k: number): Mark | null => {
    const c = CHALLENGES[k]
    const p = picks[c.id]
    if (!p) return null
    return p === c.answer ? 'right' : c.accept?.includes(p) ? 'partial' : 'wrong'
  }
  const score = CHALLENGES.reduce((a, _, k) => a + (grade(k) === 'right' ? 1 : grade(k) === 'partial' ? 0.5 : 0), 0)

  const choose = (v: Verdict) => {
    if (pick || done) return
    setRun((r) => ({ ...r, picks: { ...r.picks, [card.id]: v } }))
  }
  const next = () => setRun((r) => ({ ...r, i: Math.min(CHALLENGES.length, r.i + 1) }))
  const restart = () => setRun(freshRun())

  // keyboard: C / O / B to answer, N or Enter for the next case (only while this district is open)
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey) return
      const o = OPTIONS.find((x) => x.key === e.key.toLowerCase())
      if (o) choose(o.v)
      // Enter already clicks a focused button; moving on as well would skip a card or undo the click
      const onButton = e.target instanceof Element && e.target.closest('.district button:not(:disabled)')
      if ((e.key === 'n' || (e.key === 'Enter' && !onButton)) && pick) next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (done) {
    return (
      <div className="district">
        <p className="lede">
          Verdicts are in: <strong>{score}</strong> of {CHALLENGES.length}. Partially right answers count half.
        </p>
        <ol className="review">
          {CHALLENGES.map((c, k) => (
            <li key={c.id} className={grade(k) ?? 'wrong'}>
              <button type="button" onClick={() => setI(k)}>
                <span className="rv-prompt">{c.prompt}</span>
                <span className="rv-ans">
                  <Kind kind={c.answer} />
                  {picks[c.id] !== c.answer && picks[c.id] && <span className="rv-you">you: {picks[c.id]}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="primary" onClick={restart}>
          Start over
        </button>
      </div>
    )
  }

  const g = grade(i)
  return (
    <div className="district">
      <div className="tri-top">
        <span>
          Case {i + 1} of {CHALLENGES.length}
        </span>
        <span>score {score}</span>
      </div>
      <div className="pips" aria-hidden>
        {CHALLENGES.map((c, k) => (
          <span key={c.id} className={`pip ${grade(k) ?? ''} ${k === i ? 'cur' : ''}`} />
        ))}
      </div>

      <article className="case">
        <div className="case-wf">{card.workflow}</div>
        <p className="case-prompt">{card.prompt}</p>
        <p className="small">Which eval catches this best?</p>
        <div className="choices">
          {OPTIONS.map((o) => (
            <button
              key={o.v}
              type="button"
              disabled={!!pick}
              className={`choice ${o.v} ${pick === o.v ? 'picked' : ''} ${pick && card.answer === o.v ? 'answer' : ''}`}
              onClick={() => choose(o.v)}
            >
              <span className="key">{o.key.toUpperCase()}</span>
              {o.label}
            </button>
          ))}
        </div>
      </article>

      {pick && g && (
        <div className={`ruling ${g}`} aria-live="polite">
          <div className="ruling-head">
            <strong>{g === 'right' ? 'Correct.' : g === 'partial' ? 'Defensible, but not the best answer.' : 'Not quite.'}</strong>
            <span>
              Best: <Kind kind={card.answer} />
            </span>
          </div>
          <p>{card.why}</p>
          <Code label="how to instrument it">{card.instrument}</Code>
          <div className="ruling-nav">
            {i > 0 && (
              <button type="button" className="ghost" onClick={() => setI(i - 1)}>
                Previous
              </button>
            )}
            <button type="button" className="primary" onClick={next}>
              {i === CHALLENGES.length - 1 ? 'See verdicts' : 'Next case'}
            </button>
          </div>
        </div>
      )}

      <button type="button" className="linkish" onClick={restart}>
        Start the Tribunal over
      </button>
    </div>
  )
}
