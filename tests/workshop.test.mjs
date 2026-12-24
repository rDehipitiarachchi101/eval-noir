// Run with: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

// Vite loads the TypeScript the same way the app does, so the tests need no extra packages.
const file = fileURLToPath(new URL('../src/eval/workshop.ts', import.meta.url))
const { module } = await runnerImport(file, { configFile: false, logLevel: 'error' })
const { DEFAULT_JUDGE, EXAM, OUTPUTS, examCounts, judgeCounts, judgeScore, meetsGoal, noise, sameSettings, takeExam } = module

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
