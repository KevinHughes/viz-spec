import { describe, expect, it } from 'vitest'
import { NO_IMAGE, ownImagePath } from './image-values.ts'
import { UNSAFE_PATHS } from './unsafe-paths.ts'
import { validateManifest } from './validate.ts'

const minimal = () => ({
  format: 1,
  id: 'test.minimal',
  version: '1.0.0',
  title: 'Minimal',
  authors: ['Someone'],
  license: 'MIT',
  entry: 'main.js',
  thumbnail: 'thumbnail.webp',
  inputs: [] as unknown[],
  presets: [] as unknown[],
})

const speed = { name: 'speed', type: 'float', default: 1, min: 0, max: 4 }
const mode = { name: 'mode', type: 'long', default: 0, values: [0, 1], labels: ['A', 'B'] }
const texture = { name: 'texture', type: 'image', default: 'assets/a.webp', choices: ['assets/a.webp', 'assets/b.webp'] }

const allInputs = [
  speed,
  mode,
  texture,
  { name: 'invert', type: 'bool', default: false },
  { name: 'tint', type: 'color', default: [1, 0.5, 0, 1] },
  { name: 'center', type: 'point2D', default: [0, 0], min: [-1, -1], max: [1, 1] },
  { name: 'flash', type: 'event' },
  { name: 'kick', type: 'event', mode: 'trigger' },
  { name: 'glow', type: 'event', mode: 'hold' },
  { name: 'storm', type: 'event', mode: 'toggle' },
  { name: 'words', type: 'text', default: '' },
  { name: 'font', type: 'text', default: 'Arial', choices: ['Futura'] },
]

function errorsOf(value: unknown): string {
  const result = validateManifest(value)
  return result.ok ? '' : result.errors.join('\n')
}

describe('validateManifest', () => {
  it('accepts a minimal valid manifest', () => {
    const value = minimal()
    expect(validateManifest(value)).toEqual({ ok: true, manifest: value })
  })

  it('accepts every input type, presets and optional fields', () => {
    expect(
      errorsOf({
        ...minimal(),
        description: 'All of it',
        source: { project: 'Example', file: 'a.txt', url: 'https://example.com' },
        manufacturer: 'Example',
        categories: ['tunnel', 'something new'],
        tags: ['test'],
        presetThumbnails: 'presets.webp',
        requires: { features: ['float32-filterable'] },
        inputs: allInputs,
        presets: [
          { name: 'Fast', values: { speed: 4, mode: 1, texture: 'assets/b.webp', invert: true }, tags: ['quick'] },
          { name: 'Blue', values: { tint: [0, 0, 1, 1], center: [0.5, 0.5] } },
        ],
        defaultPreset: 'Fast',
      }),
    ).toBe('')
  })

  it('ignores unknown fields at every level', () => {
    expect(
      errorsOf({
        ...minimal(),
        future: 1,
        source: { project: 'Example', future: 1 },
        requires: { future: 1 },
        inputs: [{ ...speed, future: 1 }],
        presets: [{ name: 'One', values: {}, future: 1 }],
      }),
    ).toBe('')
  })

  it('accepts a list of shared files in either spelling, also for image inputs', () => {
    const shared = ['Shared/a.webp', 'shared/skies/b.webp']
    const input = { ...texture, default: 'shared/a.webp', choices: ['Shared/a.webp', 'Shared/skies/b.webp'] }
    const presets = [{ name: 'P', values: { texture: 'shared/skies/b.webp' } }]
    expect(errorsOf({ ...minimal(), inputs: [input], presets, shared })).toBe('')
  })

  it.each(UNSAFE_PATHS)('rejects %j as a shared file', (path) => {
    expect(errorsOf({ ...minimal(), shared: [path] })).toMatch(/shared must be a list/)
  })

  it('rejects a newer format with a clear message', () => {
    expect(errorsOf({ ...minimal(), format: 2 })).toMatch(/newer version/)
  })

  it.each([undefined, 0, 1.5, '1'])('rejects format %s', (format) => {
    expect(errorsOf({ ...minimal(), format })).toMatch(/format/)
  })

  it.each(['id', 'version', 'title', 'license', 'entry', 'thumbnail', 'authors', 'inputs', 'presets'])(
    'rejects a missing %s, naming the field',
    (field) => {
      const value: Record<string, unknown> = minimal()
      delete value[field]
      expect(errorsOf(value)).toContain(field)
    },
  )

  it.each(['nodot', 'Upper.case', 'a..b', '.a', 'a.', 'a b.c', '../a.b'])('rejects id %j', (id) => {
    expect(errorsOf({ ...minimal(), id })).toMatch(/id/)
  })

  it.each([
    ['duplicate names', [speed, speed], /speed.*duplicate|duplicate.*speed/i],
    ['a float default above max', [{ ...speed, default: 5 }], /default/],
    ['a float default below min', [{ ...speed, default: -1 }], /default/],
    ['a float without min', [{ ...speed, min: undefined }], /min/],
    ['long values and labels of different length', [{ ...mode, labels: ['A'] }], /labels/],
    ['a long default outside values', [{ ...mode, default: 7 }], /default/],
    ['a wrong-typed default', [{ name: 'on', type: 'bool', default: 1 }], /default/],
    ['a color with three parts', [{ name: 'c', type: 'color', default: [0, 0, 0] }], /default/],
    ['a text that is a number', [{ name: 't', type: 'text', default: 1 }], /default/],
    ['a text with no choices', [{ name: 't', type: 'text', default: 'a', choices: [] }], /choices/],
    ['an unknown mode of an event', [{ name: 'x', type: 'event', mode: 'piano' }], /mode must be "trigger" or "hold" or "toggle"/],
    ['an unknown type', [{ name: 'x', type: 'audio' }], /type/],
    ['a missing name', [{ type: 'event' }], /name/],
    ['a non-object', [null], /inputs\[0\]/],
  ])('rejects inputs with %s', (_, inputs, message) => {
    expect(errorsOf({ ...minimal(), inputs })).toMatch(message)
  })

  it.each([
    ['an unknown input', { nope: 1 }, /nope/],
    ['an inherited property name', { constructor: 1 }, /constructor/],
    ['a wrong-typed float', { speed: 'fast' }, /speed/],
    ['a wrong-typed image', { texture: 3 }, /texture/],
    ['an unsafe image path', { texture: '../secret.webp' }, /texture/],
  ])('rejects a preset with %s', (_, values, message) => {
    expect(errorsOf({ ...minimal(), inputs: allInputs, presets: [{ name: 'P', values }] })).toMatch(message)
  })

  it('accepts no image anywhere, and an image that a person added nowhere', () => {
    const own = ownImagePath('0a'.repeat(32))
    const errorsWith = (first: string, choice: string, value: string) => {
      const inputs = [{ name: 'i', type: 'image', default: first, choices: ['a.webp', choice] }]
      return errorsOf({ ...minimal(), inputs, presets: [{ name: 'P', values: { i: value } }] })
    }
    expect(errorsWith(NO_IMAGE, NO_IMAGE, NO_IMAGE)).toBe('')
    expect(errorsWith(own, 'a.webp', 'a.webp')).toMatch(/default/)
    expect(errorsWith('a.webp', own, 'a.webp')).toMatch(/choices/)
    expect(errorsWith('a.webp', 'a.webp', own)).toMatch(/preset.*"?i"?/)
  })

  it('rejects duplicate preset names', () => {
    const preset = { name: 'Same', values: {} }
    expect(errorsOf({ ...minimal(), presets: [preset, preset] })).toMatch(/Same/)
  })

  it('rejects a defaultPreset that does not exist', () => {
    expect(errorsOf({ ...minimal(), defaultPreset: 'Gone' })).toMatch(/defaultPreset.*Gone/)
  })

  it.each(['/main.js', '../main.js', 'a/../main.js', 'a\\main.js', 'C:/main.js', ''])('rejects path %j', (path) => {
    expect(errorsOf({ ...minimal(), entry: path })).toMatch(/entry/)
    expect(errorsOf({ ...minimal(), thumbnail: path })).toMatch(/thumbnail/)
    expect(errorsOf({ ...minimal(), presetThumbnails: path })).toMatch(/presetThumbnails/)
    expect(errorsOf({ ...minimal(), inputs: [{ name: 'i', type: 'image', default: path }] })).toMatch(/default/)
    expect(
      errorsOf({ ...minimal(), inputs: [{ name: 'i', type: 'image', default: 'a.webp', choices: ['a.webp', path] }] }),
    ).toMatch(/choices/)
  })

  it.each([null, undefined, 1, 'text', []])('rejects %j without throwing', (value) => {
    expect(validateManifest(value).ok).toBe(false)
  })
})
