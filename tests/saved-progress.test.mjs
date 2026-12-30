// Renders the page to HTML from saved progress, the way a returning visitor would load it.
// Rendering to HTML never runs effects, so this covers loading a save, not writing one.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { runnerImport } from 'vite'

const load = async (path) => (await runnerImport(fileURLToPath(new URL(path, import.meta.url)), { configFile: false, logLevel: 'error' })).module
const { MAX_WEEKS, advanceWeek, initialSim, isSimState } = await load('../src/eval/ratchet.ts')
const { CHALLENGES } = await load('../src/eval/challenges.ts')
const { default: App } = await load('../src/App.tsx')

const FOUNDRY = 'evalnoir.foundry.v1'
const TRIBUNAL = 'evalnoir.tribunal.v1'

let saved = new Map()
const storage = { getItem: (k) => saved.get(k) ?? null, setItem: () => {} }
globalThis.localStorage = storage
globalThis.location = { hash: '', pathname: '/', search: '' }
globalThis.window = { innerWidth: 1200 }

/** The page for these saves: strings are stored as they are, anything else as JSON. */
const page = (saves = {}) => {
  saved = new Map(Object.entries(saves).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]))
  return renderToStaticMarkup(createElement(App))
}

let week4 = initialSim()
for (let i = 0; i < 4; i++) week4 = advanceWeek(week4)
week4 = { ...week4, promoted: ['phantom'] }

// Two right answers, then a wrong one on the third card, which is still showing.
const answers = [CHALLENGES[0].answer, CHALLENGES[1].answer, 'closed']
const midRun = { i: 2, picks: Object.fromEntries(CHALLENGES.map((c, k) => [c.id, answers[k] ?? null])) }
const finished = { i: CHALLENGES.length, picks: Object.fromEntries(CHALLENGES.map((c) => [c.id, c.answer])) }

const freshFoundry = (html, label) => assert.match(html, /week 0 of 12/, label)
const freshTribunal = (html, label) => {
  assert.match(html, /Case 1 of 13/, label)
  assert.match(html, /<span>score 0<\/span>/, label)
}

test('a Foundry run comes back with its week, history, ratchet and Lab check', () => {
  const labCheck = /<span class="res-id">R1<\/span>/
  assert.doesNotMatch(page(), labCheck)
  const html = page({ [FOUNDRY]: week4 })
  assert.match(html, /week 4 of 12/)
  assert.equal(html.match(/class="bar-fill" style="height:[1-9]/g).length, 4)
  assert.match(html, /✓ R1 · Identifier allowlist runs in CI/)
  assert.match(html, labCheck)
})

test('every week and every sampling setting survives a save', () => {
  for (let percent = 1; percent <= 20; percent++) {
    let s = { ...initialSim(), sampling: percent / 100 }
    for (let week = 0; week <= MAX_WEEKS; week++) {
      assert.ok(isSimState(JSON.parse(JSON.stringify(s))), `week ${week} at ${percent}%`)
      s = advanceWeek(s)
    }
  }
})

test('a broken or outdated Foundry save starts fresh', () => {
  const { history, ...noHistory } = week4
  const bad = {
    'week 99': { ...week4, week: 99 },
    'week 1.5': { ...week4, week: 1.5 },
    'sampling 0': { ...week4, sampling: 0 },
    'sampling as text': { ...week4, sampling: '5' },
    'unknown cluster': { ...week4, discovered: { ...week4.discovered, retired: 2 } },
    'discovered null': { ...week4, discovered: null },
    'promoted before discovery': { ...week4, promoted: ['amnesia'] },
    'promoted twice': { ...week4, promoted: ['phantom', 'phantom'] },
    'short history': { ...week4, history: history.slice(1) },
    'null in history': { ...week4, history: [...history.slice(0, 3), null] },
    'missing history': noHistory,
    null: null,
    list: [],
  }
  assert.match(page({ [FOUNDRY]: week4 }), /week 4 of 12/)
  for (const [label, save] of Object.entries(bad)) freshFoundry(page({ [FOUNDRY]: save }), label)
})

test('a Tribunal run comes back on the same card with the same score', () => {
  const html = page({ [TRIBUNAL]: midRun })
  assert.match(html, /Case 3 of 13/)
  assert.match(html, /<span>score 2<\/span>/)
  assert.match(html, /Not quite\./)
  assert.match(page({ [TRIBUNAL]: finished }), /Verdicts are in: <strong>13<\/strong> of 13/)
})

test('a broken or outdated Tribunal save starts fresh', () => {
  const { [CHALLENGES[5].id]: _, ...missing } = midRun.picks
  const bad = {
    'card -1': { ...midRun, i: -1 },
    'card 99': { ...midRun, i: 99 },
    'card as text': { ...midRun, i: '2' },
    'unknown verdict': { ...midRun, picks: { ...midRun.picks, [CHALLENGES[0].id]: 'maybe' } },
    'extra card': { ...midRun, picks: { ...midRun.picks, retired: null } },
    'missing card': { ...midRun, picks: missing },
    'renamed card': { ...midRun, picks: { ...missing, retired: null } },
    'picks null': { ...midRun, picks: null },
    null: null,
  }
  for (const [label, save] of Object.entries(bad)) freshTribunal(page({ [TRIBUNAL]: save }), label)
})

test('saves that are not JSON start fresh', () => {
  const html = page({ [FOUNDRY]: '{"week":4', [TRIBUNAL]: 'not json' })
  freshFoundry(html)
  freshTribunal(html)
})

test('the page still loads when storage is blocked', (t) => {
  t.after(() => (globalThis.localStorage = storage))
  globalThis.localStorage = {
    getItem: () => {
      throw new Error('blocked')
    },
  }
  const html = page()
  freshFoundry(html)
  freshTribunal(html)
})

test('the Tribunal and the Foundry can always be started over', () => {
  const card = page({ [TRIBUNAL]: midRun })
  assert.match(card, />Start the Tribunal over<\/button>/)
  assert.match(card, />Reset<\/button>/)
  assert.match(page({ [TRIBUNAL]: finished }), />Start over<\/button>/)
})

test('grain, rain and motion stay off once turned off', () => {
  const names = ['Grain', 'Rain', 'Motion']
  const pressed = (html) => names.filter((n) => new RegExp(`aria-pressed="true">${n}</button>`).test(html))
  assert.deepEqual(pressed(page()), names)
  for (const name of names) {
    const key = `evalnoir.${name.toLowerCase()}`
    assert.deepEqual(pressed(page({ [key]: 'off' })), names.filter((n) => n !== name))
    assert.deepEqual(pressed(page({ [key]: 'junk' })), names)
  }
})
