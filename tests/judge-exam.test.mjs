// Renders the Workshop to HTML from saved progress, the way a returning visitor would load it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { runnerImport } from 'vite'

const load = async (path) => (await runnerImport(fileURLToPath(new URL(path, import.meta.url)), { configFile: false, logLevel: 'error' })).module
const { DEFAULT_JUDGE, EXAM, OUTPUTS } = await load('../src/eval/workshop.ts')
const { Workshop } = await load('../src/ui/Workshop.tsx')

let saved = null
globalThis.localStorage = { getItem: () => saved, setItem: () => {} }

const page = (save) => {
  saved = typeof save === 'string' ? save : JSON.stringify(save)
  return renderToStaticMarkup(createElement(Workshop))
}
const escape = (text) => renderToStaticMarkup(createElement('i', null, text)).slice(3, -4)
const between = (html, start, end) => {
  const from = html.indexOf(start)
  const to = html.indexOf(end, from)
  assert.ok(from >= 0 && to > from, `"${start}" … "${end}" not found`)
  return html.slice(from, to)
}

const STRICT = { criteria: ['faithful', 'spec'], ignoreLength: true, evidence: true, agg: 'min', threshold: 3 }
const SPEC_ONLY = { ...STRICT, criteria: ['spec'], threshold: 4.5 }
const expertLabels = Object.fromEntries(OUTPUTS.map((o) => [o.id, o.expert]))
// Saves written before the exam existed have no `exam` field.
const oldSave = { step: 3, myLabels: expertLabels, judge: STRICT }
const examTexts = EXAM.map((o) => escape(o.text))

test('a save from before the exam still loads', () => {
  const html = page({ ...oldSave, judge: { ...STRICT, threshold: 3.75 } })
  assert.match(html, /4 · Calibrate a judge/)
  assert.match(html, /Your labels \(12 \/ 12\)/)
  assert.match(html, /Pass threshold <b>3\.75<\/b>/)
  assert.match(html, /Take the final exam/)
})

test('corrupt saved progress starts fresh', () => {
  assert.match(page('{not json'), /1 · Define success/)
})

test('exam answers stay hidden until the exam is taken', () => {
  const before = page(oldSave)
  const after = page({ ...oldSave, exam: [STRICT] })
  for (const text of examTexts) {
    assert.ok(!before.includes(text), `shown too early: ${text}`)
    assert.ok(after.includes(text), `missing after the exam: ${text}`)
  }
})

test('taking or retaking the exam never changes the tuning part of the page', () => {
  const tuning = (exam) => between(page({ ...oldSave, showExpert: true, exam }), '4 · Calibrate a judge', 'c. Final exam')
  assert.match(tuning([]), /7 of 7[\s\S]*5 of 5[\s\S]*12 of 12/)
  assert.equal(tuning([STRICT]), tuning([]))
  assert.equal(tuning([SPEC_ONLY, STRICT]), tuning([]))
})

test('a retake after more tuning is marked as unfair and keeps the first result', () => {
  const warning = /no longer a fair test/
  assert.doesNotMatch(page({ ...oldSave, exam: [STRICT] }), warning)
  assert.match(page({ ...oldSave, exam: [SPEC_ONLY] }), warning)
  const retaken = page({ ...oldSave, exam: [SPEC_ONLY, STRICT] })
  const first = between(retaken, 'Your first attempt', 'Latest retake')
  assert.match(first, /4 of 6/)
  assert.match(between(retaken, 'Latest retake', escape(EXAM[0].text)), /not a fair test[\s\S]*6 of 6/)
  assert.match(retaken, /disabled=""[^>]*>Retake anyway/)
  // The first judge got 2 answers wrong and the retake none, so 2 marked rows means the list still shows the first.
  const answers = retaken.slice(retaken.indexOf('with the verdicts from your first attempt'))
  assert.equal(answers.match(/<li class="wrong">/g)?.length, 2)
})

test('starting over does not make seen exam answers a fair test again', () => {
  const seen = { ...oldSave, examSeen: true }
  const before = page({ ...seen, judge: DEFAULT_JUDGE })
  assert.match(before, /no longer a fair test/)
  assert.doesNotMatch(before, /one fair attempt/)
  assert.match(page({ ...seen, exam: [STRICT] }), /since starting over, <b>not a fair test<\/b>/)
  assert.match(page({ ...seen, step: 5, exam: [STRICT] }), /# exam answers were seen before this attempt/)
})

test('the page warns before the exam is spent on an untuned judge', () => {
  const warning = /uses up your one fair attempt/
  assert.match(page({ ...oldSave, judge: DEFAULT_JUDGE }), warning)
  assert.doesNotMatch(page(oldSave), warning)
})

test('one-sided labels explain why the goal is out of reach', () => {
  const all = (label) => Object.fromEntries(OUTPUTS.map((o) => [o.id, label]))
  assert.match(page({ ...oldSave, myLabels: all('pass') }), /no failures to catch/)
  assert.match(page({ ...oldSave, myLabels: all('fail') }), /no good answers to clear/)
})

test('kappa shows a dash when you and the judge both use only one label', () => {
  const allPass = Object.fromEntries(OUTPUTS.map((o) => [o.id, 'pass']))
  const lenient = { ...DEFAULT_JUDGE, criteria: ['faithful', 'concise'], threshold: 2.5 } // passes all 12
  assert.match(page({ ...oldSave, myLabels: allPass, judge: lenient }), /12 of 12<\/b><em>κ – \(only one label used\)/)
  assert.match(page(oldSave), /<em>κ \d\.\d\d<\/em>/)
})

test('a near miss shows a third decimal instead of rounding up to the threshold', () => {
  const html = page({ ...oldSave, judge: { ...DEFAULT_JUDGE, ignoreLength: true, threshold: 4 } })
  assert.match(html, /judge 3\.998 → <b class="no">fail/)
  assert.doesNotMatch(html, /judge 4\.00 → <b class="no">fail/)
})

test('step 4 needs the goal met and the exam taken', () => {
  const ticked = (save) => page(save).includes('✓</span><span class="st">Calibrate a judge')
  assert.equal(ticked(oldSave), false)
  assert.equal(ticked({ ...oldSave, exam: [STRICT] }), true)
  assert.equal(ticked({ ...oldSave, judge: DEFAULT_JUDGE, exam: [DEFAULT_JUDGE] }), false)
})

test('the exported judge file matches the new goal and reports the exam honestly', () => {
  const yaml = (exam) => between(page({ ...oldSave, step: 5, exam }), '# evals/judge.yaml', '</code>')
  const untaken = yaml([])
  assert.match(untaken, /max_missed_failures: 1\nmax_rejected_good: 1\n/)
  assert.doesNotMatch(untaken, /min_agreement|0\.83|different model family/)
  assert.match(untaken, /# exam not taken/)
  assert.doesNotMatch(yaml([SPEC_ONLY, STRICT]), /never used for tuning/)
  assert.match(yaml([STRICT]), /# first exam \(simulated judge\): caught 6 of 6 failures, cleared 6 of 6 good answers/)
  assert.match(yaml([SPEC_ONLY, STRICT]), /# exam taken with different settings/)
})
