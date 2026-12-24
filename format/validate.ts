import { MAX_TEXT, coerce, isFiniteNumber, isNumberList } from './params.ts'
import { NO_IMAGE, ownImageId } from './image-values.ts'
import { isPackagePath, sharedPath } from './paths.ts'
import { FORMAT_VERSION } from './types.ts'
import type { Input, Manifest } from './types.ts'

export type ValidationResult = { ok: true; manifest: Manifest } | { ok: false; errors: string[] }

type Fields = Record<string, unknown>

const ID_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/
const PATH_RULE = "must be a relative path without '..' or '\\'"

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The categories that SPEC.md suggests. */
export const CATEGORIES = [
  'fire', 'flight', 'fractals', 'kaleidoscope', 'lines', 'liquid', 'organic', 'particles', 'patterns', 'shapes', 'space', 'spectrum',
  'text', 'tunnel', 'waveform',
]

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isText)
}

/** Checks a parsed manifest.json. Unknown fields are allowed, so newer files with additions still load. */
export function validateManifest(value: unknown): ValidationResult {
  if (!isObject(value)) return { ok: false, errors: ['The manifest must be an object'] }

  // A newer format may change anything, so its other fields aren't worth checking.
  if (isFiniteNumber(value.format) && value.format > FORMAT_VERSION) {
    return {
      ok: false,
      errors: [`This file uses format ${value.format}, which needs a newer version of this program (it reads format ${FORMAT_VERSION})`],
    }
  }

  const errors: string[] = []
  const check = (valid: boolean, message: string) => {
    if (!valid) errors.push(message)
  }

  check(value.format === FORMAT_VERSION, `format must be ${FORMAT_VERSION}`)
  check(typeof value.id === 'string' && ID_PATTERN.test(value.id), 'id must look like "author.name", in lowercase')
  for (const field of ['version', 'title', 'license']) check(isText(value[field]), `${field} must be non-empty text`)
  for (const field of ['entry', 'thumbnail']) check(isPackagePath(value[field]), `${field} ${PATH_RULE}`)
  check(value.presetThumbnails === undefined || isPackagePath(value.presetThumbnails), `presetThumbnails ${PATH_RULE}`)
  check(isTextList(value.authors), 'authors must be a list of names')
  check(value.description === undefined || typeof value.description === 'string', 'description must be text')
  check(value.manufacturer === undefined || isText(value.manufacturer), 'manufacturer must be non-empty text')
  check(value.categories === undefined || isTextList(value.categories), 'categories must be a list of text')
  check(value.tags === undefined || isTextList(value.tags), 'tags must be a list of text')

  check(
    value.shared === undefined || (Array.isArray(value.shared) && value.shared.every((path) => sharedPath(path) !== undefined)),
    'shared must be a list of paths that start with "Shared/"',
  )

  if (value.source !== undefined) {
    const source = value.source
    check(isObject(source) && isText(source.project), 'source.project must be non-empty text')
    if (isObject(source)) {
      check(source.file === undefined || typeof source.file === 'string', 'source.file must be text')
      check(source.url === undefined || typeof source.url === 'string', 'source.url must be text')
    }
  }
  if (value.requires !== undefined) {
    const requires = value.requires
    check(
      isObject(requires) && (requires.features === undefined || isTextList(requires.features)),
      'requires.features must be a list of WebGPU feature names',
    )
  }

  const inputs = checkInputs(value.inputs, errors)
  checkPresets(value, inputs, errors)

  return errors.length > 0 ? { ok: false, errors } : { ok: true, manifest: value as unknown as Manifest }
}

/** Returns each usable input by name, or null for an input that has errors of its own. */
function checkInputs(value: unknown, errors: string[]): Map<string, Input | null> {
  const inputs = new Map<string, Input | null>()
  if (!Array.isArray(value)) {
    errors.push('inputs must be a list')
    return inputs
  }
  value.forEach((input: unknown, index) => {
    const at = `inputs[${index}]`
    if (!isObject(input)) {
      errors.push(`${at} must be an object`)
      return
    }
    if (!isText(input.name)) {
      errors.push(`${at}.name must be non-empty text`)
      return
    }
    const label = `${at} (${input.name})`
    if (inputs.has(input.name)) {
      errors.push(`${label} has a duplicate name`)
      return
    }
    const problems = inputProblems(input)
    for (const field of ['label', 'hint', 'group']) {
      if (input[field] !== undefined && typeof input[field] !== 'string') problems.push(`${field} must be text`)
    }
    errors.push(...problems.map((problem) => `${label}: ${problem}`))
    inputs.set(input.name, problems.length === 0 ? (input as unknown as Input) : null)
  })
  return inputs
}

/** The images that people add belong to their app, so a manifest can't name one. */
const isImage = (value: unknown) => value === NO_IMAGE || isPackagePath(value)

const EVENT_MODES: unknown[] = ['trigger', 'hold', 'toggle']

/** Checks the fields that depend on the input's type. */
function inputProblems(input: Fields): string[] {
  const problems: string[] = []
  const check = (valid: boolean, message: string) => {
    if (!valid) problems.push(message)
  }

  switch (input.type) {
    case 'float': {
      const { min, max } = input
      check(isFiniteNumber(min), 'min must be a number')
      check(isFiniteNumber(max), 'max must be a number')
      check(isFiniteNumber(input.default), 'default must be a number')
      if (problems.length > 0) return problems
      check((min as number) <= (max as number), 'min must not be above max')
      check(coerce(input as unknown as Input, input.default) === input.default, 'default must be within min and max')
      return problems
    }
    case 'long': {
      const { values, labels } = input
      const validValues = Array.isArray(values) && values.length > 0 && values.every(isFiniteNumber)
      check(validValues, 'values must be a non-empty list of numbers')
      check(isTextList(labels), 'labels must be a list of text')
      if (problems.length > 0) return problems
      check((values as number[]).length === (labels as string[]).length, 'values and labels must have the same length')
      check((values as unknown[]).includes(input.default), 'default must be one of values')
      return problems
    }
    case 'bool':
      check(typeof input.default === 'boolean', 'default must be true or false')
      return problems
    case 'color':
      check(isNumberList(input.default, 4), 'default must be four numbers')
      return problems
    case 'point2D': {
      const { min, max } = input
      check(isNumberList(input.default, 2), 'default must be two numbers')
      check(min === undefined || isNumberList(min, 2), 'min must be two numbers')
      check(max === undefined || isNumberList(max, 2), 'max must be two numbers')
      if (problems.length > 0) return problems
      const point = input as unknown as Extract<Input, { type: 'point2D' }>
      for (const axis of [0, 1] as const) {
        const low = point.min?.[axis] ?? -Infinity
        const high = point.max?.[axis] ?? Infinity
        check(low <= high, 'min must not be above max')
        check(point.default[axis] >= low && point.default[axis] <= high, 'default must be within min and max')
      }
      return problems
    }
    case 'event':
      check(input.mode === undefined || EVENT_MODES.includes(input.mode), `mode must be ${EVENT_MODES.map((mode) => `"${mode}"`).join(' or ')}`)
      return problems
    case 'image':
      check(isImage(input.default), `default ${PATH_RULE}`)
      check(
        input.choices === undefined || (Array.isArray(input.choices) && input.choices.every(isImage)),
        `choices: each ${PATH_RULE}`,
      )
      return problems
    case 'text':
      check(typeof input.default === 'string' && input.default.length <= MAX_TEXT, `default must be text with up to ${MAX_TEXT} characters`)
      check(input.choices === undefined || (isTextList(input.choices) && input.choices.length > 0), 'choices must be a non-empty list of text')
      check(!isTextList(input.choices) || input.choices.every((choice) => choice.length <= MAX_TEXT), `choices: each must have up to ${MAX_TEXT} characters`)
      return problems
    default:
      return [`unknown type ${JSON.stringify(input.type)}`]
  }
}

function checkPresets(manifest: Fields, inputs: Map<string, Input | null>, errors: string[]): void {
  if (!Array.isArray(manifest.presets)) {
    errors.push('presets must be a list')
    return
  }
  const names = new Set<string>()
  manifest.presets.forEach((preset: unknown, index) => {
    const at = `presets[${index}]`
    if (!isObject(preset) || !isText(preset.name)) {
      errors.push(`${at}.name must be non-empty text`)
      return
    }
    const label = `${at} (${preset.name})`
    if (names.has(preset.name)) errors.push(`${label} has a duplicate name`)
    names.add(preset.name)
    if (preset.tags !== undefined && !isTextList(preset.tags)) errors.push(`${label}: tags must be a list of text`)
    if (!isObject(preset.values)) {
      errors.push(`${label}: values must be an object`)
      return
    }
    for (const [name, value] of Object.entries(preset.values)) {
      const input = inputs.get(name)
      if (input === undefined) errors.push(`${label}: there is no input named "${name}"`)
      else if (input && (coerce(input, value) === undefined || ownImageId(value) !== undefined)) {
        errors.push(`${label}: "${name}" has an invalid value for type ${input.type}`)
      }
    }
  })

  const { defaultPreset } = manifest
  if (defaultPreset !== undefined && !(typeof defaultPreset === 'string' && names.has(defaultPreset))) {
    errors.push(`defaultPreset ${JSON.stringify(defaultPreset)} is not in presets`)
  }
}
