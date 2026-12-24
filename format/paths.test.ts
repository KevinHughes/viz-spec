import { describe, expect, it } from 'vitest'
import { canonicalPath, findSpelling, sharedPath } from './paths.ts'
import { UNSAFE_PATHS } from './unsafe-paths.ts'

describe('sharedPath', () => {
  it('takes either spelling, and keeps the case of the rest', () => {
    expect(sharedPath('Shared/skies/Blue.webp')).toBe('skies/Blue.webp')
    expect(sharedPath('shared/skies/Blue.webp')).toBe('skies/Blue.webp')
    expect(canonicalPath('shared/skies/Blue.webp')).toBe('Shared/skies/Blue.webp')
    expect(canonicalPath('assets/Blue.webp')).toBe('assets/Blue.webp')
  })

  it.each([...UNSAFE_PATHS, undefined, 5, { toString: () => 'Shared/a.webp' }])('refuses %j', (path) => {
    expect(sharedPath(path)).toBeUndefined()
  })
})

describe('findSpelling', () => {
  it.each([
    [['Shared', 'shared'], 'Shared'],
    [['shared', 'a'], 'shared'],
    [['SHARED'], undefined],
  ])('in %j finds %s', (names, expected) => {
    expect(findSpelling('Shared', (name) => names.includes(name))).toBe(expected)
  })
})
