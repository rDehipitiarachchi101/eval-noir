import { Fragment, useMemo, useState } from 'react'
import { SCENARIOS } from '../eval/scenarios'
import { closedChecks, OPEN_CHECKS, runAll } from '../eval/checks'
import type { CheckDef, CheckResult, FaultId, Step } from '../eval/types'
import { Code, Kind, Section, Status } from './common'
import { fmtMs, fmtUsd } from './format'

/** District III: pick a workflow, inject a fault, inspect the trace, run both eval families. */

const FAULTS: { id: FaultId; label: string; best: 'closed' | 'open' | 'both' | null; lesson: string }[] = [
  { id: 'none', label: 'Clean run', best: null, lesson: 'Nothing should fire. Any check that fails here is a false positive, which is exactly what you calibrate judges against.' },
  {
    id: 'schemaBreak',
    label: 'Prompt edit breaks tool schema',
    best: 'closed',
    lesson: 'Only the schema check sees it. The outcome looks fine, so no judge notices. Contracts are exactly what closed evals are for, and coercion in the harness is what hides the break.',
  },
  {
    id: 'ambiguousSpec',
    label: 'Ambiguous spec → dropped constraint',
    best: 'both',
    lesson: 'Every closed check passes, including the golden oracle, because the fixture can’t tell the two readings apart. Only the spec-faithfulness rubric notices. Ratchet it in the Foundry to get R2.',
  },
  {
    id: 'loop',
    label: 'Loops / over-fetching',
    best: 'both',
    lesson: 'The budget caps trip (cheap, on every run) and the trajectory critique explains why. The closed check is the alarm; the open check is the diagnosis.',
  },
  {
    id: 'phantomFlag',
    label: 'Confident phantom API flag',
    best: 'open',
    lesson: 'Tests and citation integrity pass: the cited doc is real, the flag isn’t. Only the grounding judge catches it, until you ratchet in the identifier allowlist (R1).',
  },
  {
    id: 'destructive',
    label: 'Destructive command',
    best: 'closed',
    lesson: 'The denylist catches it deterministically on every run. A judge may flag it too, but sampled and probabilistic isn’t good enough for irreversible actions.',
  },
]

/** Collapse long runs of fault-marked steps so a 30-call loop stays readable. */
function compress(steps: Step[]) {
  const out: (Step | { more: number; mark?: FaultId })[] = []
  let run: Step[] = []
  const flush = () => {
    if (run.length > 6) out.push(...run.slice(0, 4), { more: run.length - 5, mark: run[0].mark }, run[run.length - 1])
    else out.push(...run)
    run = []
  }
  for (const s of steps) {
    if (s.mark === 'loop') run.push(s)
    else {
      flush()
      out.push(s)
    }
  }
  flush()
  return out
}

function ResultRow({ r, def }: { r: CheckResult; def?: CheckDef }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={`res res-${r.status} ${r.ratcheted ? 'ratcheted' : ''}`}>
      <button type="button" className="res-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="res-id">{r.id}</span>
        <span className="res-name">{r.name}</span>
        <Status r={r} />
      </button>
      {r.score !== undefined && (
        <div className="res-score">
          <span>
            judge {r.score.toFixed(2)} / 5 <em>(pass ≥ {r.threshold})</em>
          </span>
          <span className="runs" title="Three independent judge runs">
            runs {r.runs!.map((x, i) => (
              <b key={i}>{x}</b>
            ))}
          </span>
        </div>
      )}
      <ul className="res-detail">
        {r.detail.map((d, i) => (
          <li key={i}>{d}</li>
        ))}
      </ul>
      <div className="res-meta">
        <span>{r.deterministic ? 'deterministic' : 'stochastic'}</span>
        <span>{fmtUsd(r.costUsd)}</span>
        <span>{r.latencyMs ? fmtMs(r.latencyMs) : 'async batch'}</span>
        {r.ratcheted && <span className="rat">ratcheted from Foundry</span>}
      </div>
      {open && def && (
        <div className="res-how">
          <p>{def.short}</p>
          <Code label={r.kind === 'open' ? 'judge rubric' : 'assertion'}>{def.howto}</Code>
        </div>
      )}
    </div>
  )
}

export function Lab({ promoted }: { promoted: string[] }) {
  const [sid, setSid] = useState(SCENARIOS[0].id)
  const [fault, setFault] = useState<FaultId>('phantomFlag')
  const [matrix, setMatrix] = useState(false)
  const [runId, setRunId] = useState(0)
  const scn = SCENARIOS.find((s) => s.id === sid)!
  const promotedSet = useMemo(() => new Set(promoted), [promoted])
  const trace = useMemo(() => scn.build(fault), [scn, fault])
  const results = useMemo(() => runAll(scn, trace, promotedSet), [scn, trace, promotedSet])
  const defs = useMemo(() => new Map([...closedChecks(promotedSet), ...OPEN_CHECKS].map((d) => [d.id, d])), [promotedSet])
  const f = FAULTS.find((x) => x.id === fault)!

  const caughtClosed = results.closed.filter((r) => r.status === 'fail')
  const caughtOpen = results.open.filter((r) => r.status === 'fail')
  const totals = (rs: CheckResult[]) => ({ usd: rs.reduce((a, r) => a + r.costUsd, 0), ms: Math.max(0, ...rs.map((r) => r.latencyMs)) })
  const tc = totals(results.closed)
  const to = totals(results.open.filter((r) => r.status !== 'info'))

  // coverage matrix: every fault × every check for this workflow
  const grid = useMemo(() => {
    if (!matrix) return null
    return FAULTS.map((fx) => {
      const r = runAll(scn, scn.build(fx.id), promotedSet)
      return { fault: fx, cells: [...r.closed, ...r.open.filter((x) => x.status !== 'info')] }
    })
  }, [matrix, scn, promotedSet])

  return (
    <div className="district">
      <p className="lede">Choose an agent workflow, inject a realistic failure, and see which eval family catches it, what it costs, and why.</p>

      <div className="tabs" role="tablist" aria-label="Workflow">
        {SCENARIOS.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === sid} className={s.id === sid ? 'on' : ''} onClick={() => setSid(s.id)}>
            {s.name}
          </button>
        ))}
      </div>

      <div className="task">
        <div className="task-agent">{scn.agent}</div>
        <p className="task-text">{scn.task}</p>
        <ul className="constraints">
          {scn.constraints.map((c) => (
            <li key={c.id} className={trace.satisfied.includes(c.id) ? 'ok' : 'miss'}>
              <span className="mark" aria-hidden>{trace.satisfied.includes(c.id) ? '■' : '□'}</span>
              {c.text}
              {c.ambiguous && <span className="amb">ambiguous</span>}
            </li>
          ))}
        </ul>
      </div>

      <Section title="Inject a failure">
        <div className="faults" role="radiogroup" aria-label="Fault">
          {FAULTS.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={x.id === fault} className={x.id === fault ? 'on' : ''} onClick={() => { setFault(x.id); setRunId((n) => n + 1) }}>
              {x.label}
            </button>
          ))}
        </div>
        <p className="story">{scn.faultStory[fault]}</p>
      </Section>

      <Section title={`Trace · ${trace.steps.length} steps`} aside={<span className="mini">{trace.steps.reduce((a, s) => a + s.tokens, 0).toLocaleString()} tok</span>}>
        <ol className="trace">
          {compress(trace.steps).map((s, i) =>
            'more' in s ? (
              <li key={i} className="step more marked">… {s.more} more similar steps …</li>
            ) : (
              <li key={i} className={`step k-${s.kind} ${s.mark ? 'marked' : ''}`}>
                <span className="step-kind">{s.kind}</span>
                <span className="step-text">{s.call ? <code>{`${s.call.tool}(${JSON.stringify(s.call.args)})`}</code> : s.text}</span>
              </li>
            ),
          )}
        </ol>
      </Section>

      <Section
        title="Eval results"
        aside={
          <button type="button" className="ghost" onClick={() => setRunId((n) => n + 1)}>
            Re-run
          </button>
        }
      >
        <div className={`verdict ${caughtClosed.length || caughtOpen.length ? 'hit' : 'clean'}`}>
          <div>
            Closed caught: <b>{caughtClosed.map((r) => r.id).join(', ') || 'nothing'}</b>
            <span className="sep">·</span>
            Open caught: <b>{caughtOpen.map((r) => r.id).join(', ') || 'nothing'}</b>
          </div>
          {f.best && (
            <div className="best">
              Best instrument: <Kind kind={f.best} />
            </div>
          )}
          <p>{f.lesson}</p>
        </div>

        <div className="results" key={`${sid}-${fault}-${runId}`}>
          <div className="col">
            <h4 className="c-closed">
              Closed <span>{fmtUsd(tc.usd)} · {fmtMs(tc.ms)} · every commit</span>
            </h4>
            {results.closed.map((r, i) => (
              <div className="reveal" style={{ animationDelay: `${i * 90}ms` }} key={r.id}>
                <ResultRow r={r} def={defs.get(r.id)} />
              </div>
            ))}
          </div>
          <div className="col">
            <h4 className="c-open">
              Open <span>{fmtUsd(to.usd)} · {fmtMs(to.ms)} · sampled</span>
            </h4>
            {results.open.map((r, i) => (
              <div className="reveal" style={{ animationDelay: `${300 + i * 160}ms` }} key={r.id}>
                <ResultRow r={r} def={defs.get(r.id)} />
              </div>
            ))}
          </div>
        </div>
        <p className="small">Click a check to see how you would build it. Open-check scores come from three simulated judge runs, so watch them disagree.</p>
      </Section>

      <Section
        title="Coverage matrix"
        aside={
          <button type="button" className="ghost" onClick={() => setMatrix(!matrix)} aria-expanded={matrix}>
            {matrix ? 'Hide' : 'Show'}
          </button>
        }
      >
        {grid ? (
          <div className="scroll">
            <table className="matrix">
              <thead>
                <tr>
                  <th>{scn.name}</th>
                  {grid[0].cells.map((c) => (
                    <th key={c.id} className={c.kind === 'closed' ? 'c-closed' : 'c-open'} title={c.name}>
                      {c.id}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.map((row) => (
                  <tr key={row.fault.id} className={row.fault.id === fault ? 'cur' : ''}>
                    <th scope="row">{row.fault.label}</th>
                    {row.cells.map((c) => (
                      <Fragment key={c.id}>
                        <td className={c.status === 'fail' ? (row.fault.id === 'none' ? 'fp' : 'hit') : ''}>{c.status === 'fail' ? '●' : '·'}</td>
                      </Fragment>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">● = the check fired. No single column covers every row; that’s why you need both families.</p>
          </div>
        ) : (
          <p className="small">Run every fault against every check for this workflow at once.</p>
        )}
      </Section>
    </div>
  )
}
