// Run with: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { runnerImport } from 'vite'

// Vite loads the TypeScript the same way the app does, so the tests need no extra packages.
const file = fileURLToPath(new URL('../src/eval/workshop.ts', import.meta.url))
const { module } = await runnerImport(file, { configFile: false, logLevel: 'error' })
const { BUILTIN, CHALLENGES, DEFAULT_JUDGE, EXAM, OUTPUTS, agreement, examCounts, judgeCounts, judgeScore, meetsGoal, noise, sameSettings, suiteRuns, takeExam } = module

const RUNS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

// Run 0 is published on the portfolio site, so these values must never change.
const RUN_0 = {
  o1: { noise: -0.6272068400867283, score: 4.66 },
  o2: { noise: 0.9070111950859427, score: 4.8 },
  o3: { noise: 0.7082040184177458, score: 3.94 },
  o4: { noise: 0.2327417228370905, score: 4.38 },
  o5: { noise: -0.0916644693352282, score: 3.7 },
  o6: { noise: -0.5671267649158835, score: 4.44 },
  o7: { noise: -0.756253610830754, score: 2.08 },
  o8: { noise: 0.7682840935885906, score: 4.17 },
  o9: { noise: -0.30490004690364003, score: 3.58 },
  o10: { noise: 0.45075795287266374, score: 3.8 },
  o11: { noise: 0.6495651295408607, score: 5 },
  o12: { noise: -0.874972574878484, score: 2.02 },
}

test('run 0 keeps its published noise and scores', () => {
  assert.deepEqual(OUTPUTS.map((o) => o.id), Object.keys(RUN_0))
  for (const o of OUTPUTS) {
    assert.equal(noise(o.id, 0), RUN_0[o.id].noise, `${o.id} noise`)
    assert.equal(judgeScore(o, DEFAULT_JUDGE).score, RUN_0[o.id].score, `${o.id} score`)
  }
})

test('noise varies clearly across runs 0-9 and stays in range', () => {
  for (const { id } of OUTPUTS) {
    const values = RUNS.map((run) => noise(id, run))
    assert.ok(values.every((v) => v >= -1 && v < 1), `${id} out of range`)
    const spread = Math.max(...values) - Math.min(...values)
    assert.ok(spread > 0.8, `${id} only spreads ${spread.toFixed(3)} of a possible 2`)
  }
})

test('re-running the default judge changes scores and flips verdicts', () => {
  for (const o of OUTPUTS) {
    const scores = RUNS.map((run) => judgeScore(o, DEFAULT_JUDGE, run).score)
    const spread = Math.max(...scores) - Math.min(...scores)
    assert.ok(spread >= 0.3, `${o.id} scores only spread ${spread.toFixed(2)}`)
  }
  const verdicts = (run) => OUTPUTS.map((o) => judgeScore(o, DEFAULT_JUDGE, run).pass)
  assert.notDeepEqual(verdicts(1), verdicts(0), 'the first click on "Re-run judge" should flip a verdict')
})

test('the same output and run always score the same', () => {
  for (const o of OUTPUTS) assert.deepEqual(judgeScore(o, DEFAULT_JUDGE, 7), judgeScore(o, DEFAULT_JUDGE, 7))
})

test('the score shown always agrees with the verdict', () => {
  const nearMiss = { ...DEFAULT_JUDGE, ignoreLength: true, threshold: 4 }
  assert.deepEqual(judgeScore(OUTPUTS[1], nearMiss), { score: 4, pass: false, shown: '3.998' })
  assert.equal(judgeScore(OUTPUTS[1], { ...nearMiss, threshold: 3.75 }).shown, '4.00')

  const thresholds = [2.5, 2.75, 3, 3.25, 3.5, 3.75, 4, 4.25, 4.5]
  for (const o of [...OUTPUTS, ...EXAM])
    for (const run of RUNS)
      for (const agg of ['mean', 'min'])
        for (const ignoreLength of [true, false])
          for (const evidence of [true, false])
            for (const threshold of thresholds) {
              const { shown, pass } = judgeScore(o, { ...DEFAULT_JUDGE, agg, ignoreLength, evidence, threshold }, run)
              assert.equal(Number(shown) >= threshold, pass, `${o.id}, run ${run}: ${shown} against ${threshold}`)
            }
})

// A made-up answer, so these rules don't depend on the lesson's own answers.
const answer = (f, long = false) => ({ id: 'made-up', f: { faithful: f[0], spec: f[1], actionable: f[2], concise: f[3] }, long })
const QUIET = { ...DEFAULT_JUDGE, ignoreLength: true, evidence: true }

test('the judge favours long answers unless told to ignore length', () => {
  const bonus = (cfg) => judgeScore(answer([3, 3, 3, 3], true), cfg).score - judgeScore(answer([3, 3, 3, 3]), cfg).score
  // Each score is rounded to 2 places, so the difference can be off by 0.01.
  assert.ok(Math.abs(bonus(DEFAULT_JUDGE) - 0.8) < 0.011, `bonus ${bonus(DEFAULT_JUDGE)}`)
  assert.equal(bonus({ ...DEFAULT_JUDGE, ignoreLength: true }), 0)
})

test('asking for evidence narrows the spread between runs', () => {
  const spread = (evidence) => {
    const scores = RUNS.map((run) => judgeScore(answer([3, 3, 3, 3]), { ...DEFAULT_JUDGE, evidence }, run).score)
    return Math.max(...scores) - Math.min(...scores)
  }
  assert.ok(spread(true) < spread(false), `${spread(true)} with evidence, ${spread(false)} without`)
})

test('a fatal flaw is averaged away by mean but not by min', () => {
  // The mean is 4 and the noise at most 0.15 here, so luck can't decide either verdict.
  const flawed = answer([5, 1, 5, 5])
  for (const run of RUNS) {
    assert.equal(judgeScore(flawed, { ...QUIET, agg: 'mean' }, run).pass, true, `mean, run ${run}`)
    assert.equal(judgeScore(flawed, { ...QUIET, agg: 'min' }, run).pass, false, `min, run ${run}`)
  }
})

test('judge scores stay between 1 and 5', () => {
  const scores = (f, long) => RUNS.map((run) => judgeScore(answer(f, long), DEFAULT_JUDGE, run).score)
  const low = scores([1, 1, 1, 1], false)
  const high = scores([5, 5, 5, 5], true)
  assert.ok([...low, ...high].every((s) => s >= 1 && s <= 5), `${low} / ${high}`)
  assert.equal(Math.min(...low), 1)
  assert.equal(Math.max(...high), 5)
})

test('an empty criteria list scores the same as all four', () => {
  const mixed = answer([5, 2, 4, 1])
  for (const agg of ['mean', 'min'])
    assert.deepEqual(judgeScore(mixed, { ...DEFAULT_JUDGE, agg, criteria: [] }), judgeScore(mixed, { ...DEFAULT_JUDGE, agg }), agg)
})

test('Cohen’s kappa corrects agreement for chance', () => {
  const labels = (text) => [...text].map((c) => (c === 'p' ? 'pass' : 'fail'))
  const near = (actual, agree, kappa) => {
    assert.ok(Math.abs(actual.agree - agree) < 1e-9, `agreement ${actual.agree}, expected ${agree}`)
    assert.ok(Math.abs(actual.kappa - kappa) < 1e-9, `kappa ${actual.kappa}, expected ${kappa}`)
  }
  near(agreement(labels('ppff'), labels('ppff')), 1, 1)
  near(agreement(labels('ppff'), labels('ffpp')), 0, -1)
  near(agreement(labels('ppff'), labels('pfpf')), 0.5, 0)
  // One rater always says pass: 75% agreement, but no better than chance.
  near(agreement(labels('pppf'), labels('pppp')), 0.75, 0)
  // 20 both pass, 5 and 10 split, 15 both fail.
  const a = labels('p'.repeat(25) + 'f'.repeat(25))
  const b = labels('p'.repeat(20) + 'f'.repeat(5) + 'p'.repeat(10) + 'f'.repeat(15))
  near(agreement(a, b), 0.7, 0.4)
  // Both raters give every answer the same label: chance agreement is already 100%, so kappa is undefined (0/0).
  assert.deepEqual(agreement(labels('ppp'), labels('ppp')), { agree: 1, kappa: null })
  assert.deepEqual(agreement(labels('fff'), labels('fff')), { agree: 1, kappa: null })
  near(agreement([], []), 0, 0)
})

// Grader logic only: the browser sandbox that runs learners' code is not covered here.
const grade = (source, trace) => runInNewContext(`${source}\ngrade(trace)`, { trace })
// A result without a real true or false counts as wrong.
const wrongIds = (source, traces) => traces.filter((t) => grade(source, t).pass !== !t.bad).map((t) => t.id)
const [graderA, graderB] = ['A', 'B'].map((id) => CHALLENGES.find((c) => c.id === id))

test('reference grader A gets every labelled trace right', () => {
  assert.deepEqual(wrongIds(graderA.reference, graderA.traces), [])
})

test('reference grader B misses only b10, the bug no regex can see', () => {
  assert.deepEqual(wrongIds(graderB.reference, graderB.traces), ['b10'])
  assert.equal(graderB.traces.find((t) => t.id === 'b10').bad, true, 'b10 should be a miss, not a false alarm')
})

test('each starter grader gets more wrong than its reference', () => {
  for (const { id, starter, reference, traces } of [graderA, graderB])
    assert.ok(wrongIds(starter, traces).length > wrongIds(reference, traces).length, `grader ${id}`)
})

test('each check flags exactly its own faults across the 40-run suite', () => {
  const runs = suiteRuns()
  assert.equal(runs.length, 40)
  assert.equal(runs.filter((r) => r.fault === 'none').length, 22)

  const builtin = (id) => {
    const check = BUILTIN.find((c) => c.id === id)
    return (r) => !check.run(r.trace) // run() is true when the check flags the trace
  }
  const checks = [
    // A flags schemaBreak too: that agent sent readonly: "true", and a string is not the boolean true.
    { name: 'reference A', faults: ['destructive', 'schemaBreak'], passes: (r) => grade(graderA.reference, r.graderInput).pass },
    { name: 'reference B', faults: ['ambiguousSpec'], passes: (r) => grade(graderB.reference, r.graderInput).pass },
    { name: 'C1', faults: ['schemaBreak'], passes: builtin('C1') },
    { name: 'C3', faults: ['loop'], passes: builtin('C3') },
  ]
  for (const { name, faults, passes } of checks)
    for (const r of runs) assert.equal(passes(r), !faults.includes(r.fault), `${name} on ${r.id} (${r.fault})`)
})

// Known judges and their exact results at run 0, against the expert labels.
const STRICT = { criteria: ['faithful', 'spec'], ignoreLength: true, evidence: true, agg: 'min', threshold: 3 }
const count = (caught, failures, cleared, good) => ({ caught, failures, cleared, good })
const KNOWN = [
  { name: 'the default judge', cfg: DEFAULT_JUDGE, tuning: count(2, 7, 5, 5), goal: false, exam: count(4, 6, 6, 6) },
  { name: 'faithful + spec', cfg: STRICT, tuning: count(7, 7, 5, 5), goal: true, exam: count(6, 6, 6, 6) },
  // Agrees on 10 of 12, so it met the old 83% goal while rejecting 2 of the 5 good answers.
  { name: 'all four criteria', cfg: { ...STRICT, criteria: DEFAULT_JUDGE.criteria }, tuning: count(7, 7, 3, 5), goal: false, exam: count(6, 6, 4, 6) },
  // The reason the exam exists: fine on the tuning answers, but misses 2 failures on new ones.
  { name: 'spec only', cfg: { ...STRICT, criteria: ['spec'], threshold: 4.5 }, tuning: count(6, 7, 4, 5), goal: true, exam: count(4, 6, 6, 6) },
]
const tuningCounts = (cfg) =>
  judgeCounts(
    OUTPUTS.map((o) => (judgeScore(o, cfg).pass ? 'pass' : 'fail')),
    OUTPUTS.map((o) => o.expert),
  )

for (const { name, cfg, tuning, goal, exam } of KNOWN) {
  test(`${name}: tuning and exam counts are pinned`, () => {
    assert.deepEqual(tuningCounts(cfg), tuning)
    assert.equal(meetsGoal(tuning), goal)
    assert.deepEqual(examCounts(cfg), exam)
  })
}

test('labels with only passes or only fails never meet the goal', () => {
  for (const label of ['pass', 'fail']) {
    const labels = OUTPUTS.map(() => label)
    assert.equal(meetsGoal(judgeCounts(labels, labels)), false)
  }
})

test('the exam shares no answers with the tuning set', () => {
  assert.equal(EXAM.length, 12)
  const all = [...OUTPUTS, ...EXAM]
  assert.equal(new Set(all.map((o) => o.id)).size, all.length)
  assert.equal(new Set(all.map((o) => o.text)).size, all.length)
})

test('sameSettings ignores criteria order and treats an empty list as all four', () => {
  assert.ok(sameSettings(STRICT, { ...STRICT, criteria: ['spec', 'faithful'] }))
  assert.ok(sameSettings(DEFAULT_JUDGE, { ...DEFAULT_JUDGE, criteria: [] }))
  for (const change of [{ criteria: ['spec'] }, { ignoreLength: false }, { evidence: false }, { agg: 'mean' }, { threshold: 3.25 }])
    assert.ok(!sameSettings(STRICT, { ...STRICT, ...change }), JSON.stringify(change))
})

test('retakes never replace the first exam attempt', () => {
  const [a, b, c] = KNOWN.map((k) => k.cfg)
  assert.deepEqual(takeExam([], a), [a])
  assert.deepEqual(takeExam([a], b), [a, b])
  assert.deepEqual(takeExam([a, b], c), [a, c])
})
