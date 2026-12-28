// The lessons must load without waiting for the 3D engine. Builds the site in memory and checks which file each module lands in.
import assert from 'node:assert/strict'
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
