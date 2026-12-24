// Stands in for real audio: a 120 BPM pattern that depends only on the time, so captures and tests repeat.
import type { Signals } from '../format/types.ts'

const BEATS_PER_SECOND = 2
/** How much of a beat the kick stays at its peak, so that no beat falls between two frames. */
const KICK_HOLD = 0.1
const SAMPLE_RATE = 44100
const WAVE_LENGTH = 512
const HISTORY_LENGTH = 4096
const BIN_COUNT = 512
const BIN_WIDTH = SAMPLE_RATE / 2 / BIN_COUNT

type Level = 'bass' | 'mid' | 'treble'
/** Amplitudes add up to 1, which keeps the waveform within -1 to 1. Widths are in octaves. */
const TONES: { hertz: number; level: Level; amplitude: number; peak: number; width: number }[] = [
  { hertz: 55, level: 'bass', amplitude: 0.45, peak: 0.85, width: 0.7 },
  { hertz: 220, level: 'mid', amplitude: 0.25, peak: 0.7, width: 0.5 },
  { hertz: 880, level: 'mid', amplitude: 0.15, peak: 0.6, width: 0.4 },
  { hertz: 3520, level: 'treble', amplitude: 0.15, peak: 0.6, width: 0.4 },
]

const fract = (value: number) => value - Math.floor(value)
const unit = (value: number) => Math.min(Math.max(value, 0), 1)

const SPECTRUM_FLOOR = Float32Array.from({ length: BIN_COUNT }, (_, bin) => 0.25 * Math.exp(-bin / 120))
const SPECTRUM_PEAKS = TONES.map(({ hertz, peak, width }) =>
  Float32Array.from({ length: BIN_COUNT }, (_, bin) => {
    const octaves = Math.log2(((bin + 0.5) * BIN_WIDTH) / hertz)
    return peak * Math.exp(-((octaves / width) ** 2))
  }),
)

export interface SignalSource {
  /** Returns the signals at a time in seconds. The result and its arrays are reused by the next call. */
  update(time: number): Signals
}

/** Replaces numbers that aren't finite with 0, in place. Visualizers add sounds up, so a single one could spoil them for good. */
export function cleanSignals(signals: Signals): Signals {
  for (const name of LEVELS) if (!Number.isFinite(signals[name])) signals[name] = 0
  for (const name of WAVES) {
    const values = signals[name]
    for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) values[i] = 0
  }
  return signals
}
const LEVELS = ['bass', 'mid', 'treble', 'energy', 'beat', 'beatAverage', 'syncPhase', 'syncSpeed'] as const
const WAVES = ['waveform', 'spectrum', 'waveHistory'] as const

export function createSignals(): SignalSource {
  const waveHistory = new Float32Array(HISTORY_LENGTH)
  const signals: Signals = {
    bass: 0, mid: 0, treble: 0, energy: 0,
    beat: 0,
    // The mean of `beat` over a whole beat.
    beatAverage: KICK_HOLD + (1 - Math.exp(-6 * (1 - KICK_HOLD))) / 6,
    syncPhase: 0,
    // The phase goes round once per beat, not once per bar.
    syncSpeed: BEATS_PER_SECOND,
    waveform: new Float32Array(WAVE_LENGTH),
    spectrum: new Float32Array(BIN_COUNT),
    waveHistory,
  }

  const newest = waveHistory.subarray(HISTORY_LENGTH - WAVE_LENGTH)

  function updateWaves(time: number) {
    waveHistory.fill(0)
    for (const { hertz, level, amplitude } of TONES) {
      const gain = amplitude * signals[level]
      for (let i = 0; i < HISTORY_LENGTH; i++) {
        const sampleTime = time - (HISTORY_LENGTH - 1 - i) / SAMPLE_RATE
        waveHistory[i] += gain * Math.sin(2 * Math.PI * hertz * sampleTime)
      }
    }
    signals.waveform.set(newest)
  }

  function updateSpectrum() {
    const { spectrum, energy } = signals
    for (let bin = 0; bin < BIN_COUNT; bin++) {
      let value = SPECTRUM_FLOOR[bin] * energy
      for (let tone = 0; tone < TONES.length; tone++) value += SPECTRUM_PEAKS[tone][bin] * signals[TONES[tone].level]
      spectrum[bin] = unit(value)
    }
  }

  return {
    update(time) {
      const beats = time * BEATS_PER_SECOND
      const kick = Math.exp(-6 * Math.max(0, fract(beats) - KICK_HOLD))
      const snare = Math.exp(-8 * fract(beats / 2 + 0.5))
      const hat = Math.exp(-12 * fract(beats * 2))
      const swell = 0.75 + 0.25 * Math.sin(time * 0.4)
      signals.bass = unit(kick * swell)
      signals.mid = unit((0.25 + 0.6 * snare) * swell)
      signals.treble = unit((0.15 + 0.5 * hat) * swell)
      signals.energy = unit((signals.bass + signals.mid + signals.treble) / 3)
      signals.beat = kick
      signals.syncPhase = fract(beats)
      updateWaves(time)
      updateSpectrum()
      return signals
    },
  }
}
