import { strFromU8, strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { openPackage } from './package.ts'
import { openZip } from './zip.ts'

const manifest = {
  format: 1, id: 'test.package', version: '1.0.0', title: 'Package', authors: ['Someone'], license: 'MIT',
  entry: 'main.js', thumbnail: 'thumbnail.webp', inputs: [], presets: [],
}

const files = (): Record<string, Uint8Array> => ({
  'manifest.json': strToU8(JSON.stringify(manifest)),
  'main.js': strToU8('export default {}'),
  'thumbnail.webp': new Uint8Array([1, 2, 3]),
})

function without(name: string): Uint8Array {
  const all = files()
  delete all[name]
  return zipSync(all)
}

/** Overwrites the unpacked size that the zip's central directory declares for each entry. */
function declareSizes(zip: Uint8Array, sizes: number[]): Uint8Array {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  let offset = view.getUint32(zip.length - 22 + 16, true)
  for (const size of sizes) {
    expect(view.getUint32(offset, true)).toBe(0x02014b50)
    view.setUint32(offset + 24, size, true)
    offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true)
  }
  return zip
}

/** Both ways to read a zip, which have the same limits. */
const readers = [openPackage, (bytes: Uint8Array) => openZip(bytes, 'Shared.zip')]

describe('openZip', () => {
  it('lists files, and unpacks each when asked', () => {
    const zip = openZip(zipSync({ a: strToU8('a'.repeat(100)), 'b/c': [strToU8('stored'), { level: 0 }] }), 'Shared.zip')
    expect(zip.paths).toEqual(['a', 'b/c'])
    expect(strFromU8(zip.read('a')!)).toBe('a'.repeat(100))
    expect(strFromU8(zip.read('b/c')!)).toBe('stored')
    expect(zip.read('constructor')).toBeUndefined()
  })

  it('names the zip when its contents are damaged', () => {
    const bytes = zipSync({ a: strToU8('some text to squeeze, some text to squeeze') })
    bytes.fill(0xff, 31, 45)
    const zip = openZip(bytes, 'Shared.zip')
    expect(() => zip.read('a')).toThrow('Shared.zip is not a valid zip file')
  })
})

describe('openPackage', () => {
  it('opens a zip and returns its manifest and files', () => {
    const opened = openPackage(zipSync({ ...files(), 'assets/a.bin': new Uint8Array([7, 8]) }))
    expect(opened.manifest).toEqual(manifest)
    expect(opened.file('assets/a.bin')).toEqual(new Uint8Array([7, 8]))
    expect(opened.has('assets/a.bin')).toBe(true)
  })

  it('opens a package without the pictures of its presets, which a player may have beside it', () => {
    const named = { ...manifest, presetThumbnails: 'presets.webp' }
    const opened = openPackage(zipSync({ ...files(), 'manifest.json': strToU8(JSON.stringify(named)) }))
    expect(opened.has('presets.webp')).toBe(false)
  })

  it.each(['assets/gone.webp', 'constructor'])('throws for the missing file %s, naming it', (path) => {
    const opened = openPackage(zipSync(files()))
    expect(() => opened.file(path)).toThrow(path)
    expect(opened.has(path)).toBe(false)
  })

  it('finds its own copies of shared files in either spelling, the capitalized one first', () => {
    const opened = openPackage(zipSync({ ...files(), 'shared/a': strToU8('small'), 'shared/b': strToU8('b'), 'Shared/a': strToU8('capital') }))
    for (const folder of ['Shared', 'shared']) {
      expect(strFromU8(opened.file(`${folder}/a`))).toBe('capital')
      expect(strFromU8(opened.file(`${folder}/b`))).toBe('b')
    }
    expect(opened.has('Shared/B')).toBe(false)
    expect(opened.has('SHARED/a')).toBe(false)
  })

  it('rejects bytes that are not a zip', () => {
    expect(() => openPackage(strToU8('not a zip file, just some text'))).toThrow(/zip/)
    expect(() => openPackage(new Uint8Array())).toThrow(/zip/)
  })

  it.each(['manifest.json', 'main.js', 'thumbnail.webp'])('rejects a package without %s', (name) => {
    expect(() => openPackage(without(name))).toThrow(name)
  })

  it('rejects an invalid manifest, saying what is wrong', () => {
    const invalid = { ...manifest, title: undefined }
    expect(() => openPackage(zipSync({ ...files(), 'manifest.json': strToU8(JSON.stringify(invalid)) }))).toThrow(/title/)
    expect(() => openPackage(zipSync({ ...files(), 'manifest.json': strToU8('{') }))).toThrow(/manifest\.json/)
  })

  it('rejects a declared unpacked size over 1 GiB, counted across files', () => {
    const MiB = 2 ** 20
    // Stored, because fflate itself refuses sizes that deflate could never reach.
    const stored = () => zipSync(files(), { level: 0 })
    for (const read of readers) {
      expect(() => read(declareSizes(stored(), [1025 * MiB]))).toThrow(/1 GiB/)
      expect(() => read(declareSizes(stored(), [1, 600 * MiB, 600 * MiB]))).toThrow(/1 GiB/)
    }
    expect(openPackage(declareSizes(stored(), [1, 400 * MiB, 600 * MiB])).manifest.id).toBe('test.package')
  })

  it('counts uncompressed files in full when they declare a size of 0 and share their bytes', () => {
    const COUNT = 300
    const zip = declareSizes(zipSync({ a: new Uint8Array(4 * 2 ** 20) }, { level: 0 }), [0])
    const end = zip.length - 22
    const directory = new DataView(zip.buffer, zip.byteOffset).getUint32(end + 16, true)
    const entry = zip.slice(directory, end)
    const bomb = new Uint8Array(directory + COUNT * entry.length + 22)
    bomb.set(zip.subarray(0, directory))
    for (let i = 0; i < COUNT; i++) bomb.set(entry, directory + i * entry.length)
    bomb.set(zip.subarray(end), bomb.length - 22)
    const view = new DataView(bomb.buffer, bomb.length - 22)
    view.setUint16(8, COUNT, true)
    view.setUint16(10, COUNT, true)
    view.setUint32(12, COUNT * entry.length, true)
    for (const read of readers) expect(() => read(bomb)).toThrow(/1 GiB/)
  })
})
