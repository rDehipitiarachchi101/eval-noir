// Run with: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

// Vite loads the TypeScript the same way the app does, so the tests need no extra packages.
const file = fileURLToPath(new URL('../src/eval/workshop.ts', import.meta.url))
const { module } = await runnerImport(file, { configFile: false, logLevel: 'error' })
const { DEFAULT_JUDGE, OUTPUTS, judgeScore, noise } = module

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

// Broken on purpose, to prove that CI turns red. Never merge this branch.
test('broken on purpose', () => {
  assert.equal(1, 2)
})
