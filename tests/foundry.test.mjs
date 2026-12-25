// The Foundry simulation. Expected values are worked out by hand from the rules in ratchet.ts.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const file = fileURLToPath(new URL('../src/eval/ratchet.ts', import.meta.url))
const { module } = await runnerImport(file, { configFile: false, logLevel: 'error' })
const { CLUSTERS, advanceWeek, ciSeconds, discoveryDelay, initialSim, leak, weeklySpend } = module

const advance = (state, weeks) => {
  for (let i = 0; i < weeks; i++) state = advanceWeek(state)
  return state
}
const at = (sampling) => ({ ...initialSim(), sampling })
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual}, expected ${expected}`)

test('more sampling shortens the discovery delay', () => {
  const delays = { 1: 3, 2: 2, 4: 2, 5: 1, 9: 1, 10: 0, 20: 0 }
  for (const [percent, weeks] of Object.entries(delays)) assert.equal(discoveryDelay(Number(percent) / 100), weeks, `${percent}%`)
})

test('each failure mode is discovered in the expected week', () => {
  assert.deepEqual(advance(at(0.05), 12).discovered, { phantom: 2, loop: 2, dropped: 3, stale: 5, refusal: 7, amnesia: 9 })
  // At 10% there is no delay, so these are the weeks the modes appear.
  assert.deepEqual(advance(at(0.1), 12).discovered, { phantom: 1, loop: 1, dropped: 2, stale: 4, refusal: 6, amnesia: 8 })
})

test('raising sampling mid-run finds the waiting failure modes the next week', () => {
  const slow = advance(at(0.01), 2)
  assert.deepEqual(slow.discovered, {})
  assert.deepEqual(advanceWeek({ ...slow, sampling: 0.1 }).discovered, { phantom: 3, loop: 3, dropped: 3 })
})

test('sampling and kept-open suites cost money, closed checks cost only CI time', () => {
  near(weeklySpend(at(0.05)), 4, '5% spend')
  near(weeklySpend(at(0.2)), 16, '20% spend')
  assert.equal(ciSeconds(at(0.05)), 190)

  const closed = { ...at(0.05), promoted: ['phantom'] }
  near(weeklySpend(closed), 4, 'spend with a closed check')
  assert.equal(ciSeconds(closed), 212)

  const keptOpen = { ...at(0.05), promoted: ['refusal'] }
  near(weeklySpend(keptOpen), 44, 'spend with a kept-open suite')
  assert.equal(ciSeconds(keptOpen), 190)
})

test('a failure mode leaks less once it is known, and least once it is ratcheted', () => {
  const dropped = CLUSTERS.find((c) => c.id === 'dropped') // 10 a week from week 2
  const refusal = CLUSTERS.find((c) => c.id === 'refusal') // 5 a week from week 6, stays open
  const state = (week, more) => ({ ...initialSim(), week, ...more })
  near(leak(dropped, state(1)), 0, 'before it appears')
  near(leak(dropped, state(2)), 10, 'undiscovered')
  near(leak(dropped, state(3, { discovered: { dropped: 3 } })), 8, 'known')
  near(leak(dropped, state(3, { discovered: { dropped: 3 }, promoted: ['dropped'] })), 0.6, 'ratcheted')
  near(leak(refusal, state(7, { discovered: { refusal: 7 }, promoted: ['refusal'] })), 2, 'kept open')
})

test('the weekly history records escaped incidents, and a ratchet lowers them', () => {
  const twoWeeks = advance(at(0.05), 2)
  const escaped = (state) => state.history.map((h) => h.escaped)
  assert.deepEqual(escaped(advanceWeek(twoWeeks)), [21, 26.8, 24.8])
  assert.deepEqual(escaped(advanceWeek({ ...twoWeeks, promoted: ['phantom'] })), [21, 26.8, 14.4])
})

test('the run stops after 12 weeks', () => {
  const end = advance(at(0.05), 12)
  assert.deepEqual(end.history.map((h) => h.week), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  assert.equal(advanceWeek(end), end)
})

test('advancing never changes the state passed in', () => {
  const state = advance(at(0.05), 2)
  const before = structuredClone(state)
  advanceWeek(state)
  assert.deepEqual(state, before)
})
