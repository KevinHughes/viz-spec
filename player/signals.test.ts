import { describe, expect, it } from 'vitest'
import type { Signals } from '../format/types.ts'
import { cleanSignals, createSignals } from './signals.ts'

const copy = (signals: Signals): Signals => structuredClone(signals)
const range = (values: Float32Array) => [Math.min(...values), Math.max(...values)]

describe('createSignals', () => {
  it('gives equal output for equal time, whatever came before', () => {
    const used = createSignals()
    const first = copy(used.update(12.34))
    used.update(50)
    expect(copy(used.update(12.34))).toEqual(first)
    expect(copy(createSignals().update(12.34))).toEqual(first)
    expect(copy(used.update(12.5))).not.toEqual(first)
  })

  it('keeps every value in range for 60 seconds', () => {
    const signals = createSignals()
    for (let i = 0; i < 1000; i++) {
      const now = signals.update(i * 0.06)
      for (const name of ['bass', 'mid', 'treble', 'energy', 'beat', 'beatAverage', 'syncPhase'] as const) {
        expect(now[name], `${name} at ${i}`).toBeGreaterThanOrEqual(0)
        expect(now[name], `${name} at ${i}`).toBeLessThanOrEqual(1)
      }
      for (const [name, floor] of [['waveform', -1], ['waveHistory', -1], ['spectrum', 0]] as const) {
        const [low, high] = range(now[name])
        expect(low, `${name} at ${i}`).toBeGreaterThanOrEqual(floor)
        expect(high, `${name} at ${i}`).toBeLessThanOrEqual(1)
      }
    }
  })

  it('hits the bass on every beat at 120 BPM', () => {
    const signals = createSignals()
    for (let beat = 1; beat < 20; beat++) {
      const before = signals.update(beat * 0.5 - 0.01).bass
      expect(signals.update(beat * 0.5).bass).toBeGreaterThanOrEqual(3 * before)
    }
  })

  it('reports the rhythm: one bar every 2 seconds', () => {
    const signals = createSignals()
    expect(signals.update(0.5)).toMatchObject({ syncPhase: 0, syncSpeed: 2, beat: 1 })
    expect(signals.update(0.75).syncPhase).toBe(0.5)
    expect(signals.update(0).beatAverage).toBeCloseTo(0.266, 3)
  })

  it('reports the true average of the beat', () => {
    const signals = createSignals()
    let sum = 0
    for (let i = 0; i < 1000; i++) sum += signals.update((i + 0.5) / 2000).beat
    expect(sum / 1000).toBeCloseTo(signals.update(0).beatAverage, 4)
  })

  it('crosses the level that makes cameras jump as often at any frame rate', () => {
    const crossings = (fps: number, offset: number) => {
      const signals = createSignals()
      let count = 0
      let last = 1
      for (let frame = 0; frame < 10 * fps; frame++) {
        const { bass } = signals.update((frame + offset) / fps)
        if (last < 0.78 && bass > 0.78) count++
        last = bass
      }
      return count
    }
    const counts = [30, 60, 120].flatMap((fps) => [0, 0.5].map((offset) => crossings(fps, offset)))
    expect(Math.min(...counts)).toBeGreaterThan(10)
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
  })

  it('has the documented array lengths and reuses the arrays', () => {
    const signals = createSignals()
    const { waveform, spectrum, waveHistory } = signals.update(0)
    expect([waveform.length, spectrum.length, waveHistory.length]).toEqual([512, 512, 4096])
    const later = signals.update(1)
    expect(later.waveform).toBe(waveform)
    expect(later.spectrum).toBe(spectrum)
    expect(later.waveHistory).toBe(waveHistory)
  })

  it('makes the waveform the newest part of the history, and not silent', () => {
    const { waveform, waveHistory } = createSignals().update(3.02)
    expect(waveform).toEqual(waveHistory.slice(-512))
    expect(range(waveform)[1]).toBeGreaterThan(0.1)
  })

  it('peaks in the spectrum at the bass band on a beat', () => {
    const signals = createSignals()
    const beat = signals.update(2).spectrum.slice()
    const between = signals.update(2.45).spectrum
    expect(beat[1]).toBeGreaterThan(0.5)
    expect(beat[1]).toBeGreaterThan(beat[10])
    expect(beat[1]).toBeGreaterThan(3 * between[1])
    expect(beat[81]).toBeGreaterThan(beat[200])
  })
})

it('the sync phase goes round once per beat, at the speed it reports', () => {
  const source = createSignals()
  const start = source.update(3.1).syncPhase
  const { syncPhase, syncSpeed } = source.update(3.2)
  expect(syncSpeed).toBe(2)
  expect(syncPhase - start).toBeCloseTo(0.1 * syncSpeed, 5)
})

it('cleans numbers that are not finite, and leaves the others alone', () => {
  const signals = createSignals().update(3.02)
  const good = copy(signals)
  expect(cleanSignals(signals)).toEqual(good)
  Object.assign(signals, { bass: NaN, beat: Infinity, syncSpeed: -Infinity })
  signals.waveform[3] = signals.spectrum[0] = signals.waveHistory[4095] = NaN
  good.waveform[3] = good.spectrum[0] = good.waveHistory[4095] = 0
  expect(copy(cleanSignals(signals))).toEqual({ ...good, bass: 0, beat: 0, syncSpeed: 0 })
})
