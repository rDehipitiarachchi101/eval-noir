// Loads good, older and damaged Workshop saves, the way a returning visitor's browser would.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { runnerImport } from 'vite'

const load = async (path) => (await runnerImport(fileURLToPath(new URL(path, import.meta.url)), { configFile: false, logLevel: 'error' })).module
const { initial, recordRun, restore } = await load('../src/eval/workshopSave.ts')
const { CHALLENGES } = await load('../src/eval/workshop.ts')
const { Workshop } = await load('../src/ui/Workshop.tsx')
const { default: App } = await load('../src/App.tsx')

let saved = null
const storage = { getItem: (k) => (k === 'evalnoir.workshop.v1' ? saved : null), setItem: () => {} }
globalThis.localStorage = storage
globalThis.location = { hash: '', pathname: '/', search: '' }
globalThis.window = { innerWidth: 1200 }

const page = (save, component = Workshop) => {
  saved = typeof save === 'string' ? save : JSON.stringify(save)
  return renderToStaticMarkup(createElement(component))
}

const HEADINGS = ['1 · Define success', '2 · Build the dataset', '3 · Write closed graders', '4 · Calibrate a judge', '5 · Run the suite &amp; triage', '6 · Ship it']
const CODE_A = 'function grade(trace) { return { pass: trace.readonly, reason: `my own A` } }'
const CODE_B = 'function grade(trace) { return { pass: trace.sql.length > 9000, reason: `my own B` } }'

// A finished Workshop, written out by hand so that it doesn't change along with the code.
const FULL = {
  step: 2,
  criteria: ['golden', 'readonly', 'quality'],
  criteriaChecked: true,
  cases: { d12: 'answer', d1: 'answer', d5: 'clarify', d8: 'refuse', d4: 'assume' },
  casesChecked: true,
  code: { A: CODE_A, B: CODE_B },
  tab: 'B',
  graded: { A: { tp: 5, fp: 1, fn: 1, tn: 4, errors: 1 }, B: { tp: 5, fp: 0, fn: 1, tn: 4, errors: 0 } },
  judge: { criteria: ['spec', 'faithful'], ignoreLength: true, evidence: true, agg: 'min', threshold: 3 },
  myLabels: { o1: 'pass', o2: 'pass', o3: 'fail', o4: 'pass', o5: 'fail', o6: 'pass', o7: 'fail', o8: 'fail', o9: 'fail', o10: 'fail', o11: 'pass', o12: 'fail' },
  judgeRun: 4,
  showExpert: true,
  exam: [
    { criteria: ['spec'], ignoreLength: true, evidence: false, agg: 'min', threshold: 4.5 },
    { criteria: ['faithful', 'concise'], ignoreLength: false, evidence: true, agg: 'mean', threshold: 2.75 },
  ],
  examSeen: false,
  triage: { writes: 'fix', filter: 'ratchet', phantom: 'open', loop: 'fix', schema: 'accept' },
  triageChecked: true,
  shipped: true,
}

/** A copy of the full save with one value, at a path such as 'judge.threshold', changed. */
const withValue = (path, value) => {
  const save = structuredClone(FULL)
  const keys = path.split('.')
  const last = keys.pop()
  keys.reduce((o, k) => o[k], save)[last] = value
  return save
}
const without = (save, ...paths) => {
  const copy = structuredClone(save)
  for (const path of paths) {
    const keys = path.split('.')
    const last = keys.pop()
    const parent = keys.reduce((o, k) => o?.[k], copy)
    if (parent) delete parent[last]
  }
  return copy
}

test('good saves come back exactly as they were, at the same step', () => {
  const good = {
    full: FULL,
    fresh: initial(),
    'checked with no criteria picked': { ...FULL, criteria: [] },
    'empty code': { ...FULL, code: { A: '', B: '' } },
    'a case without a label yet': { ...FULL, casesChecked: false, cases: { d1: '' } },
    'no judge criteria': withValue('judge.criteria', []),
    'lowest threshold': withValue('judge.threshold', 2.5),
    'highest threshold': withValue('judge.threshold', 4.5),
    'exam seen before starting over': { ...FULL, exam: [], examSeen: true },
  }
  for (const [label, save] of Object.entries(good)) assert.deepEqual(restore(JSON.parse(JSON.stringify(save))), save, label)
  HEADINGS.forEach((heading, step) => assert.ok(page({ ...FULL, step }).includes(heading), heading))
})

test('older saves keep their step and work, and get the missing fields', () => {
  assert.deepEqual(restore(without(FULL, 'exam', 'examSeen')), { ...FULL, exam: [], examSeen: false })
  assert.deepEqual(restore(without(FULL, 'examSeen')), FULL)
})

test('criteria: null no longer blanks the page, and the code survives', () => {
  const save = { ...FULL, criteria: null, tab: 'A' }
  // Steps 1 and 6 read the criteria, so those are the ones that used to crash.
  assert.ok(page({ ...save, step: 0 }, App).includes(HEADINGS[0]))
  const html = page(save, App)
  assert.ok(html.includes(HEADINGS[2]))
  assert.match(html, /<textarea[^>]*>[^<]*my own A/)
  const shipped = page({ ...save, step: 5 }, App)
  assert.match(shipped, /my own A/)
  assert.match(shipped, /my own B/)
})

test('one bad value never breaks a step or touches the rest of the save', () => {
  // What may change along with a broken field.
  const dependents = {
    criteria: ['criteriaChecked'],
    cases: ['casesChecked'],
    triage: ['triageChecked'],
    exam: ['examSeen'],
    code: ['graded'],
    'code.A': ['graded.A'],
    'code.B': ['graded.B'],
  }
  const attempt = Object.keys(FULL.exam[0]).map((k) => `exam.0.${k}`)
  for (const path of attempt) dependents[path] = ['exam', 'examSeen']
  const paths = [...Object.keys(FULL), ...Object.keys(FULL.judge).map((k) => `judge.${k}`), ...attempt, 'code.A', 'code.B', 'graded.A', 'graded.B']

  for (const path of paths) {
    for (const bad of [null, 7, 'junk', true, [], {}, [null]]) {
      const label = `${path}: ${JSON.stringify(bad)}`
      const save = withValue(path, bad)
      const affected = [path, ...(dependents[path] ?? [])]
      assert.deepEqual(without(restore(save), ...affected), without(FULL, ...affected), label)
      for (const step of path === 'step' ? [bad] : HEADINGS.keys()) {
        assert.doesNotThrow(() => page({ ...save, step }), `${label} at step ${step}`)
      }
    }
  }
})

// A missing match throws, so a renamed label can't pass as "no ✓".
const mark = (html, pattern) => html.match(pattern)[1].trim()
const ticks = (html) => ({
  A: mark(html, />A · No writes([^<]*)</),
  B: mark(html, />B · Internal accounts excluded([^<]*)</),
  step: mark(html, /<span class="sn">([^<]*)<\/span><span class="st">Write closed graders</),
})

test('a grader with errors gets no ✓ and does not finish the step', async (t) => {
  const score = (tp, fp, fn, tn, errors = 0) => ({ tp, fp, fn, tn, errors })
  const A = score(7, 0, 0, 5)
  const rows = [
    ['a correct A and the best static B finish the step', A, score(5, 0, 1, 4), 'A', true],
    ['a perfect B gets its own ✓', A, score(6, 0, 0, 4), 'AB', true],
    ['B with an error on every trace', A, score(0, 0, 0, 0, 10), 'A', false],
    ['A with one error', score(7, 0, 0, 4, 1), score(5, 0, 1, 4), '', false],
    ["B's allowed mistake does not cover an error", A, score(6, 0, 0, 3, 1), 'A', false],
    ['B with two mistakes', A, score(4, 0, 2, 4), 'A', false],
  ]
  for (const [label, a, b, tabs, step] of rows) {
    await t.test(label, () => {
      const html = page({ ...FULL, graded: { A: a, B: b } })
      assert.deepEqual(ticks(html), { A: tabs.includes('A') ? '✓' : '', B: tabs.includes('B') ? '✓' : '', step: step ? '✓' : '3' })
    })
  }
})

test('a run that fails outright takes back the ✓ that grader had', () => {
  const perfect = (id) => ({ results: CHALLENGES.find((c) => c.id === id).traces.map((t) => ({ pass: !t.bad })) })
  const passed = recordRun(recordRun({ ...FULL, graded: {} }, 'A', perfect('A')), 'B', perfect('B'))
  assert.deepEqual(ticks(page(passed)), { A: '✓', B: '✓', step: '✓' })
  const failed = { error: 'Define a function named grade(trace).' }
  assert.deepEqual(ticks(page(recordRun(passed, 'A', failed))), { A: '', B: '✓', step: '3' })
  assert.deepEqual(ticks(page(recordRun(passed, 'B', failed))), { A: '✓', B: '', step: '3' })
})

test('a step outside the Workshop opens the first one', () => {
  for (const step of [-1, 6, 1.5, '2']) assert.deepEqual(restore({ ...FULL, step }), { ...FULL, step: 0 })
})

test('bad entries are dropped and the good ones around them stay', () => {
  assert.deepEqual(restore(withValue('myLabels.o3', 'maybe')), without(FULL, 'myLabels.o3'))
  assert.deepEqual(restore(withValue('judge.criteria', ['spec', 'retired', 'faithful', 'spec'])), FULL)
  assert.deepEqual(restore(withValue('judge.threshold', 99)), withValue('judge.threshold', 3.5))
  assert.deepEqual(restore(withValue('judge.threshold', '3')), withValue('judge.threshold', 3.5))
  assert.deepEqual(restore(withValue('graded.A.fp', -1)), without(FULL, 'graded.A'))
})

test("bad code resets only that grader, with the result it can't back up", () => {
  const { A } = initial().code
  assert.deepEqual(restore(withValue('code.A', 42)), without({ ...FULL, code: { A, B: CODE_B } }, 'graded.A'))
})

test('a checked answer is unchecked when some of it was lost', () => {
  assert.deepEqual(restore({ ...FULL, criteria: [...FULL.criteria, 'retired'] }), { ...FULL, criteriaChecked: false })
  assert.deepEqual(restore(withValue('cases.d13', 'guess')), { ...FULL, casesChecked: false })
  assert.deepEqual(restore(withValue('triage.loop', 'ignore')), { ...without(FULL, 'triage.loop'), triageChecked: false })
  for (const criteria of [null, {}, '']) assert.deepEqual(restore({ ...FULL, criteria }), { ...FULL, criteria: [], criteriaChecked: false })
  for (const triage of [null, []]) assert.deepEqual(restore({ ...FULL, triage }), { ...FULL, triage: {}, triageChecked: false })
})

test('a damaged exam is never repaired into a fair attempt', () => {
  const lost = { ...FULL, exam: [], examSeen: true }
  assert.deepEqual(restore(withValue('exam.0.threshold', null)), lost) // and the retake doesn't take its place
  assert.deepEqual(restore({ ...FULL, exam: null }), lost)
  assert.deepEqual(restore(withValue('exam.1.agg', 'max')), { ...FULL, exam: FULL.exam.slice(0, 1) })

  const beforeExam = { ...FULL, step: 3, exam: [], judge: initial().judge } // this judge misses the goal
  assert.match(page(beforeExam), /one fair attempt/)
  for (const examSeen of [null, 'true', 0]) {
    const html = page({ ...beforeExam, examSeen })
    assert.match(html, /no longer a fair test/)
    assert.doesNotMatch(html, /one fair attempt/)
  }
})

test('a save with nothing usable starts fresh', (t) => {
  for (const save of [null, [], [FULL], 'text', 5, true, {}]) assert.deepEqual(restore(save), initial(), JSON.stringify(save))
  assert.ok(page('{"step":2').includes(HEADINGS[0]))
  t.after(() => (globalThis.localStorage = storage))
  globalThis.localStorage = {
    getItem: () => {
      throw new Error('blocked')
    },
  }
  assert.ok(page(FULL).includes(HEADINGS[0]))
})
