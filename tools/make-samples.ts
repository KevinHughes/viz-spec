// Makes the files in samples/: npm run samples. tools/samples.test.ts checks that they are what this makes.
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8 } from 'fflate'
import { packFolder, zip } from './pack.ts'

const project = fileURLToPath(new URL('..', import.meta.url))

export interface Sample {
  file: string
  /** Whether a player must open it. */
  valid: boolean
  why: string
  /** Part of what the reader in format/ says about an invalid one. Other readers can say it in their own words. */
  error?: string
}

const CODE = `// Fills the picture with a color that changes slowly.
export default {
  async create() {
    return {
      frame({ encoder, output, time }) {
        const light = 0.5 + 0.3 * Math.sin(time)
        const clearValue = { r: 0.2 * light, g: 0.6 * light, b: light, a: 1 }
        encoder.beginRenderPass({ colorAttachments: [{ view: output, loadOp: 'clear', storeOp: 'store', clearValue }] }).end()
      },
    }
  },
}
`
const MANIFEST = {
  format: 1,
  id: 'sample.color',
  version: '1.0.0',
  title: 'Color',
  authors: ['The authors of viz-spec'],
  license: 'MIT',
  entry: 'main.js',
  thumbnail: 'thumbnail.webp',
  inputs: [] as object[],
  presets: [] as object[],
}
const SPEED = { name: 'speed', type: 'float', default: 1, min: 0, max: 4 }

/** Every file of samples/, by its path there. */
export async function makeSamples(): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>()
  const samples: Sample[] = []
  const example = (name: string, sharedApart = false) => packFolder(join(project, 'examples', name), { sharedApart })
  // Any WebP image of the right size will do.
  const thumbnail = await (await import('sharp')).default({ create: { width: 480, height: 270, channels: 3, background: '#1f5c99' } }).webp({ lossless: true }).toBuffer()

  const add = (name: string, bytes: Uint8Array, why: string, error?: string) => {
    const file = `${error === undefined ? 'valid' : 'invalid'}/${name}.viz`
    files.set(file, bytes)
    samples.push({ file, valid: error === undefined, why, ...(error !== undefined && { error }) })
  }
  /** A package with a simple visualizer, apart from what a sample is about. */
  const simple = (manifest: object | string = {}, others: Record<string, Uint8Array | undefined> = {}) => {
    const text = typeof manifest === 'string' ? manifest : JSON.stringify({ ...MANIFEST, ...manifest }, null, 2)
    const contents: Record<string, Uint8Array | undefined> = { 'manifest.json': strToU8(text), 'main.js': strToU8(CODE), 'thumbnail.webp': thumbnail, ...others }
    return zip(new Map(Object.entries(contents).filter((entry): entry is [string, Uint8Array] => entry[1] !== undefined)))
  }
  const withInput = (input: object) => simple({ inputs: [input] })

  add('minimal', simple(), 'The least that a file needs, with code that no tool has changed.')
  add('rings', (await example('rings')).bytes, 'examples/rings: numbers and colors, with two presets.')
  add('bars', (await example('bars')).bytes, 'examples/bars: the spectrum, and no presets.')
  add('inputs', (await example('inputs')).bytes, 'examples/inputs: every type of input, pictures of the presets, and its own copy of a shared file.')
  const apart = await example('inputs', true)
  add('shared', apart.bytes, 'The same, but its sky is in the Shared folder beside it.')
  for (const [path, bytes] of apart.shared) files.set(`valid/${path}`, bytes)
  add('unknown-fields', simple({ mood: 'calm', inputs: [{ ...SPEED, unit: 'turns' }] }), 'Fields that the format does not know are ignored.')
  add('event-modes', simple({ inputs: [{ name: 'flash', type: 'event' }, ...['trigger', 'hold', 'toggle'].map((mode) => ({ name: mode, type: 'event', mode }))] }), 'Events without a mode, and with each of them.')
  add('categories', simple({ manufacturer: 'Sample Company', categories: ['patterns', 'slow colors'] }), 'A manufacturer and categories, one of them with a name of its own.')
  add('other-names', simple({ entry: 'code/start.js', thumbnail: 'pictures/small.webp' }, { 'main.js': undefined, 'thumbnail.webp': undefined, 'code/start.js': strToU8(CODE), 'pictures/small.webp': thumbnail }), 'Only manifest.json has a fixed name.')

  add('not-a-zip', strToU8('This is not a zip file.\n'), 'Not a zip file.', 'not a valid zip file')
  add('no-manifest', simple('', { 'manifest.json': undefined }), 'There is no manifest.json.', 'no file named manifest.json')
  add('broken-manifest', simple('{ "format": 1, '), 'The manifest is not JSON.', 'not valid JSON')
  add('newer-format', simple({ format: 2 }), 'A format that does not exist yet.', 'uses format 2')
  add('no-title', simple({ title: undefined }), 'A required field is missing.', 'title must be')
  add('manufacturer-in-list', simple({ manufacturer: ['Sample Company'] }), 'There is only one manufacturer, so it is not in a list.', 'manufacturer must be')
  add('category-without-list', simple({ categories: 'tunnel' }), 'Even a single category is in a list.', 'categories must be a list')
  add('uppercase-id', simple({ id: 'Sample.Color' }), 'An id has only lowercase letters, digits, hyphens and dots.', 'id must look like')
  add('no-code', simple({}, { 'main.js': undefined }), 'The file that `entry` names is missing.', 'no file named main.js')
  add('no-thumbnail', simple({}, { 'thumbnail.webp': undefined }), 'The file that `thumbnail` names is missing.', 'no file named thumbnail.webp')
  add('path-outside', simple({ entry: '../main.js' }), 'A path leaves the package.', 'entry must be a relative path')
  add('unknown-input-type', withInput({ name: 'tune', type: 'melody', default: 0 }), 'A type of input that does not exist.', 'unknown type "melody"')
  add('unknown-event-mode', withInput({ name: 'glow', type: 'event', mode: 'piano' }), 'A mode of an event that does not exist.', 'mode must be')
  add('same-input-twice', simple({ inputs: [SPEED, SPEED] }), 'Two inputs have the same name.', 'duplicate name')
  add('default-too-high', withInput({ ...SPEED, default: 5 }), 'A default is above `max`.', 'default must be within')
  add('own-image', withInput({ name: 'sky', type: 'image', default: `/own-image/${'0'.repeat(64)}` }), 'A manifest cannot name an image that a person added.', 'default must be a relative path')
  add('preset-without-input', simple({ presets: [{ name: 'Fast', values: { speed: 3 } }] }), 'A preset sets an input that does not exist.', 'no input named "speed"')
  add('preset-of-wrong-type', simple({ inputs: [SPEED], presets: [{ name: 'Fast', values: { speed: 'very' } }] }), 'A value in a preset has the wrong type.', 'invalid value for type float')
  add('no-such-default-preset', simple({ defaultPreset: 'Fast' }), '`defaultPreset` is not one of the presets.', 'is not in presets')

  files.set('samples.json', strToU8(`${JSON.stringify(samples, null, 2)}\n`))
  return files
}

if (import.meta.main) {
  const files = await makeSamples()
  const out = join(project, 'samples')
  for (const folder of ['valid', 'invalid']) await rm(join(out, folder), { recursive: true, force: true })
  for (const [path, bytes] of files) {
    await mkdir(dirname(join(out, path)), { recursive: true })
    await writeFile(join(out, path), bytes)
  }
  console.log(`Wrote ${files.size} files to ${out}`)
}
