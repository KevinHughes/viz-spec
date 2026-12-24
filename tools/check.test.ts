import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { checkPackage } from './check.ts'
import { openShared } from './files.ts'
import type { Shared } from './files.ts'

const nothing: Shared = { read: async () => undefined }
const thumbnail = await readFile(join(import.meta.dirname, '../examples/rings/thumbnail.webp'))
const code = 'export default { create() {} }'
const base = {
  format: 1, id: 'a.b', version: '1', title: 'T', authors: ['A'], license: 'MIT', entry: 'main.js', thumbnail: 't.webp',
  inputs: [] as object[], presets: [] as object[],
}
const make = (manifest: object = {}, files: Record<string, Uint8Array> = {}) =>
  zipSync({ 'manifest.json': strToU8(JSON.stringify({ ...base, ...manifest })), 'main.js': strToU8(code), 't.webp': thumbnail, ...files })
const check = (manifest?: object, files?: Record<string, Uint8Array>, shared = nothing) => checkPackage(make(manifest, files), shared)

it('finds nothing wrong with a good file', async () => {
  expect(await check()).toMatchObject({ errors: [], warnings: [] })
})

it.each([
  ['import x from "https://example.com/x.js"; export default x', 'imports https://example.com/x.js'],
  ['export const create = 1', 'no default export'],
  ['export default {', 'not a valid JavaScript module'],
])('refuses the code %s', async (text, error) => {
  expect((await check({}, { 'main.js': strToU8(text) })).errors).toEqual([expect.stringContaining(error)])
})

it('looks for every image', async () => {
  const inputs = [{ name: 'sky', type: 'image', default: 'assets/a.webp', choices: ['Shared/b.webp', '/no-image', 'assets/text.webp'] }]
  const { errors } = await check({ inputs }, { 'assets/text.webp': strToU8('text') })
  expect(errors).toEqual([
    expect.stringContaining('Shared/b.webp, for input "sky", is missing from the manifest\'s "shared" list'),
    expect.stringContaining('no file assets/a.webp'),
    expect.stringContaining('no file Shared/b.webp'),
    expect.stringContaining('assets/text.webp, for input "sky", is not a WebP'),
  ])
})

it('refuses files with unsafe paths', async () => {
  expect((await check({}, { '../evil.js': strToU8('') })).errors).toEqual([expect.stringContaining('unsafe path')])
})

it('warns of what is probably a mistake', async () => {
  const { errors, warnings } = await check({ authors: [], categories: ['Fractal', 'tunnel', 'cats'], license: 'Unknown', presetsThumbnails: 'x', presetThumbnails: 'p.webp', presets: [{ name: 'A', values: {} }] }, { 'p.webp': thumbnail })
  expect(errors).toEqual([])
  expect(warnings).toEqual([
    expect.stringContaining('presetsThumbnails'), expect.stringContaining('no authors'),
    'The category "Fractal" is usually written "fractals"', expect.stringContaining('license'),
    expect.stringContaining('are 480x270, but 1 presets need 240x135'),
  ])
})

const folder = { path: '' }
beforeEach(async () => void (folder.path = await mkdtemp(join(tmpdir(), 'viz-'))))
afterEach(() => rm(folder.path, { recursive: true, force: true }))

it('finds shared files in the folder first, then in the zip, in either spelling', async () => {
  await mkdir(join(folder.path, 'shared/a'), { recursive: true })
  await writeFile(join(folder.path, 'shared/a/one.txt'), 'folder')
  await writeFile(join(folder.path, 'Shared.zip'), zipSync({ 'a/one.txt': strToU8('zip'), 'Shared/two.txt': strToU8('two') }))
  const shared = await openShared(join(folder.path, 'x.viz'))
  const read = async (path: string) => (await shared.read(path).then((bytes) => bytes && new TextDecoder().decode(bytes)))
  expect(await read('Shared/a/one.txt')).toBe('folder')
  expect(await read('shared/two.txt')).toBe('two')
  for (const path of ['Shared/A/one.txt', 'Shared/../x.viz', 'a/one.txt', 'Shared/none']) expect(await read(path)).toBeUndefined()
})
