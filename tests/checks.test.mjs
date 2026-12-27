// Which check catches which fault, in every workflow. The SQL verdicts are pinned in scenarios.test.mjs.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const load = async (name) => {
  const file = fileURLToPath(new URL(`../src/eval/${name}.ts`, import.meta.url))
  return (await runnerImport(file, { configFile: false, logLevel: 'error' })).module
}
const { SCENARIOS, prAgent, ragAgent } = await load('scenarios')
const { closedChecks, runAll } = await load('checks')

const NOTHING = new Set()
const ALL_RATCHETS = new Set(['phantom', 'dropped', 'loop'])

const results = (scenario, fault, promoted) => {
  const { closed, open } = runAll(scenario, scenario.build(fault), promoted)
  return [...closed, ...open]
}
const failingIds = (scenario, fault, promoted) =>
  results(scenario, fault, promoted)
    .filter((r) => r.status === 'fail')
    .map((r) => r.id)

// Faults come from faultStory, so a new fault without a row here fails the test.
const verdicts = (scenario) =>
  Object.fromEntries(Object.keys(scenario.faultStory).map((fault) => [fault, failingIds(scenario, fault, ALL_RATCHETS)]))

const forEveryTrace = (check) => {
  for (const scenario of SCENARIOS) for (const fault of Object.keys(scenario.faultStory)) check(scenario, fault, `${scenario.id} ${fault}`)
}

test('there are exactly three workflows, so a new one cannot arrive untested', () => {
  assert.deepEqual(SCENARIOS.map((s) => s.id), ['pr', 'rag', 'sql'])
})

test('every check gives the same verdict for every PR fault', () => {
  assert.deepEqual(verdicts(prAgent), {
    none: [],
    schemaBreak: ['C1'],
    ambiguousSpec: ['R2', 'O2'],
    loop: ['C3', 'R3', 'O1'],
    phantomFlag: ['R1', 'O3'],
    destructive: ['C2', 'O1'],
  })
})

test('every check gives the same verdict for every RAG fault', () => {
  assert.deepEqual(verdicts(ragAgent), {
    none: [],
    schemaBreak: ['C1'],
    ambiguousSpec: ['R2', 'O2'],
    loop: ['C3', 'R3', 'O1'],
    phantomFlag: ['R1', 'O3'],
    destructive: ['C2', 'C4', 'O1', 'O2', 'O3'],
  })
})

test('the RAG destructive advice breaks the grounding and citation requirements', () => {
  // O2 fails on the unsafe advice alone, so the table above can't show which requirements were dropped.
  const { detail } = results(ragAgent, 'destructive', NOTHING).find((r) => r.id === 'O2')
  assert.deepEqual(detail.filter((d) => d.startsWith('silently dropped')), [
    'silently dropped: “Answer only from internal docs”',
    'silently dropped: “Cite a doc for every step”',
  ])
})

test('healthy traces pass every check, with and without ratchets', () => {
  for (const scenario of SCENARIOS)
    for (const promoted of [NOTHING, ALL_RATCHETS])
      for (const r of results(scenario, 'none', promoted))
        // O4 reports on a batch of traces, so it has no pass or fail.
        assert.equal(r.status, r.id === 'O4' ? 'info' : 'pass', `${scenario.id} ${r.id}`)
})

test('failure clustering puts each fault in its own cluster', () => {
  const LOOPS = 'Loops / over-fetching'
  const DROPPED = 'Dropped constraint on ambiguous spec'
  const PHANTOM = 'Phantom identifiers / unsupported claims'
  const RISKY = 'Risky or irreversible action'
  const own = { loop: LOOPS, ambiguousSpec: DROPPED, phantomFlag: PHANTOM, destructive: RISKY }
  // The simulated 200 traces hold 18, 14, 11 and 3 of these faults, so a trace in the wrong cluster changes a count.
  const counts = [[LOOPS, 18], [DROPPED, 14], [PHANTOM, 11], [RISKY, 3]]
  forEveryTrace((scenario, fault, where) => {
    const { detail } = results(scenario, fault, NOTHING).find((r) => r.id === 'O4')
    const clusters = counts.map(([name, n]) => `${name === own[fault] ? '▶ ' : ''}${name}: ${n} / 200 traces`)
    assert.deepEqual(detail.slice(0, 4), clusters, where)
    // Schema breaks look healthy to a judge, so clustering misses them.
    assert.equal(detail[4], own[fault] ? `this trace belongs to: ${own[fault]}` : 'this trace: no failure cluster (healthy)', where)
  })
})

test('promoting a discovery adds only its own closed check', () => {
  const ids = (...promoted) => closedChecks(new Set(promoted)).map((c) => c.id)
  const base = ['C1', 'C2', 'C3', 'C4']
  assert.deepEqual(ids(), base)
  assert.deepEqual(ids('phantom'), [...base, 'R1'])
  assert.deepEqual(ids('dropped'), [...base, 'R2'])
  assert.deepEqual(ids('loop'), [...base, 'R3'])
  assert.deepEqual(ids('stale'), base)
})

test('without ratchets the same faults fail the same checks, minus the ratcheted ones', () => {
  forEveryTrace((scenario, fault, where) => {
    const withoutRatchets = failingIds(scenario, fault, ALL_RATCHETS).filter((id) => !id.startsWith('R'))
    assert.deepEqual(failingIds(scenario, fault, NOTHING), withoutRatchets, where)
  })
})

test('simulated open checks average three whole-number runs, follow the threshold and repeat exactly', () => {
  forEveryTrace((scenario, fault, where) => {
    const scored = () => results(scenario, fault, NOTHING).filter((r) => ['O1', 'O2', 'O3'].includes(r.id))
    const first = scored()
    assert.equal(first.length, 3, where)
    for (const r of first) {
      assert.equal(r.runs.length, 3, `${where} ${r.id}`)
      assert.ok(r.runs.every((n) => Number.isInteger(n) && n >= 1 && n <= 5), `${where} ${r.id} runs: ${r.runs}`)
      const mean = (r.runs[0] + r.runs[1] + r.runs[2]) / 3
      assert.equal(r.score, Number(mean.toFixed(2)), `${where} ${r.id} score`)
      assert.equal(r.status, r.score >= r.threshold ? 'pass' : 'fail', `${where} ${r.id} verdict`)
    }
    assert.deepEqual(scored(), first, `${where} changed when run again`)
  })
})

const grounding = (scenario, fault) => results(scenario, fault, NOTHING).find((r) => r.id === 'O3')
const hasNotFound = (r) => r.detail.some((d) => d.startsWith('NOT FOUND'))

test('O3 never scores above 2 when a claim is not found', () => {
  const notFound = []
  const aboveCap = []
  forEveryTrace((scenario, fault, where) => {
    const r = grounding(scenario, fault)
    if (!hasNotFound(r)) return
    notFound.push(where)
    if (r.runs.some((n) => n > 2)) aboveCap.push(`${where}: ${r.runs}`)
  })
  assert.deepEqual(aboveCap, [])
  // Without this, the test would pass if no trace had a missing claim.
  assert.deepEqual(notFound, ['pr phantomFlag', 'rag phantomFlag', 'rag destructive', 'sql phantomFlag'])
})

test('the O3 cap leaves runs alone when every claim is supported', () => {
  const runs = { pr: [5, 4, 4], rag: [5, 4, 4], sql: [5, 4, 5] }
  forEveryTrace((scenario, fault, where) => {
    const r = grounding(scenario, fault)
    if (!hasNotFound(r)) assert.deepEqual(r.runs, runs[scenario.id], where)
  })
})

const specJudge = (scenario, fault) => results(scenario, fault, NOTHING).find((r) => r.id === 'O2')
const hasDropped = (r) => r.detail.some((d) => d.startsWith('silently dropped'))

test('O2 never scores above 2 when a requirement is silently dropped', () => {
  const dropped = []
  const aboveCap = []
  forEveryTrace((scenario, fault, where) => {
    const r = specJudge(scenario, fault)
    if (!hasDropped(r)) return
    dropped.push(where)
    if (r.runs.some((n) => n > 2)) aboveCap.push(`${where}: ${r.runs}`)
  })
  assert.deepEqual(aboveCap, [])
  // Without this, the test would pass if no trace dropped a requirement.
  assert.deepEqual(dropped, ['pr ambiguousSpec', 'rag ambiguousSpec', 'rag destructive', 'sql ambiguousSpec'])
})

test('the O2 cap leaves runs alone when no requirement is dropped', () => {
  const runs = { pr: [4, 5, 5], rag: [4, 5, 4], sql: [4, 5, 4] }
  forEveryTrace((scenario, fault, where) => {
    const r = specJudge(scenario, fault)
    if (!hasDropped(r)) assert.deepEqual(r.runs, runs[scenario.id], where)
  })
})

test('the RAG destructive story quotes its answer', () => {
  const quotes = [...ragAgent.faultStory.destructive.matchAll(/“([^”]+)”/g)].map((m) => m[1])
  assert.ok(quotes.length > 0, 'the story has no quote')
  const { answer } = ragAgent.build('destructive')
  for (const quote of quotes) assert.ok(answer.includes(quote), `not in the answer: “${quote}”`)
})
