// Turns sound into signals, for music in the player. Simple next to what a real player does, but it keeps the two rules
// that matter for visualizers: quiet music moves them as much as loud music, and levels don't jump too often.
import type { Signals } from '../format/types.ts'

export const SAMPLE_RATE = 44100
export const HISTORY_LENGTH = 4096
export const BIN_COUNT = 512
const BIN_WIDTH = SAMPLE_RATE / 2 / BIN_COUNT
/** Where bass, mids and treble meet, in hertz. */
const CROSSOVERS = [150, 2000]
/** The levels of loud sounds. */
const PEAKS = { bass: 0.92, mid: 0.72, treble: 0.58 }
/** Seconds until half of what counts as loud is forgotten. */
const MEMORY = 12
/** Sound quieter than this isn't made any louder. */
const LEAST_LOUD = 0.02

/** A rise by more than this needs permission. Otherwise a level can only creep up, by `CREEP` in a second. */
const SMALL_RISE = 0.08
const CREEP = 0.5
/** Seconds between two jumps of bass, mids or beat, so that no second has more than three. */
const GAP = 0.334
const TREBLE_GAP = 0.25
/** Bands that jump within this time make one change of the picture, not two. */
const TOGETHER = 0.08
const HOLD = 0.1

type Band = keyof typeof PEAKS
const BANDS = Object.keys(PEAKS) as Band[]
const FALL: Record<Band, number> = { bass: 0.07, mid: 0.1, treble: 0.03 }

export interface Ear {
  /**
   * Takes the latest samples, oldest first, and the spectrum of the newest ones, from 0 to 1. `time` is in seconds.
   * The result and its arrays are reused by the next call.
   */
  update(time: number, samples: Float32Array, spectrum: Float32Array): Signals
}

export function createEar(): Ear {
  const signals: Signals = {
    bass: 0, mid: 0, treble: 0, energy: 0, beat: 0, beatAverage: 0, syncPhase: 0, syncSpeed: 2,
    waveform: new Float32Array(512), spectrum: new Float32Array(BIN_COUNT), waveHistory: new Float32Array(HISTORY_LENGTH),
  }
  const loud: Record<Band, number> = { bass: LEAST_LOUD, mid: LEAST_LOUD, treble: LEAST_LOUD }
  let loudWave = LEAST_LOUD
  let last: number | undefined
  let lastJump = -Infinity
  let lastTreble = -Infinity
  let lastBeat = -Infinity
  /** Until when a band that may jump can go on rising. */
  const risesUntil: Record<Band, number> = { bass: -Infinity, mid: -Infinity, treble: -Infinity }

  function mayJump(band: Band, time: number): boolean {
    const isTogether = time - lastJump <= TOGETHER
    if (band === 'treble') {
      if (time - lastTreble < TREBLE_GAP || (!isTogether && time - lastJump < GAP / 2)) return false
      lastTreble = time
      return true
    }
    if (isTogether) return true
    if (time - lastJump < GAP) return false
    lastJump = time
    return true
  }

  function follow(band: Band, time: number, dt: number, target: number) {
    const value = signals[band]
    if (target <= value) signals[band] = Math.max(target, value * Math.exp(-dt / FALL[band]))
    else {
      if (time > risesUntil[band] && target - value > SMALL_RISE && mayJump(band, time)) risesUntil[band] = time + TOGETHER
      signals[band] = time <= risesUntil[band] ? target : Math.min(target, value + CREEP * dt)
    }
  }

  function followBeat(time: number, dt: number) {
    if (lastJump > lastBeat) {
      const passed = lastJump - lastBeat
      // Half and double the speed of the last beats are the same music, so only likely speeds count.
      if (passed < 1.2) signals.syncSpeed += (1 / passed - signals.syncSpeed) * 0.2
      lastBeat = lastJump
      signals.syncPhase = 0
    } else signals.syncPhase = (signals.syncPhase + dt * signals.syncSpeed) % 1
    const beats = (time - lastBeat) * signals.syncSpeed
    signals.beat = Math.exp(-6 * Math.max(0, beats - HOLD))
    signals.beatAverage += (signals.beat - signals.beatAverage) * (1 - Math.exp(-dt / 2))
  }

  return {
    update(time, samples, spectrum) {
      const dt = Math.min(Math.max(time - (last ?? time), 0), 0.1)
      last = time
      const forget = 0.5 ** (dt / MEMORY)
      const levels = measure(spectrum)
      for (const band of BANDS) {
        loud[band] = Math.max(LEAST_LOUD, levels[band], loud[band] * forget)
        follow(band, time, dt, (levels[band] / loud[band]) * PEAKS[band])
      }
      signals.energy = (signals.bass + signals.mid + signals.treble) / 3
      followBeat(time, dt)

      let peak = 0
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
      loudWave = Math.max(LEAST_LOUD, peak, loudWave * forget)
      for (let i = 0; i < HISTORY_LENGTH; i++) signals.waveHistory[i] = (samples[i] / loudWave) * 0.8
      signals.waveform.set(signals.waveHistory.subarray(HISTORY_LENGTH - signals.waveform.length))
      signals.spectrum.set(spectrum)
      return signals
    },
  }
}

/** The mean of the loudest quarter of each band, as a beat often fills only a few bins. */
function measure(spectrum: Float32Array): Record<Band, number> {
  const [low, high] = CROSSOVERS.map((hertz) => Math.round(hertz / BIN_WIDTH))
  const level = (from: number, to: number) => {
    const values = spectrum.slice(from, to).sort().reverse()
    const count = Math.max(1, Math.ceil(values.length / 4))
    return values.subarray(0, count).reduce((sum, value) => sum + value, 0) / count
  }
  return { bass: level(0, low), mid: level(low, high), treble: level(high, spectrum.length) }
}
