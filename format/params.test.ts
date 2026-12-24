import { describe, expect, it } from 'vitest'
import type { Input, Manifest } from './types.ts'
import { NO_IMAGE, ownImagePath } from './image-values.ts'
import { applyPreset, chosenParams, coerce, defaultParams, initialParams } from './params.ts'

const float: Input = { name: 'speed', type: 'float', default: 1, min: 0, max: 4 }
const long: Input = { name: 'mode', type: 'long', default: 2, values: [2, 5, 10], labels: ['A', 'B', 'C'] }
const bool: Input = { name: 'invert', type: 'bool', default: true }
const color: Input = { name: 'tint', type: 'color', default: [1, 0.5, 0, 1] }
const point: Input = { name: 'center', type: 'point2D', default: [0, 0], min: [-1, -2], max: [1, 2] }
const event: Input = { name: 'flash', type: 'event' }
const id = '0a'.repeat(32)
const image: Input = { name: 'texture', type: 'image', default: 'a.webp', choices: ['b.webp'] }
const text: Input = { name: 'words', type: 'text', default: 'Hello' }
const font: Input = { name: 'font', type: 'text', default: 'Arial', choices: ['Futura'] }
const inputs = [float, long, bool, color, point, event, image]

const defaults = {
  speed: 1, mode: 2, invert: true, tint: [1, 0.5, 0, 1], center: [0, 0], flash: false, texture: 'a.webp',
}

const manifest: Manifest = {
  format: 1, id: 'test.params', version: '1.0.0', title: 'Params', authors: [], license: 'MIT',
  entry: 'main.js', thumbnail: 'thumbnail.webp', inputs,
  presets: [{ name: 'Fast', values: { speed: 3, texture: 'b.webp' } }],
}

describe('defaultParams', () => {
  it('returns every default, and false for events', () => {
    expect(defaultParams(inputs)).toEqual(defaults)
  })

  it('copies arrays, so changing a value leaves the manifest alone', () => {
    const params = defaultParams(inputs)
    ;(params.tint as number[])[0] = 9
    expect(color.default).toEqual([1, 0.5, 0, 1])
  })
})

describe('coerce', () => {
  it.each<[string, Input, unknown, unknown]>([
    ['keeps a float in range', float, 2.5, 2.5],
    ['clamps a float above max', float, 9, 4],
    ['clamps a float below min', float, -9, 0],
    ['snaps a long to the nearest value', long, 6, 5],
    ['snaps a long beyond the last value', long, 99, 10],
    ['keeps a bool', bool, false, false],
    ['keeps an event', event, true, true],
    ['keeps a text', text, 'Any <b>text</b>', 'Any <b>text</b>'],
    ['keeps an empty text', text, '', ''],
    ['cuts a long text off', text, 'a'.repeat(600), 'a'.repeat(500)],
    ['keeps a choice', font, 'Futura', 'Futura'],
    ['keeps the default, which need not be among the choices', font, 'Arial', 'Arial'],
    ['keeps a color', color, [0, 0, 1, 1], [0, 0, 1, 1]],
    ['clamps each part of a point', point, [5, -5], [1, -2]],
    ['keeps a listed image', image, 'b.webp', 'b.webp'],
    ['keeps the default image', image, 'a.webp', 'a.webp'],
    ['keeps no image, though it is not listed', image, NO_IMAGE, NO_IMAGE],
    ["keeps one of the person's images", image, ownImagePath(id), ownImagePath(id)],
  ])('%s', (_, input, value, expected) => {
    expect(coerce(input, value)).toEqual(expected)
  })

  it.each<[string, Input, unknown]>([
    ['NaN for a float', float, NaN],
    ['Infinity for a float', float, Infinity],
    ['a string for a float', float, '1'],
    ['NaN for a long', long, NaN],
    ['a number for a bool', bool, 1],
    ['a string for an event', event, 'true'],
    ['a number for a text', text, 3],
    ['a text that is no choice', font, 'Wingdings'],
    ['a short color', color, [1, 1, 1]],
    ['a color holding NaN', color, [1, 1, 1, NaN]],
    ['a long point', point, [1, 1, 1]],
    ['a number for an image', image, 1],
    ['an unlisted image', image, 'c.webp'],
    ['an image with a bad id', image, ownImagePath('../settings')],
    ['null', float, null],
    ['undefined', float, undefined],
  ])('rejects %s', (_, input, value) => {
    expect(coerce(input, value)).toBeUndefined()
  })
})

describe('presets', () => {
  it('overlays a preset on the defaults', () => {
    expect(applyPreset(manifest, 'Fast')).toEqual({ ...defaults, speed: 3, texture: 'b.webp' })
  })

  it('throws for an unknown preset, naming it', () => {
    expect(() => applyPreset(manifest, 'Gone')).toThrow(/Gone/)
  })

  it('leaves out events of a preset, which would go off at the start', () => {
    const source = { id: 'a.b', inputs, presets: [{ name: 'A', values: { flash: true, speed: 2 } }], defaultPreset: 'A' }
    expect(initialParams(source)).toMatchObject({ flash: false, speed: 2 })
  })

  it('puts chosen values over a preset, without events and what does not fit', () => {
    const values = { speed: 9, mode: 'x', invert: false, flash: true, texture: 'gone.webp', other: 1 }
    expect(chosenParams(manifest, 'Fast', values)).toEqual({ ...defaults, speed: 4, invert: false, texture: 'b.webp' })
    expect(chosenParams({ ...manifest, defaultPreset: 'Fast' }, 'Gone')).toEqual(applyPreset(manifest, 'Fast'))
    expect(chosenParams(manifest)).toEqual(defaults)
  })

  it('starts from defaultPreset when present, and from the defaults otherwise', () => {
    expect(initialParams({ ...manifest, defaultPreset: 'Fast' }).speed).toBe(3)
    expect(initialParams(manifest)).toEqual(defaults)
  })
})
