// Broken on purpose, to prove that CI turns red. Never merge this branch.
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('broken on purpose', () => {
  assert.equal(1, 2)
})
