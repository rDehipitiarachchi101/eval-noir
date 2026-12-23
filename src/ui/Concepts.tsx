import { useState } from 'react'
import { Code, Section } from './common'
import type { Highlight } from '../scene/CityScene'
import { districtById } from '../districts'

/** District I: definitions, a side-by-side comparison, and the grader spectrum. */

const ROWS: [string, string, string][] = [
  ['Question it answers', 'Did we break anything we already know about?', 'How good is it, and what goes wrong that we haven’t seen yet?'],
  ['Inputs', 'Fixed dataset: golden inputs, expected outputs or properties', 'Real or simulated tasks, multi-turn trajectories, production samples'],
  ['Grader', 'Code: schema, regex, AST, execution, SQL/state diff, thresholds', 'LLM judge with a rubric, pairwise preference, human review'],
  ['Determinism', 'Same input → same verdict', 'Varies between runs; needs calibration and multiple samples'],
  ['Cost per run', '≈ $0 (CPU), ms to seconds', 'Judge tokens per item, plus human time'],
  ['Where it runs', 'Every commit, as a CI gate', 'Nightly, on samples, on hard suites, before releases'],
  ['Failure signal', 'Assertion with a diff', 'Score, rationale, and clusters of failure modes'],
  ['Blind spot', 'Anything you didn’t write a test for', 'Small regressions hidden in noise; cost limits coverage'],
]

interface Grader {
  name: string
  kind: 'closed' | 'open'
  det: number // 0..1 determinism
  cost: string
  when: string
  code: string
}
const GRADERS: Grader[] = [
  { name: 'Exact match', kind: 'closed', det: 1, cost: '~0', when: 'Classification, routing labels, extracted IDs.', code: `expect(router(q)).toBe('billing')` },
  { name: 'Regex / denylist', kind: 'closed', det: 1, cost: '~0', when: 'Forbidden commands, required disclaimers, format rules.', code: `expect(cmd).not.toMatch(/git\\s+push\\s+--force/)` },
  { name: 'Schema', kind: 'closed', det: 1, cost: '~0', when: 'Tool-call arguments, structured output contracts.', code: `expect(ajv.validate(schema, call.args)).toBe(true)` },
  { name: 'Code execution', kind: 'closed', det: 0.95, cost: 'seconds of CI', when: 'Coding agents: run the tests, type-check, lint, diff the API.', code: `const r = await sandbox.run('npm test'); expect(r.failed).toBe(0)` },
  { name: 'State / SQL diff', kind: 'closed', det: 0.95, cost: 'seconds', when: 'Data agents, side-effecting agents: compare result sets or end state.', code: `expect(hash(await run(sql, fixture))).toBe(GOLDEN)` },
  { name: 'Metric threshold', kind: 'closed', det: 0.85, cost: 'bench run', when: 'Latency p95, token budgets, step caps, retrieval recall@k on a fixed set.', code: `expect(p95(latencies)).toBeLessThan(2500)` },
  { name: 'Rubric judge', kind: 'open', det: 0.6, cost: '$0.01–0.05 / item', when: 'Faithfulness, completeness, spec adherence, tone; score per criterion.', code: `judge(rubric, task, output) → {score: 1..5, evidence}` },
  { name: 'Pairwise judge', kind: 'open', det: 0.55, cost: '2× items', when: 'Model upgrades and prompt changes: is B better than A? Randomise the order.', code: `winrate(judge, A, B, set) // swap positions to cancel bias` },
  { name: 'Human review', kind: 'open', det: 0.5, cost: 'minutes / item', when: 'Calibrating the judges, triaging clusters, high-stakes releases.', code: `queue(sample(traces, 50), labelers=2) → agreement κ` },
]

export function Concepts({ onHighlight }: { onHighlight: (h: Highlight) => void }) {
  const [g, setG] = useState(2)
  const sel = GRADERS[g]
  return (
    <div className="district">
      <p className="lede">
        <strong>Closed evals</strong> tell you whether you broke something you already know about. <strong>Open evals</strong> find the problems you didn’t know
        to test for. A healthy agent team runs both and keeps turning discoveries from the second into checks for the first.
      </p>

      <div className="twin">
        <article className="twin-card closed" onMouseEnter={() => onHighlight('closed')} onMouseLeave={() => onHighlight(null)} onFocus={() => onHighlight('closed')} onBlur={() => onHighlight(null)} tabIndex={0}>
          <div className="twin-tag">The Vault</div>
          <h3>Closed evals</h3>
          <p>Deterministic, bounded and grounded. A fixed set of inputs with known-good outputs or properties, graded by code.</p>
          <ul>
            <li>Golden datasets and regression suites for prompts, tools and routing</li>
            <li>Schema / JSON validation of tool calls</li>
            <li>Executed checks: unit tests, SQL result hashes, state diffs</li>
            <li>Hard limits: forbidden commands, token, step and latency budgets</li>
          </ul>
          <p className="twin-foot">Best at: catching regressions in CI, enforcing contracts, gating irreversible actions.</p>
        </article>
        <article className="twin-card open" onMouseEnter={() => onHighlight('open')} onMouseLeave={() => onHighlight(null)} onFocus={() => onHighlight('open')} onBlur={() => onHighlight(null)} tabIndex={0}>
          <div className="twin-tag">The Lens</div>
          <h3>Open evals</h3>
          <p>Open-ended and unbounded. Judges whole trajectories and outcomes where there is no single right answer.</p>
          <ul>
            <li>Multi-turn agent trajectories, ambiguous tasks, emergent tool paths</li>
            <li>Rubric scoring: helpfulness, faithfulness, refusal calibration, efficiency</li>
            <li>LLM-as-judge with calibrated rubrics; pairwise comparisons</li>
            <li>Production trace sampling, failure-mode clustering, human review</li>
          </ul>
          <p className="twin-foot">Best at: discovering new failure modes, measuring quality, comparing models.</p>
        </article>
      </div>
      <p className="hint">Hover a card to light its half of the Observatory: the sealed vault or the open lens.</p>

      <Section title="Side by side">
        <table className="cmp stack">
          <thead>
            <tr>
              <th />
              <th className="c-closed">Closed</th>
              <th className="c-open">Open</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([k, a, b]) => (
              <tr key={k}>
                <th scope="row">{k}</th>
                <td data-l="Closed">{a}</td>
                <td data-l="Open">{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="The grader spectrum">
        <p className="small">
          Graders run from fully deterministic to fully judgement-based. Choose the most deterministic grader that can still measure what you care about.
        </p>
        <div className="spectrum" role="tablist" aria-label="Graders">
          {GRADERS.map((x, i) => (
            <button key={x.name} type="button" role="tab" aria-selected={i === g} className={`spec-stop ${x.kind} ${i === g ? 'on' : ''}`} onClick={() => setG(i)}>
              <span className="spec-bar" style={{ height: `${18 + x.det * 34}px` }} />
              <span className="spec-name">{x.name}</span>
            </button>
          ))}
        </div>
        <div className="spec-axis">
          <span>deterministic · cheap · narrow</span>
          <span>judgement · costly · broad</span>
        </div>
        <div className={`spec-detail ${sel.kind}`}>
          <div className="spec-meta">
            <span className={`kind kind-${sel.kind}`}>{sel.kind}</span>
            <span>determinism {Math.round(sel.det * 100)}%</span>
            <span>cost {sel.cost}</span>
          </div>
          <p>{sel.when}</p>
          <Code label={sel.name}>{sel.code}</Code>
        </div>
      </Section>

      <Section title="Rules of thumb">
        <ol className="rules">
          <li>If you can write the assertion, write it. Closed checks are the cheapest signal you will ever get.</li>
          <li>Use open evals to <em>find</em> failures and to measure quality that has no single right answer. Calibrate judges against human labels before trusting them.</li>
          <li>Every open-eval discovery that can be pinned down should be ratcheted into a closed regression check (see District {districtById('foundry').numeral}, the Foundry).</li>
          <li>Irreversible actions get a deterministic gate, never just a sampled judge.</li>
        </ol>
      </Section>
    </div>
  )
}
