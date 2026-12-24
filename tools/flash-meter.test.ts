import { describe, expect, it } from 'vitest'
import { FlashMeter, isTooMuch } from './flash-meter.ts'

const RATE = 60
const WIDTH = 90
const HEIGHT = 60
type Paint = (x: number, y: number, seconds: number) => readonly [number, number, number]

const gray = (value: number) => [value, value, value] as const
const isOn = (hertz: number, seconds: number) => (seconds * hertz) % 1 < 0.5

/** Plays three seconds. A block is one pixel, so a field is 30 by 20. */
function play(paint: Paint, { seconds = 3, block = 1, rate = RATE } = {}) {
  const meter = new FlashMeter(WIDTH, HEIGHT, rate, block)
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4)
  for (let frame = 0; frame < seconds * rate; frame++) {
    for (let y = 0, at = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++, at += 4) pixels.set(paint(x, y, (frame + 0.5) / rate), at)
    }
    meter.add(pixels)
  }
  return meter.report()
}

describe('a flash of the whole picture', () => {
  it.each([[2, 2, false], [3, 3, false], [4, 4, true], [10, 10, true]])('at %i Hz counts %i in a second', (hertz, count, tooMuch) => {
    for (const rate of [30, 60]) {
      const { light, red } = play((_x, _y, t) => gray(isOn(hertz, t) ? 255 : 0), { rate })
      expect(light).toMatchObject({ count, area: 1 })
      expect(isTooMuch(light)).toBe(tooMuch)
      expect(light.framesOver > 0).toBe(tooMuch)
      expect(red.count).toBe(0)
    }
  })

  it('is found when it is smooth, too', () => {
    expect(play((_x, _y, t) => gray(128 + 100 * Math.sin(t * 5 * 2 * Math.PI))).light.count).toBe(5)
  })

  it('says when it was', () => {
    const { light } = play((_x, _y, t) => gray(t > 1 && t < 2 && isOn(5, t) ? 255 : 0))
    expect(light.count).toBe(5)
    expect(light.frame / RATE).toBeGreaterThan(1.8)
    expect(light.frame / RATE).toBeLessThanOrEqual(2)
  })

  it('needs a change of a tenth in light, not in the values of pixels', () => {
    // 0.02 and 0.10 of the light of white
    expect(play((_x, _y, t) => gray(isOn(5, t) ? 89 : 39)).light.count).toBe(0)
    expect(play((_x, _y, t) => gray(isOn(5, t) ? 100 : 39)).light.count).toBe(5)
  })

  it('does not count between two bright levels', () => {
    expect(play((_x, _y, t) => gray(isOn(5, t) ? 255 : 232)).light.count).toBe(0)
    expect(play((_x, _y, t) => gray(isOn(5, t) ? 255 : 225)).light.count).toBe(5)
  })
})

describe('the area', () => {
  const square = (size: number): Paint => (x, y, t) => gray(x >= 40 && x < 40 + size && y >= 30 && y < 30 + size && isOn(5, t) ? 255 : 0)

  it('may be a quarter of a field, and no more', () => {
    // 150 of the 600 blocks of a field are allowed.
    expect(play(square(12)).light.count).toBe(0)
    const { light } = play(square(13))
    expect(light.count).toBe(5)
    expect(light.area).toBeCloseTo(169 / 600)
  })

  it('has to be connected', () => {
    const spots: Paint = (x, y, t) => gray(x % 12 < 9 && y % 12 < 9 && isOn(5, t) ? 255 : 0)
    expect(play(spots).light.count).toBe(0)
  })

  it('has to flash together', () => {
    const halves = (shift: number): Paint => (x, _y, t) => gray(isOn(5, t + (Math.floor(x / 5) % 2) * shift) ? 255 : 0)
    expect(play(halves(0)).light.count).toBe(5)
    expect(play(halves(0.1)).light.count).toBe(0)
  })
})

describe('what is no flash', () => {
  it('a slow fade', () => {
    const { light } = play((_x, _y, t) => gray(255 * (1 - Math.abs(t - 1.5) / 1.5)))
    expect(light.count).toBeLessThanOrEqual(1)
  })

  it('stripes that move across the picture', () => {
    const stripes: Paint = (x, _y, t) => gray((x / 15 + t * 5) % 1 < 0.5 ? 255 : 0)
    expect(play(stripes).light.count).toBe(0)
  })

  it('a pattern that is finer than a block', () => {
    const checkers: Paint = (x, y, t) => gray((x + y + (isOn(10, t) ? 1 : 0)) % 2 ? 255 : 0)
    expect(play(checkers, { block: 2 }).light.count).toBe(0)
  })

  it('a picture that stands still', () => {
    expect(play((x, y) => gray((x * y) % 256))).toEqual({
      light: { count: 0, frame: 0, area: 0, framesOver: 0 }, red: { count: 0, frame: 0, area: 0, framesOver: 0 },
    })
  })
})

describe('stripes as wide as fields', () => {
  it('flash, since a large area changes at once', () => {
    const stripes: Paint = (x, _y, t) => gray((x / 60 + t * 5) % 1 < 0.5 ? 255 : 0)
    expect(isTooMuch(play(stripes).light)).toBe(true)
  })
})

describe('red', () => {
  it('counts when it is too dark for a flash of light', () => {
    const { light, red } = play((_x, _y, t) => [isOn(5, t) ? 150 : 0, 0, 0])
    expect(light.count).toBe(0)
    expect(red).toMatchObject({ count: 5, area: 1 })
  })

  it('has to be saturated', () => {
    expect(play((_x, _y, t) => (isOn(5, t) ? [150, 90, 60] : [0, 0, 0])).red.count).toBe(0)
  })
})
