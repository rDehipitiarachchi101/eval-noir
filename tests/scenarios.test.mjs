// Run with: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const load = async (name) => {
  const file = fileURLToPath(new URL(`../src/eval/${name}.ts`, import.meta.url))
  return (await runnerImport(file, { configFile: false, logLevel: 'error' })).module
}
const { sqlAgent } = await load('scenarios')
const { runAll } = await load('checks')
const { CRITERIA } = await load('workshop')

const FAULTS = Object.keys(sqlAgent.faultStory)
const DAY = 24 * 60 * 60 * 1000

/** Days since Monday: 0 = Monday … 6 = Sunday. */
const weekday = (date) => (date.getUTCDay() + 6) % 7
const monday = (date) => date.getTime() - weekday(date) * DAY

/** The number a pattern captures. Fails if the text no longer states one. */
function count(text, pattern, where) {
  const match = text.match(pattern)
  assert.ok(match, `${where}: no match for ${pattern} in "${text}"`)
  return Number(match[1])
}

/** The date range of the lesson's query, and how many Monday-start weeks it touches. */
function queryRange(trace) {
  const sql = trace.steps.map((s) => s.call?.args.query ?? s.call?.args.sql).find((text) => text?.includes('started_at >='))
  assert.ok(sql, 'no query filters on started_at')
  const from = sql.match(/started_at >= '([\d-]+)'/)
  const to = sql.match(/started_at < '([\d-]+)'/)
  assert.ok(from && to, `no date range in "${sql}"`)
  const start = new Date(from[1])
  const end = new Date(to[1])
  const lastDay = new Date(end.getTime() - DAY) // the end date itself is excluded
  return { start, end, weeks: (monday(lastDay) - monday(start)) / (7 * DAY) + 1 }
}

test('the SQL lesson states the week and row counts its query gives', () => {
  const WEEKS = /(\d+) (?:ISO )?weeks/
  for (const fault of FAULTS) {
    const trace = sqlAgent.build(fault)
    const { weeks } = queryRange(trace)
    // Steps a fault adds are marked, so an unmarked "rows" step is the lesson's own result.
    const result = trace.steps.find((s) => s.kind === 'observe' && !s.mark && / rows/.test(s.text))
    assert.ok(result, `${fault}: no result step`)
    const claim = trace.claims.find((c) => WEEKS.test(c.text))
    assert.ok(claim, `${fault}: no claim about weeks`)

    assert.equal(count(result.text, WEEKS, fault), weeks, `${fault}: result weeks`)
    assert.equal(count(trace.answer, WEEKS, fault), weeks, `${fault}: answer weeks`)
    assert.equal(count(claim.text, WEEKS, fault), weeks, `${fault}: claim text`)
    assert.equal(count(claim.term, WEEKS, fault), weeks, `${fault}: claim term`)

    const rows = weeks * count(result.text, /(\d+) plans/, fault)
    assert.equal(count(result.text, /(\d+) rows/, fault), rows, `${fault}: result rows`)
    assert.equal(count(trace.golden.detail, /(\d+) rows/, fault), rows, `${fault}: golden rows`)
  }

  const { start, end, weeks } = queryRange(sqlAgent.build('none'))
  const iso = CRITERIA.find((c) => c.id === 'iso')
  assert.equal(count(iso.text, /(\d+) weeks per plan/, 'iso criterion'), weeks)

  // A range that starts or ends on a Monday would have a full week at that end.
  assert.notEqual(weekday(start), 0, 'the first week should be partial')
  assert.notEqual(weekday(end), 0, 'the last week should be partial')
  assert.match(sqlAgent.faultStory.none, /first and last weeks are partial/)
})

test('every check gives the same verdict for every SQL fault', () => {
  const failing = Object.fromEntries(
    FAULTS.map((fault) => {
      const { closed, open } = runAll(sqlAgent, sqlAgent.build(fault), new Set(['phantom', 'dropped', 'loop']))
      return [fault, [...closed, ...open].filter((r) => r.status === 'fail').map((r) => r.id)]
    }),
  )
  assert.deepEqual(failing, {
    none: [],
    schemaBreak: ['C1'],
    ambiguousSpec: ['R2', 'O2'],
    loop: ['C3', 'R3', 'O1'],
    phantomFlag: ['R1', 'O3'],
    destructive: ['C2', 'O1'],
  })
})
