import { expect, it } from 'vitest'
import { removeWorkers } from './confine.ts'

it('removes workers from the scope and all that it inherits from', () => {
  const base = { SharedWorker: 1, other: 2 }
  const scope = Object.create(base, { Worker: { value: 1, configurable: true } })
  removeWorkers(scope)
  expect('Worker' in scope || 'SharedWorker' in scope).toBe(false)
  expect(scope.other).toBe(2)
  expect(() => removeWorkers(Object.create(null, { Worker: { value: 1 } }))).toThrow()
})
