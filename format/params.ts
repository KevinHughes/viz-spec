import { NO_IMAGE, ownImageId } from './image-values.ts'
import { canonicalPath, isPackagePath } from './paths.ts'
import type { Input, Manifest, Params, ParamValue } from './types.ts'

/** The most that a `text` input holds. */
export const MAX_TEXT = 500

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isNumberList(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every(isFiniteNumber)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Fits a value to an input, or returns undefined when it has the wrong type. */
export function coerce(input: Input, value: unknown): ParamValue | undefined {
  switch (input.type) {
    case 'float':
      return isFiniteNumber(value) ? clamp(value, input.min, input.max) : undefined
    case 'long':
      if (!isFiniteNumber(value)) return undefined
      return input.values.reduce((best, option) => (Math.abs(option - value) < Math.abs(best - value) ? option : best))
    case 'bool':
    case 'event':
      return typeof value === 'boolean' ? value : undefined
    case 'color':
      return isNumberList(value, 4) ? [value[0], value[1], value[2], value[3]] : undefined
    case 'point2D': {
      if (!isNumberList(value, 2)) return undefined
      const { min = [-Infinity, -Infinity], max = [Infinity, Infinity] } = input
      return [clamp(value[0], min[0], max[0]), clamp(value[1], min[1], max[1])]
    }
    case 'image': {
      // A person can always choose these.
      if (value === NO_IMAGE || ownImageId(value) !== undefined) return value as string
      if (!isPackagePath(value)) return undefined
      const same = (path: string) => canonicalPath(path) === canonicalPath(value)
      const allowed = !input.choices || same(input.default) || input.choices.some(same)
      return allowed ? value : undefined
    }
    case 'text':
      if (typeof value !== 'string') return undefined
      if (input.choices) return value === input.default || input.choices.includes(value) ? value : undefined
      return value.slice(0, MAX_TEXT)
  }
}

function defaultValue(input: Input): ParamValue {
  if (input.type === 'event') return false
  // Copied so that changing a parameter can't change the manifest.
  if (input.type === 'color') return [...input.default]
  if (input.type === 'point2D') return [...input.default]
  return input.default
}

export function defaultParams(inputs: Input[]): Params {
  return Object.fromEntries(inputs.map((input) => [input.name, defaultValue(input)]))
}

/** What sets the parameters, as in the manifest. */
export type ParamSource = Pick<Manifest, 'id' | 'inputs' | 'presets' | 'defaultPreset'>

/** Puts values over others, as far as they fit their inputs. */
function overlay(params: Params, inputs: Input[], values: Params): Params {
  for (const input of inputs) {
    const value = Object.hasOwn(values, input.name) ? coerce(input, values[input.name]) : undefined
    if (value !== undefined) params[input.name] = value
  }
  return params
}

const withoutEvents = (inputs: Input[]) => inputs.filter(({ type }) => type !== 'event')

/** Returns the defaults overlaid with the named preset. Events in it don't count, as they would go off at the start. */
export function applyPreset(manifest: ParamSource, name: string): Params {
  const preset = manifest.presets.find((candidate) => candidate.name === name)
  if (!preset) throw new Error(`Unknown preset "${name}" in ${manifest.id}`)
  return overlay(defaultParams(manifest.inputs), withoutEvents(manifest.inputs), preset.values)
}

/**
 * The parameters that a visualizer plays with: those of the preset, with `values` over them. Without a preset, or with
 * one that is gone, it has its usual ones. Values that don't fit are left out, and so are events.
 */
export function chosenParams(manifest: ParamSource, preset?: string, values: Params = {}): Params {
  const isKnown = preset !== undefined && manifest.presets.some(({ name }) => name === preset)
  const params = isKnown ? applyPreset(manifest, preset) : initialParams(manifest)
  return overlay(params, withoutEvents(manifest.inputs), values)
}

/** The parameters a visualizer starts with. */
export function initialParams(manifest: ParamSource): Params {
  return manifest.defaultPreset === undefined
    ? defaultParams(manifest.inputs)
    : applyPreset(manifest, manifest.defaultPreset)
}
