import { useEffect, useState } from 'react'
import { CHALLENGES, type Verdict } from '../eval/challenges'
import { Code, Kind } from './common'

/** District III: decision mode. Classify each failure mode, get the reasoning and an instrumentation sketch. */

const OPTIONS: { v: Verdict; label: string; key: string }[] = [
  { v: 'closed', label: 'Closed eval', key: 'c' },
  { v: 'open', label: 'Open eval', key: 'o' },
  { v: 'both', label: 'Both, in sequence', key: 'b' },
]

type Mark = 'right' | 'partial' | 'wrong'

export function Tribunal({ active }: { active: boolean }) {
  const [i, setI] = useState(0)
  const [picks, setPicks] = useState<(Verdict | null)[]>(() => CHALLENGES.map(() => null))
  const done = i >= CHALLENGES.length
  const card = CHALLENGES[Math.min(i, CHALLENGES.length - 1)]
  const pick = picks[i] ?? null

  const grade = (k: number): Mark | null => {
    const p = picks[k]
    if (!p) return null
    const c = CHALLENGES[k]
    return p === c.answer ? 'right' : c.accept?.includes(p) ? 'partial' : 'wrong'
  }
  const score = picks.reduce((a, _, k) => a + (grade(k) === 'right' ? 1 : grade(k) === 'partial' ? 0.5 : 0), 0)

  const choose = (v: Verdict) => {
    if (pick || done) return
    setPicks((ps) => ps.map((x, k) => (k === i ? v : x)))
  }
  const next = () => setI((n) => Math.min(CHALLENGES.length, n + 1))
  const restart = () => {
    setPicks(CHALLENGES.map(() => null))
    setI(0)
  }

  // keyboard: C / O / B to answer, N or Enter for the next case (only while this district is open)
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey) return
      const o = OPTIONS.find((x) => x.key === e.key.toLowerCase())
      if (o) choose(o.v)
      if ((e.key === 'n' || e.key === 'Enter') && pick) next()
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
                  {picks[k] !== c.answer && picks[k] && <span className="rv-you">you: {picks[k]}</span>}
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
    </div>
  )
}
