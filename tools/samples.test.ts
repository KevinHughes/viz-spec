// The samples have to be what they say they are, and the schema has to agree with the reader about them.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'
import { openPackage } from '../format/package.ts'
import { openZip } from '../format/zip.ts'
import schema from '../schema/manifest.schema.json' with { type: 'json' }
import samples from '../samples/samples.json' with { type: 'json' }
import { checkPackage } from './check.ts'
import { openShared } from './files.ts'
import { makeSamples } from './make-samples.ts'
import type { Sample } from './make-samples.ts'

const project = join(import.meta.dirname, '..')
const all = samples as Sample[]
const read = (sample: Sample) => readFile(join(project, 'samples', sample.file))
const matchesSchema = new Ajv2020({ allowUnionTypes: true }).compile(schema)
/** What a schema can't say, or what isn't about the manifest. */
const NOT_IN_SCHEMA = ['no-code', 'no-thumbnail', 'same-input-twice', 'default-too-high', 'preset-without-input', 'preset-of-wrong-type', 'no-such-default-preset']

it('are what npm run samples makes', async () => {
  const made = await makeSamples()
  const there = (await readdir(join(project, 'samples'), { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name !== 'README.md')
  expect(there).toHaveLength(made.size)
  for (const [path, bytes] of made) {
    expect(Buffer.compare(await readFile(join(project, 'samples', path)), bytes), `${path} differs. Run "npm run samples"`).toBe(0)
  }
})

it.each(all.filter(({ valid }) => valid))('$file is valid', async (sample) => {
  const bytes = await read(sample)
  const report = await checkPackage(bytes, await openShared(join(project, 'samples', sample.file)))
  expect(report.errors).toEqual([])
  expect(matchesSchema(report.manifest), JSON.stringify(matchesSchema.errors)).toBe(true)
})

describe('invalid samples', () => {
  it.each(all.filter(({ valid }) => !valid))('$file is refused', async (sample) => {
    const bytes = await read(sample)
    expect(() => openPackage(bytes)).toThrow(sample.error)
    const manifest = readManifest(bytes)
    const name = /([^/]+)\.viz$/.exec(sample.file)![1]
    if (manifest) expect(matchesSchema(manifest)).toBe(NOT_IN_SCHEMA.includes(name))
  })
})

function readManifest(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(openZip(bytes, 'It').read('manifest.json')))
  } catch {
    return undefined
  }
}
