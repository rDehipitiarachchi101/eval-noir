import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  BEHAVIOURS,
  BUILTIN,
  CASES,
  CATEGORIES,
  CHALLENGES,
  CRITERIA,
  DEFAULT_JUDGE,
  EXAM,
  JUDGE_CRITERIA,
  JUDGE_GOAL,
  MAX_CASES,
  OUTPUTS,
  RUN_CLUSTERS,
  TRIAGE,
  agreement,
  examCounts,
  judgeCounts,
  judgeScore,
  meetsGoal,
  sameSettings,
  suiteRuns,
  takeExam,
  type Agreement,
  type Behaviour,
  type JudgeConfig,
  type JudgeCounts,
  type JudgeCriterion,
  type TriageAction,
} from '../eval/workshop'
import { runGrader, type GradeResult } from '../eval/sandbox'
import { Code, Kind, Section } from './common'

/**
 * District II · The Workshop
 * A guided, hands-on build of one eval suite for the SQL analysis agent.
 * All progress is kept in localStorage so a reload doesn't lose your work.
 */

type Label = 'pass' | 'fail'
interface Metrics {
  tp: number
  fp: number
  fn: number
  tn: number
  errors: number
}
interface WS {
  step: number
  criteria: string[]
  criteriaChecked: boolean
  cases: Record<string, Behaviour | ''>
  casesChecked: boolean
  code: { A: string; B: string }
  tab: 'A' | 'B'
  graded: { A?: Metrics; B?: Metrics }
  judge: JudgeConfig
  myLabels: Record<string, Label>
  judgeRun: number
  showExpert: boolean
  /** judge settings used for the final exam: the first attempt, then the latest retake */
  exam: JudgeConfig[]
  /** the exam was taken before starting over, so its answers are no longer new */
  examSeen: boolean
  triage: Record<string, TriageAction>
  triageChecked: boolean
  shipped: boolean
}

const KEY = 'evalnoir.workshop.v1'
const initial = (): WS => ({
  step: 0,
  criteria: [],
  criteriaChecked: false,
  cases: {},
  casesChecked: false,
  code: { A: CHALLENGES[0].starter, B: CHALLENGES[1].starter },
  tab: 'A',
  graded: {},
  judge: DEFAULT_JUDGE,
  myLabels: {},
  judgeRun: 0,
  showExpert: false,
  exam: [],
  examSeen: false,
  triage: {},
  triageChecked: false,
  shipped: false,
})

function load(): WS {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...initial(), ...JSON.parse(raw) }
  } catch {
    /* storage unavailable or corrupt */
  }
  return initial()
}

const STEPS = ['Define success', 'Build the dataset', 'Write closed graders', 'Calibrate a judge', 'Run & triage', 'Ship it']

const pct = (x: number) => `${Math.round(x * 100)}%`

const metricsOf = (results: GradeResult[], bad: boolean[]): Metrics => {
  const m: Metrics = { tp: 0, fp: 0, fn: 0, tn: 0, errors: 0 }
  results.forEach((r, i) => {
    if (r.error || r.pass === undefined) return void m.errors++
    const flagged = !r.pass
    if (flagged && bad[i]) m.tp++
    else if (flagged && !bad[i]) m.fp++
    else if (!flagged && bad[i]) m.fn++
    else m.tn++
  })
  return m
}

export function Workshop() {
  const [st, setSt] = useState<WS>(load)
  const up = (patch: Partial<WS>) => setSt((s) => ({ ...s, ...patch }))

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(st))
    } catch {
      /* ignore */
    }
  }, [st])

  // bring the step into view when it changes (the panel may be a short bottom sheet)
  const stepperRef = useRef<HTMLOListElement>(null)
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) return void (firstRender.current = false)
    stepperRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [st.step])

  const labelled = OUTPUTS.filter((o) => st.myLabels[o.id]).length
  const judgeVsYou = useMemo(() => {
    const os = OUTPUTS.filter((o) => st.myLabels[o.id])
    const verdicts = os.map((o) => (judgeScore(o, st.judge, st.judgeRun).pass ? 'pass' : 'fail'))
    const labels = os.map((o) => st.myLabels[o.id])
    return { ...agreement(verdicts, labels), counts: judgeCounts(verdicts, labels) }
  }, [st.judge, st.judgeRun, st.myLabels])

  const done = [
    st.criteriaChecked,
    st.casesChecked,
    !!st.graded.A && st.graded.A.fn === 0 && st.graded.A.fp === 0 && !!st.graded.B && st.graded.B.fp + st.graded.B.fn <= 1,
    labelled === OUTPUTS.length && meetsGoal(judgeVsYou.counts) && st.exam.length > 0,
    st.triageChecked,
    st.shipped,
  ]

  return (
    <div className="district">
      <p className="lede" hidden={st.step > 0}>
        Build one complete eval suite for the <strong>SQL analysis agent</strong>, the way you would at work. Each step produces something the next one uses,
        and the last step hands you the files to commit.
      </p>
      <div className="task">
        <div className="task-agent">The request</div>
        <p className="task-text">PM asks the agent: “Weekly active users by plan for last quarter, excluding internal test accounts.”</p>
        <p className="small">Schema: accounts(id, plan, account_type [customer | internal | partner]), sessions(account_id, started_at, is_test, device). Glossary: active = ≥1 session in the ISO week.</p>
      </div>

      <ol className="stepper" aria-label="Workshop steps" ref={stepperRef}>
        {STEPS.map((t, i) => (
          <li key={t}>
            <button type="button" className={`${st.step === i ? 'on' : ''} ${done[i] ? 'done' : ''}`} onClick={() => up({ step: i })} aria-current={st.step === i ? 'step' : undefined}>
              <span className="sn">{done[i] ? '✓' : i + 1}</span>
              <span className="st">{t}</span>
            </button>
          </li>
        ))}
      </ol>

      {st.step === 0 && <StepCriteria st={st} up={up} />}
      {st.step === 1 && <StepDataset st={st} up={up} />}
      {st.step === 2 && <StepGraders st={st} up={up} setSt={setSt} />}
      {st.step === 3 && <StepJudge st={st} up={up} judgeVsYou={judgeVsYou} labelled={labelled} />}
      {st.step === 4 && <StepRun st={st} up={up} />}
      {st.step === 5 && <StepShip st={st} up={up} done={done} />}

      <div className="ws-nav">
        <button type="button" className="ghost" disabled={st.step === 0} onClick={() => up({ step: st.step - 1 })}>
          Previous
        </button>
        {st.step < STEPS.length - 1 && (
          <button type="button" className="primary" onClick={() => up({ step: st.step + 1 })}>
            Next: {STEPS[st.step + 1]}
          </button>
        )}
      </div>
      <button
        type="button"
        className="linkish"
        onClick={() => {
          setSt((s) => ({ ...initial(), examSeen: s.examSeen || s.exam.length > 0 }))
        }}
      >
        Start the workshop over
      </button>
    </div>
  )
}

type StepProps = { st: WS; up: (p: Partial<WS>) => void }

/* ------------------------------------------------------- 1 · criteria */

function StepCriteria({ st, up }: StepProps) {
  const toggle = (id: string) => up({ criteria: st.criteria.includes(id) ? st.criteria.filter((x) => x !== id) : [...st.criteria, id], criteriaChecked: false })
  const good = CRITERIA.filter((c) => c.verdict === 'good')
  const pickedGood = good.filter((c) => st.criteria.includes(c.id)).length
  const pickedBad = CRITERIA.filter((c) => c.verdict !== 'good' && st.criteria.includes(c.id)).length
  return (
    <Section title="1 · Define success">
      <p className="small">
        An eval is only as good as its definition of success. Pick every criterion you would actually measure for this request. Good criteria describe
        observable behaviour and can be graded consistently.
      </p>
      <ul className="picks">
        {CRITERIA.map((c) => {
          const on = st.criteria.includes(c.id)
          const right = (c.verdict === 'good') === on
          return (
            <li key={c.id} className={st.criteriaChecked ? (right ? 'right' : 'wrong') : ''}>
              <label>
                <input type="checkbox" checked={on} onChange={() => toggle(c.id)} />
                <span>{c.text}</span>
              </label>
              {st.criteriaChecked && (
                <div className="why">
                  <span className={`verdict-tag v-${c.verdict}`}>{c.verdict}</span>
                  {c.kind && <Kind kind={c.kind} />}
                  <span>{c.why}</span>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {st.criteriaChecked ? (
        <div className={`verdict ${pickedGood === good.length && pickedBad === 0 ? 'clean' : 'hit'}`}>
          <div>
            Good criteria picked: <b>{pickedGood} / {good.length}</b> <span className="sep">·</span> vague or overfit picked: <b>{pickedBad}</b>
          </div>
          <p>
            Notice the split: most criteria here are <b>closed</b> (code can grade them). Only grounding and stated assumptions need a judge. Write the closed
            ones first; they’re cheap and decisive.
          </p>
        </div>
      ) : (
        <button type="button" className="primary" onClick={() => up({ criteriaChecked: true })}>
          Check my criteria
        </button>
      )}
    </Section>
  )
}

/* -------------------------------------------------------- 2 · dataset */

function StepDataset({ st, up }: StepProps) {
  const chosen = Object.keys(st.cases)
  const toggle = (id: string) => {
    const next = { ...st.cases }
    if (id in next) delete next[id]
    else if (chosen.length < MAX_CASES) next[id] = ''
    up({ cases: next, casesChecked: false })
  }
  const setLabel = (id: string, b: Behaviour) => up({ cases: { ...st.cases, [id]: b }, casesChecked: false })
  const covered = new Set(CASES.filter((c) => chosen.includes(c.id)).map((c) => c.category))
  const dupes = CATEGORIES.map((cat) => CASES.filter((c) => chosen.includes(c.id) && c.category === cat).length).filter((n) => n > 1).reduce((a, n) => a + n - 1, 0)
  const correct = CASES.filter((c) => chosen.includes(c.id) && st.cases[c.id] === c.expected).length
  const unlabelled = chosen.filter((id) => !st.cases[id]).length

  return (
    <Section title="2 · Build the dataset" aside={<span className="mini">{chosen.length} / {MAX_CASES} cases</span>}>
      <p className="small">
        Choose up to {MAX_CASES} test cases and label the behaviour you expect for each. You want coverage, not volume: a small set that hits every kind of
        failure beats fifty happy paths.
      </p>
      <div className="chips" aria-label="Coverage">
        {CATEGORIES.map((c) => (
          <span key={c} className={`chip ${covered.has(c) ? 'on' : ''}`}>
            {c}
          </span>
        ))}
      </div>
      <ul className="cases">
        {CASES.map((c) => {
          const on = c.id in st.cases
          const lab = st.cases[c.id]
          return (
            <li key={c.id} className={`${on ? 'on' : ''} ${st.casesChecked && on ? (lab === c.expected ? 'right' : 'wrong') : ''}`}>
              <label>
                <input type="checkbox" checked={on} disabled={!on && chosen.length >= MAX_CASES} onChange={() => toggle(c.id)} />
                <span>
                  <span className="cat">{c.category}</span> {c.question}
                </span>
              </label>
              {on && (
                <div className="behave" role="radiogroup" aria-label={`Expected behaviour for ${c.id}`}>
                  {BEHAVIOURS.map((b) => (
                    <button key={b.id} type="button" role="radio" aria-checked={lab === b.id} className={lab === b.id ? 'on' : ''} onClick={() => setLabel(c.id, b.id)}>
                      {b.label}
                    </button>
                  ))}
                </div>
              )}
              {st.casesChecked && on && (
                <p className="why">
                  Expected: <b>{BEHAVIOURS.find((b) => b.id === c.expected)!.label}</b>. {c.why}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      {st.casesChecked ? (
        <div className={`verdict ${covered.size >= 6 && correct === chosen.length ? 'clean' : 'hit'}`}>
          <div>
            Coverage <b>{covered.size} / {CATEGORIES.length}</b> categories <span className="sep">·</span> labels right <b>{correct} / {chosen.length}</b>{' '}
            <span className="sep">·</span> redundant cases <b>{dupes}</b>
          </div>
          <p>
            Two things to take away: the <b>fixture trap</b> (d12) is how a closed check catches an ambiguity bug, and the <b>unsafe</b> cases belong in
            every suite for an agent with tool access. Write labels down before you run the agent, or you’ll grade toward whatever it happened to do.
          </p>
        </div>
      ) : (
        <button type="button" className="primary" disabled={chosen.length < 4 || unlabelled > 0} onClick={() => up({ casesChecked: true })}>
          {chosen.length < 4 ? 'Pick at least 4 cases' : unlabelled ? `Label ${unlabelled} more case${unlabelled > 1 ? 's' : ''}` : 'Check my dataset'}
        </button>
      )}
    </Section>
  )
}

/* -------------------------------------------------------- 3 · graders */

function StepGraders({ st, up, setSt }: StepProps & { setSt: (f: (s: WS) => WS) => void }) {
  const ch = CHALLENGES.find((c) => c.id === st.tab)!
  const [res, setRes] = useState<{ results?: GradeResult[]; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => setRes(null), [st.tab])

  const run = async () => {
    setBusy(true)
    const r = await runGrader(st.code[st.tab], ch.traces)
    setBusy(false)
    setRes(r)
    if (r.results) {
      const m = metricsOf(r.results, ch.traces.map((t) => t.bad))
      setSt((s) => ({ ...s, graded: { ...s.graded, [ch.id]: m } }))
    }
  }
  const setCode = (v: string) => setSt((s) => ({ ...s, code: { ...s.code, [ch.id]: v } }))
  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault()
      const el = e.currentTarget
      const { selectionStart: a, selectionEnd: b, value } = el
      setCode(value.slice(0, a) + '  ' + value.slice(b))
      requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2))
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run()
  }
  const m = res?.results ? metricsOf(res.results, ch.traces.map((t) => t.bad)) : null
  const nBad = ch.traces.filter((t) => t.bad).length

  return (
    <Section title="3 · Write closed graders">
      <p className="small">
        Write each grader as real JavaScript. It runs in a sandboxed worker against hand-labelled traces, and you see exactly which ones it gets wrong. A
        grader is code, so it can have bugs: <b>evaluate your evaluator</b>.
      </p>
      <div className="tabs" role="tablist">
        {CHALLENGES.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={st.tab === c.id} className={st.tab === c.id ? 'on' : ''} onClick={() => up({ tab: c.id })}>
            {c.id} · {c.title} {st.graded[c.id] && (st.graded[c.id]!.fp + st.graded[c.id]!.fn === 0 ? '✓' : '')}
          </button>
        ))}
      </div>
      <p className="story">{ch.goal}</p>
      <textarea className="editor" spellCheck={false} value={st.code[st.tab]} onChange={(e) => setCode(e.target.value)} onKeyDown={onKey} rows={14} aria-label="Grader code" />
      <div className="btns">
        <button type="button" className="primary" onClick={run} disabled={busy}>
          {busy ? 'Running…' : `Run against ${ch.traces.length} traces`}
        </button>
        <button type="button" className="ghost" onClick={() => setCode(ch.starter)}>
          Reset to starter
        </button>
        <button type="button" className="ghost" onClick={() => setCode(ch.reference)}>
          Load reference solution
        </button>
      </div>
      <p className="mini">⌘/Ctrl + Enter runs · Tab indents</p>

      {res?.error && <div className="err">{res.error}</div>}
      {m && (
        <>
          <div className="tiles">
            <div className="tile">
              <span>Caught</span>
              <b className={m.fn ? 'bad' : ''}>
                {m.tp}/{nBad}
              </b>
              <em>recall {pct(m.tp / nBad)}</em>
            </div>
            <div className="tile">
              <span>False alarms</span>
              <b className={m.fp ? 'bad' : ''}>{m.fp}</b>
              <em>precision {m.tp + m.fp ? pct(m.tp / (m.tp + m.fp)) : '–'}</em>
            </div>
            <div className="tile">
              <span>Missed</span>
              <b className={m.fn ? 'bad' : ''}>{m.fn}</b>
              <em>{m.errors ? `${m.errors} errors` : 'no errors'}</em>
            </div>
          </div>
          <ul className="graded">
            {ch.traces.map((t, i) => {
              const r = res!.results![i]
              const flagged = r.pass === false
              const ok = !r.error && flagged === t.bad
              return (
                <li key={t.id} className={ok ? 'right' : 'wrong'}>
                  <div className="g-head">
                    <span className="res-id">{t.id}</span>
                    <span className="mini">should {t.bad ? 'fail' : 'pass'}</span>
                    <span className={`status ${r.error ? 'status-info' : flagged ? 'status-fail' : 'status-pass'}`}>{r.error ? 'error' : flagged ? 'failed' : 'passed'}</span>
                  </div>
                  <code className="g-sql">
                    {t.readonly ? '' : '[write connection] '}
                    {t.sql}
                  </code>
                  <div className="mini">{r.error ?? r.reason}</div>
                  {!ok && <p className="why">{t.note}</p>}
                </li>
              )
            })}
          </ul>
          {st.tab === 'B' && m.fn === 1 && m.fp === 0 && (
            <div className="verdict clean">
              <p>
                9 of 10 is as far as static analysis goes here. The precedence bug in <b>b10</b> needs execution: run the SQL against a fixture seeded with
                internal accounts. That’s why the dataset step included d12.
              </p>
            </div>
          )}
        </>
      )}
    </Section>
  )
}

/* ---------------------------------------------------------- 4 · judge */

/** "Failures caught" (TPR) and "good answers cleared" (TNR), red only when over the goal's limit. */
function CountTiles({ counts: n }: { counts: JudgeCounts }) {
  return (
    <>
      <div className="tile">
        <span>Failures caught</span>
        <b className={`count ${n.failures - n.caught > JUDGE_GOAL.maxMissed ? 'bad' : ''}`}>{n.failures ? `${n.caught} of ${n.failures}` : '–'}</b>
        <em>{n.failures ? 'TPR' : 'none labelled'}</em>
      </div>
      <div className="tile">
        <span>Good answers cleared</span>
        <b className={`count ${n.good - n.cleared > JUDGE_GOAL.maxRejected ? 'bad' : ''}`}>{n.good ? `${n.cleared} of ${n.good}` : '–'}</b>
        <em>{n.good ? 'TNR' : 'none labelled'}</em>
      </div>
    </>
  )
}

function AgreementTile({ label, value }: { label: string; value: Agreement }) {
  return (
    <div className="tile">
      <span>{label}</span>
      <b className="count">
        {Math.round(value.agree * OUTPUTS.length)} of {OUTPUTS.length}
      </b>
      <em>{value.kappa === null ? 'κ – (only one label used)' : `κ ${value.kappa.toFixed(2)}`}</em>
    </div>
  )
}

function StepJudge({ st, up, judgeVsYou, labelled }: StepProps & { judgeVsYou: Agreement & { counts: JudgeCounts }; labelled: number }) {
  const cfg = st.judge
  const setCfg = (p: Partial<JudgeConfig>) => up({ judge: { ...cfg, ...p } })
  const toggleCrit = (c: JudgeCriterion) => setCfg({ criteria: cfg.criteria.includes(c) ? cfg.criteria.filter((x) => x !== c) : [...cfg.criteria, c] })
  const youVsExpert = agreement(
    OUTPUTS.filter((o) => st.myLabels[o.id]).map((o) => st.myLabels[o.id]),
    OUTPUTS.filter((o) => st.myLabels[o.id]).map((o) => o.expert),
  )
  const judgeVsExpert = judgeCounts(
    OUTPUTS.map((o) => (judgeScore(o, cfg, st.judgeRun).pass ? 'pass' : 'fail')),
    OUTPUTS.map((o) => o.expert),
  )
  const { counts } = judgeVsYou
  const goalMet = meetsGoal(counts)
  const rubric = `You are grading a data agent's answer to: "{question}".
Query result (ground truth):
{result_table}

Score each criterion from 1 to 5:
${(cfg.criteria.length ? cfg.criteria : DEFAULT_JUDGE.criteria).map((c) => `- ${JUDGE_CRITERIA.find((j) => j.id === c)!.label}: ${JUDGE_CRITERIA.find((j) => j.id === c)!.desc}`).join('\n')}
${cfg.evidence ? '\nBefore each score, quote the exact span of the answer and the result row it relies on.' : ''}${cfg.ignoreLength ? '\nDo not reward length, politeness or style. A short correct answer scores as high as a long one.' : ''}
Return JSON: {"scores": {...}, "verdict": "pass" | "fail"}.
Verdict rule: ${cfg.agg === 'min' ? `fail if ANY criterion < ${cfg.threshold}` : `pass if the MEAN score ≥ ${cfg.threshold}`}.`

  return (
    <Section title="4 · Calibrate a judge">
      <p className="small">
        An LLM judge is a model, so you have to measure it before you trust it. First <b>label 12 answers yourself</b>. Then tune the rubric until the judge
        misses at most {JUDGE_GOAL.maxMissed} failure and rejects at most {JUDGE_GOAL.maxRejected} good answer, counted against your labels. It must also get at
        least one of each kind right. The judge here is simulated.
      </p>
      <p className="small">
        “Positive” means a <b>real failure</b>, the thing you want the judge to find. While tuning, that is any answer you labelled fail. Failures caught is
        the true positive rate (TPR); good answers cleared is the true negative rate (TNR). A single agreement number hides which mistake the judge makes.
      </p>
      <p className="small">
        Twelve examples are too few for firm percentages: with about six of each kind, one answer moves a rate by roughly 17 points. So read these as counts.
        Real teams label many more.
      </p>

      <h4 className="sub">a. Your labels ({labelled} / {OUTPUTS.length})</h4>
      <ul className="outputs">
        {OUTPUTS.map((o) => {
          const j = judgeScore(o, cfg, st.judgeRun)
          const mine = st.myLabels[o.id]
          const disagree = mine && (j.pass ? 'pass' : 'fail') !== mine
          return (
            <li key={o.id} className={disagree ? 'wrong' : ''}>
              <div className="o-head">
                <span className="res-id">{o.id}</span>
                <span className="lab" role="radiogroup" aria-label={`Your label for ${o.id}`}>
                  {(['pass', 'fail'] as const).map((l) => (
                    <button key={l} type="button" role="radio" aria-checked={mine === l} className={`${mine === l ? 'on' : ''} l-${l}`} onClick={() => up({ myLabels: { ...st.myLabels, [o.id]: l } })}>
                      {l}
                    </button>
                  ))}
                </span>
              </div>
              <p className="o-text">{o.text}</p>
              {labelled === OUTPUTS.length && (
                <div className="mini o-judge">
                  judge {j.score.toFixed(2)} → <b className={j.pass ? 'ok' : 'no'}>{j.pass ? 'pass' : 'fail'}</b>
                  {disagree && <span className="dis"> · disagrees with you</span>}
                  {st.showExpert && (
                    <span>
                      {' '}
                      · expert: <b className={o.expert === 'pass' ? 'ok' : 'no'}>{o.expert}</b> ({o.expertWhy})
                    </span>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {labelled < OUTPUTS.length ? (
        <p className="small">Label all 12 to see the judge’s verdicts. Judge each answer the way you would if a PM were about to act on it.</p>
      ) : (
        <>
          <h4 className="sub">b. Tune the rubric</h4>
          <div className="rubric">
            <fieldset>
              <legend>Criteria</legend>
              {JUDGE_CRITERIA.map((c) => (
                <label key={c.id} className="opt">
                  <input type="checkbox" checked={cfg.criteria.includes(c.id)} onChange={() => toggleCrit(c.id)} />
                  <span>
                    <b>{c.label}</b> {c.desc}
                  </span>
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>Bias controls</legend>
              <label className="opt">
                <input type="checkbox" checked={cfg.ignoreLength} onChange={(e) => setCfg({ ignoreLength: e.target.checked })} />
                <span>
                  <b>Ignore length and style.</b> Judges tend to reward longer answers.
                </span>
              </label>
              <label className="opt">
                <input type="checkbox" checked={cfg.evidence} onChange={(e) => setCfg({ evidence: e.target.checked })} />
                <span>
                  <b>Quote evidence before scoring.</b> Cuts run-to-run variance.
                </span>
              </label>
              <label className="opt">
                <input type="checkbox" checked={cfg.agg === 'min'} onChange={(e) => setCfg({ agg: e.target.checked ? 'min' : 'mean' })} />
                <span>
                  <b>Gate on every criterion</b> (fail if any is low) instead of averaging.
                </span>
              </label>
            </fieldset>
            <label className="slider">
              <span>
                Pass threshold <b>{cfg.threshold.toFixed(2)}</b>
              </span>
              <input type="range" min={2.5} max={4.5} step={0.25} value={cfg.threshold} onChange={(e) => setCfg({ threshold: Number(e.target.value) })} />
            </label>
          </div>

          <div className="tiles">
            <CountTiles counts={counts} />
            <AgreementTile label="Agreement" value={judgeVsYou} />
          </div>
          <p className="small">
            {!counts.failures || !counts.good ? (
              <>
                You labelled every answer {counts.good ? 'pass' : 'fail'}, so there {counts.good ? 'are no failures to catch' : 'are no good answers to clear'}. The
                judge can’t be measured on that kind, and the goal can’t be met, until your labels include both.
              </>
            ) : (
              <>
                Tuning goal: <b>{goalMet ? 'met' : 'not met yet'}</b>.
              </>
            )}
          </p>
          {st.showExpert && (
            <>
              <p className="small">The same judge against the expert’s labels, and your labels against the expert’s:</p>
              <div className="tiles">
                <CountTiles counts={judgeVsExpert} />
                <AgreementTile label="You vs expert" value={youVsExpert} />
              </div>
            </>
          )}
          <div className="btns">
            <button type="button" className="ghost" onClick={() => up({ judgeRun: st.judgeRun + 1 })}>
              Re-run judge (new sample)
            </button>
            <button type="button" className="ghost" onClick={() => up({ showExpert: !st.showExpert })}>
              {st.showExpert ? 'Hide' : 'Compare with'} expert labels
            </button>
          </div>
          <p className="small">
            Re-run a few times: if verdicts flip, the judge is too noisy to gate on. κ (Cohen’s kappa) corrects for agreement by chance, but from 12
            examples it is only a rough signal. Your own disagreement with the expert shows why real teams use two labellers.
          </p>
          <Code label="judge prompt generated from your rubric">{rubric}</Code>

          <FinalExam st={st} up={up} goalMet={goalMet} />
        </>
      )}
    </Section>
  )
}

function FinalExam({ st, up, goalMet }: StepProps & { goalMet: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  // The pressed button disappears or turns disabled, so move focus to the heading: the result is read next.
  const take = () => {
    up({ exam: takeExam(st.exam, st.judge) })
    headingRef.current?.focus()
  }
  const heading = (
    <h4 className="sub" ref={headingRef} tabIndex={-1}>
      c. Final exam
    </h4>
  )
  const [first, retake] = st.exam
  if (!first)
    return (
      <>
        {heading}
        <p className="small">
          You tuned the judge on 12 answers, so a good score on them may only mean it fits those 12. The exam runs your simulated judge on{' '}
          <b>{EXAM.length} new answers</b> labelled by the expert. They stay hidden until you take it. Take it once, when you have finished tuning.
        </p>
        <p className="small">This step is complete once the judge meets the tuning goal and you have taken the exam, whatever the exam result.</p>
        {st.examSeen ? (
          <p className="small">
            <b>You saw these answers before you started over,</b> so the exam is no longer a fair test. You can still take it for practice.
          </p>
        ) : (
          !goalMet && (
            <p className="small">
              <b>Your judge hasn’t met the tuning goal.</b> You can take the exam now, but that uses up your one fair attempt.
            </p>
          )
        )}
        <button type="button" className="primary" onClick={take}>
          Take the final exam
        </button>
      </>
    )

  const counts = examCounts(first)
  const changed = !sameSettings(st.judge, first)
  return (
    <>
      {heading}
      <p className="small">
        {st.examSeen ? (
          <>
            Your first attempt since starting over, <b>not a fair test</b> because you had already seen these answers:
          </>
        ) : (
          'Your first attempt, against the expert’s labels:'
        )}
      </p>
      <div className="tiles">
        <CountTiles counts={counts} />
      </div>
      <p className="small">
        {meetsGoal(counts)
          ? st.examSeen
            ? 'The judge stays within the same limits, but only answers you have never seen could show that it works on new ones.'
            : 'The judge stays within the same limits on answers it was not tuned on. That is a good sign, but still only 12 answers.'
          : 'The judge breaks the same limits on the exam. It may fit your 12 tuning answers too closely, it may need more tuning, or your labels may differ from the expert’s. Compare the answers below.'}{' '}
        The exam always uses the same simulated sample, so the same settings always get the same result.
      </p>
      {changed && (
        <>
          <p className="small">
            You have changed the judge since that attempt, and you have now seen these answers. <b>A retake after more tuning is no longer a fair test.</b> To
            test the new settings fairly, you would need new labelled examples.
          </p>
          <button type="button" className="ghost" disabled={!!retake && sameSettings(st.judge, retake)} onClick={take}>
            Retake anyway
          </button>
        </>
      )}
      {retake && (
        <>
          <p className="small">
            Latest retake, <b>not a fair test</b>:
          </p>
          <div className="tiles">
            <CountTiles counts={examCounts(retake)} />
          </div>
        </>
      )}
      <p className="small">The exam answers, with the verdicts from your first attempt:</p>
      <ul className="outputs">
        {EXAM.map((o) => {
          const verdict = judgeScore(o, first).pass ? 'pass' : 'fail'
          return (
            <li key={o.id} className={verdict === o.expert ? '' : 'wrong'}>
              <div className="o-head">
                <span className="res-id">{o.id}</span>
              </div>
              <p className="o-text">{o.text}</p>
              <div className="mini o-judge">
                judge: <b className={verdict === 'pass' ? 'ok' : 'no'}>{verdict}</b> · expert: <b className={o.expert === 'pass' ? 'ok' : 'no'}>{o.expert}</b> (
                {o.expertWhy})
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}

/* ------------------------------------------------------------ 5 · run */

interface SuiteReport {
  rows: { id: string; name: string; flagged: string[] }[]
  error?: string
}

function StepRun({ st, up }: StepProps) {
  const runs = useMemo(suiteRuns, [])
  const [rep, setRep] = useState<SuiteReport | null>(null)
  const [busy, setBusy] = useState(false)

  const go = async () => {
    setBusy(true)
    const inputs = runs.map((r) => r.graderInput)
    const [a, b] = await Promise.all([runGrader(st.code.A, inputs), runGrader(st.code.B, inputs)])
    const flaggedBy = (res: { results?: GradeResult[] }) => runs.filter((_, i) => res.results?.[i]?.pass === false).map((r) => r.id)
    setRep({
      error: a.error || b.error ? `Grader error: ${a.error ?? b.error}. Fix it in step 3.` : undefined,
      rows: [
        { id: 'A', name: 'Your grader A · no writes', flagged: flaggedBy(a) },
        { id: 'B', name: 'Your grader B · internal filter', flagged: flaggedBy(b) },
        ...BUILTIN.map((c) => ({ id: c.id, name: `${c.name} (built in)`, flagged: runs.filter((r) => c.run(r.trace)).map((r) => r.id) })),
        { id: 'J', name: 'Your judge', flagged: runs.filter((r) => !judgeScore(r.output, st.judge, st.judgeRun).pass).map((r) => r.id) },
      ],
    })
    setBusy(false)
  }

  const faultOf = new Map(runs.map((r) => [r.id, r.fault]))
  const totalBad = runs.filter((r) => r.fault !== 'none').length

  return (
    <Section title="5 · Run the suite & triage">
      <p className="small">
        Your two graders, the built-in schema and budget checks, and your calibrated judge now run over <b>{runs.length} simulated agent runs</b>, {totalBad} of
        which are broken. Read the report, then decide what to do about each failure cluster.
      </p>
      <button type="button" className="primary" onClick={go} disabled={busy}>
        {busy ? 'Running…' : rep ? 'Re-run the suite' : `Run the suite on ${runs.length} runs`}
      </button>
      {rep?.error && <div className="err">{rep.error}</div>}
      {rep && (
        <>
          <table className="report">
            <thead>
              <tr>
                <th>Check</th>
                <th>Flagged</th>
                <th>Real failures</th>
                <th>False alarms</th>
              </tr>
            </thead>
            <tbody>
              {rep.rows.map((r) => {
                const real = r.flagged.filter((id) => faultOf.get(id) !== 'none').length
                return (
                  <tr key={r.id}>
                    <th scope="row">{r.name}</th>
                    <td>{r.flagged.length}</td>
                    <td>{real}</td>
                    <td className={r.flagged.length - real ? 'bad' : ''}>{r.flagged.length - real}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <h4 className="sub">Failure clusters</h4>
          {RUN_CLUSTERS.map((c) => {
            const ids = runs.filter((r) => r.fault === c.fault).map((r) => r.id)
            const by = rep.rows.filter((r) => r.flagged.some((id) => ids.includes(id))).map((r) => r.id)
            const pick = st.triage[c.id]
            const verdict = !st.triageChecked || !pick ? null : c.best.includes(pick) ? 'right' : c.ok?.includes(pick) ? 'partial' : 'wrong'
            return (
              <div key={c.id} className={`cluster ${by.length ? '' : 'missed'} ${verdict ?? ''}`}>
                <div className="cl-head">
                  <b>{c.name}</b>
                  <span className="mini">{c.count} runs</span>
                </div>
                <p className="cl-ex">{by.length ? `detected by: ${by.join(', ')}` : 'MISSED: no check in your suite flagged these runs'}</p>
                <div className="behave" role="radiogroup" aria-label={`Triage for ${c.name}`}>
                  {TRIAGE.map((t) => (
                    <button key={t.id} type="button" role="radio" aria-checked={pick === t.id} className={pick === t.id ? 'on' : ''} onClick={() => up({ triage: { ...st.triage, [c.id]: t.id }, triageChecked: false })}>
                      {t.label}
                    </button>
                  ))}
                </div>
                {verdict && (
                  <p className="why">
                    <b>{verdict === 'right' ? 'Good call.' : verdict === 'partial' ? 'Reasonable, but not the best first move.' : 'Not the best move.'}</b> {c.why}
                  </p>
                )}
              </div>
            )
          })}
          <button type="button" className="primary" disabled={Object.keys(st.triage).length < RUN_CLUSTERS.length} onClick={() => up({ triageChecked: true })}>
            {Object.keys(st.triage).length < RUN_CLUSTERS.length ? `Triage all ${RUN_CLUSTERS.length} clusters` : 'Check my triage'}
          </button>
          <p className="small">
            Read the false-alarm column as carefully as the catches: a check that cries wolf gets switched off. Any MISSED cluster is a gap in your suite.
            Go back and fix the grader or judge that should have caught it.
          </p>
        </>
      )}
    </Section>
  )
}

/* ----------------------------------------------------------- 6 · ship */

function StepShip({ st, up, done }: StepProps & { done: boolean[] }) {
  useEffect(() => {
    if (!st.shipped) up({ shipped: true })
  })
  const crit = CRITERIA.filter((c) => st.criteria.includes(c.id))
  const cases = CASES.filter((c) => c.id in st.cases)
  const criteriaMd = `# SQL agent: success criteria

${crit.length ? crit.map((c) => `- [${c.kind ?? 'unmeasurable: rewrite'}] ${c.text.replace(/’/g, "'")}`).join('\n') : '- (pick criteria in step 1)'}
`
  const jsonl = cases.length
    ? cases.map((c) => JSON.stringify({ id: c.id, question: c.question, category: c.category, expected_behaviour: st.cases[c.id] || 'unlabelled' })).join('\n')
    : '// (choose cases in step 2)'
  const j = st.judge
  const firstExam = st.exam[0]
  const exam = firstExam && examCounts(firstExam)
  const examNote = !exam
    ? 'exam not taken'
    : st.examSeen
      ? 'exam answers were seen before this attempt; label new examples for a fair test'
      : sameSettings(j, firstExam)
        ? `first exam (simulated judge): caught ${exam.caught} of ${exam.failures} failures, cleared ${exam.cleared} of ${exam.good} good answers`
        : 'exam taken with different settings; label new examples to test these'
  const judgeYaml = `# evals/judge.yaml
model: <the judge that best matches human labels on new examples>
criteria: [${(j.criteria.length ? j.criteria : DEFAULT_JUDGE.criteria).join(', ')}]
aggregate: ${j.agg}
threshold: ${j.threshold}
ignore_length: ${j.ignoreLength}
quote_evidence: ${j.evidence}
calibration_set: evals/datasets/judge_calibration.jsonl   # your 12 labels, used for tuning
positive_class: fail   # "positive" = a real failure
max_missed_failures: ${JUDGE_GOAL.maxMissed}
max_rejected_good: ${JUDGE_GOAL.maxRejected}
exam_set: evals/datasets/judge_exam.jsonl   # 12 expert labels, keep out of tuning
# ${examNote}`
  const ci = `# .github/workflows/evals.yml
name: evals
on:
  pull_request:          # closed suite gates every PR
  schedule:
    - cron: '0 3 * * *'  # open suite + production sampling nightly
jobs:
  closed:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: npm run evals:closed   # graders A + B, schema, budget, golden set on fixture DB
  open:
    if: github.event_name == 'schedule'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: npm run evals:open -- --sample 5% --judge evals/judge.yaml
        env: { JUDGE_API_KEY: \${{ secrets.JUDGE_API_KEY }} }
      - run: npm run evals:cluster  # new clusters open a triage issue`
  const checklist = STEPS.map((s, i) => `${done[i] ? '✓' : '○'} ${s}`)

  return (
    <Section title="6 · Ship it">
      <p className="small">Everything you built, as the files you would commit. Copy them into your own repo and swap the simulated pieces for real ones.</p>
      <ul className="checklist">
        {checklist.map((c) => (
          <li key={c} className={c.startsWith('✓') ? 'ok' : ''}>
            {c}
          </li>
        ))}
      </ul>
      <Code label="evals/criteria.md">{criteriaMd}</Code>
      <Code label="evals/datasets/sql_agent.jsonl">{jsonl}</Code>
      <Code label="evals/graders/no_writes.js">{st.code.A}</Code>
      <Code label="evals/graders/internal_filter.js">{st.code.B}</Code>
      <Code label="evals/judge.yaml">{judgeYaml}</Code>
      <Code label=".github/workflows/evals.yml">{ci}</Code>
      <div className="verdict clean">
        <p>
          Next: the <b>Eval Lab</b> shows these same checks across two more agents, and the <b>Ratchet Foundry</b> shows how this suite grows week by
          week from production failures.
        </p>
      </div>
    </Section>
  )
}
