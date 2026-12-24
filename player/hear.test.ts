import { expect, it } from 'vitest'
import { BIN_COUNT, createEar, HISTORY_LENGTH } from './hear.ts'

const RATE = 60
/** Plays bass drums and steady mids, and returns the levels of each frame. */
function hear({ beats, volume = 1, seconds = 12 }: { beats: number; volume?: number; seconds?: number }) {
  const ear = createEar()
  return Array.from({ length: seconds * RATE }, (_, frame) => {
    const time = frame / RATE
    const kick = Math.exp(-8 * ((time * beats) % 1))
    const spectrum = Float32Array.from({ length: BIN_COUNT }, (_, bin) => volume * (bin < 3 ? kick : 0.3))
    const samples = Float32Array.from({ length: HISTORY_LENGTH }, (_, i) => volume * kick * Math.sin(i / 20))
    const { bass, mid, treble, energy, beat, beatAverage, syncPhase, syncSpeed, waveform } = ear.update(time, samples, spectrum)
    return { bass, mid, treble, energy, beat, beatAverage, syncPhase, syncSpeed, wave: Math.max(...waveform.map(Math.abs)) }
  })
}
/** The frames in which a level begins to jump. */
const jumps = (values: number[]) => values.flatMap((value, i) => (i > 1 && value - values[i - 1] > 0.1 && values[i - 1] - values[i - 2] <= 0.1 ? [i] : []))

it('follows the beat', () => {
  const frames = hear({ beats: 2 })
  expect(jumps(frames.map(({ bass }) => bass)).length).toBeGreaterThan(20)
  expect(frames.at(-1)!.syncSpeed).toBeCloseTo(2, 0)
  for (const frame of frames) for (const value of Object.values(frame)) expect(Number.isFinite(value) && value >= 0 && value <= 3).toBe(true)
})

it('hears quiet music as loud as loud music', () => {
  const loudest = (volume: number) => Math.max(...hear({ beats: 2, volume }).slice(RATE).map(({ bass }) => bass))
  expect(loudest(0.2)).toBeCloseTo(loudest(1), 1)
})

it('never jumps more than three times a second', () => {
  for (const beats of [3.5, 5, 8, 11]) {
    for (const name of ['bass', 'beat'] as const) {
      const found = jumps(hear({ beats }).map((frame) => frame[name]))
      expect(found.length).toBeGreaterThan(5)
      for (const start of found) expect(found.filter((frame) => frame >= start && frame < start + RATE).length).toBeLessThanOrEqual(3)
    }
  }
})
