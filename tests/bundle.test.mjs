// The lessons must load without waiting for the 3D engine or for another site's fonts. Builds the site in memory and checks what is in each file.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const { output } = await build({ root, logLevel: 'error', build: { write: false } })
const chunks = new Map(output.filter((o) => o.type === 'chunk').map((c) => [c.fileName, c]))
const entry = [...chunks.values()].find((c) => c.isEntry)

// A chunk plus everything it imports statically: the files the browser needs before any of it runs.
const withImports = (name, seen = new Set()) => {
  if (!seen.has(name)) {
    seen.add(name)
    for (const next of chunks.get(name).imports) withImports(next, seen)
  }
  return seen
}
const modulesIn = (names) => [...names].flatMap((name) => chunks.get(name).moduleIds)

const first = withImports(entry.fileName)

test('the first files hold the lessons but no 3D code', () => {
  const modules = modulesIn(first)
  assert.ok(modules.some((id) => id.endsWith('/src/ui/Lab.tsx')), 'the lessons are in the first files')
  assert.deepEqual(modules.filter((id) => /\/node_modules\/three\/|\/src\/scene\//.test(id)), [])
})

test('the city is in a file that is loaded later', () => {
  const later = new Set([...first].flatMap((name) => chunks.get(name).dynamicImports).flatMap((name) => [...withImports(name)]))
  assert.ok(modulesIn(later).some((id) => id.endsWith('/src/scene/CityScene.ts')))
})

const textOf = (file) => (file.type === 'chunk' ? file.code : String(file.source))
const pages = output.filter((o) => /\.(html|css|js)$/.test(o.fileName))
const css = output.filter((o) => o.fileName.endsWith('.css')).map(textOf).join('\n')

test('nothing loads from Google Fonts', () => {
  // without these the check below could pass on an empty build
  assert.ok(pages.some((o) => o.fileName === 'index.html') && css, 'the build has a page and a stylesheet')
  assert.deepEqual(pages.filter((o) => /fonts\.(googleapis|gstatic)\.com/.test(textOf(o))).map((o) => o.fileName), [])
})

test('every font the page uses ships with it and never hides the text', () => {
  const faces = css.match(/@font-face\s*\{[^}]*\}/g) ?? []
  const shipped = new Set(faces.map((f) => `${f.match(/font-family:\s*["']?([^;"'}]+)/)[1]} ${f.match(/font-weight:\s*(\d+)/)[1]}`))
  assert.deepEqual([...shipped].sort(), [
    'IBM Plex Mono 400',
    'IBM Plex Mono 500',
    'IBM Plex Mono 600',
    'IBM Plex Sans 400',
    'IBM Plex Sans 500',
    'IBM Plex Sans 600',
    'Limelight 400',
  ])
  // swap: show the text in a system font until the real one arrives
  assert.deepEqual(faces.filter((f) => !/font-display:\s*swap/.test(f)), [])
})

test('the font licences ship with the fonts', async () => {
  for (const name of ['limelight', 'ibm-plex-mono', 'ibm-plex-sans']) {
    const ours = await readFile(`${root}public/licenses/${name}.txt`, 'utf8')
    assert.equal(ours, await readFile(`${root}node_modules/@fontsource/${name}/LICENSE`, 'utf8'), name)
  }
})
