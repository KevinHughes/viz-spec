// Makes a .viz file from a folder with its source: a manifest, code in TypeScript or JavaScript, shaders and images.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'esbuild'
import { zipSync } from 'fflate'
import type { Zippable } from 'fflate'
import { openPackage } from '../format/package.ts'
import { canonicalPath, sharedPath } from '../format/paths.ts'
import type { Manifest } from '../format/types.ts'
import { validateManifest } from '../format/validate.ts'
import { listFiles, nameOf, openShared } from './files.ts'

export interface PackOptions {
  /** Leaves the shared files out of the package. They then have to be beside it. */
  sharedApart?: boolean
  /** An image to use when there is no thumbnail yet, so that one can be drawn. */
  standInThumbnail?: Uint8Array
}

export interface Packed {
  manifest: Manifest
  bytes: Uint8Array
  /** The shared files that were left out, by their paths. */
  shared: Map<string, Uint8Array>
}

// Zip times have no time zone and fflate reads local fields, so this is the same everywhere.
const ZIP_TIME = new Date(1980, 0, 1)
const ALREADY_COMPRESSED = /\.(webp|png|jpe?g|ktx2|zip)$/i

/** Throws an Error that starts with the name of the folder. */
export async function packFolder(dir: string, options: PackOptions = {}): Promise<Packed> {
  try {
    return await pack(dir, options)
  } catch (cause) {
    throw new Error(`${nameOf(dir)}: ${cause instanceof Error ? cause.message : cause}`, { cause })
  }
}

async function pack(dir: string, { sharedApart = false, standInThumbnail }: PackOptions): Promise<Packed> {
  const files = await listFiles(dir)
  if (!files.has('manifest.json')) throw new Error('there is no manifest.json')
  const manifestBytes = await readFile(join(dir, 'manifest.json'))
  const manifest = parseManifest(new TextDecoder().decode(manifestBytes))

  const contents = new Map<string, Uint8Array>([['manifest.json', manifestBytes]])
  const source = [manifest.entry.replace(/\.js$/, '.ts'), manifest.entry].find((path) => files.has(path))
  if (!source) throw new Error(`there is no file ${manifest.entry}, and no .ts file to make it from`)
  contents.set(manifest.entry, await bundle(join(dir, source)))

  if (files.has(manifest.thumbnail)) contents.set(manifest.thumbnail, await readFile(join(dir, manifest.thumbnail)))
  else if (standInThumbnail) contents.set(manifest.thumbnail, standInThumbnail)
  else throw new Error(`there is no thumbnail ${manifest.thumbnail}. "viz pictures" draws it`)

  const sheet = manifest.presetThumbnails
  if (sheet !== undefined && files.has(sheet)) contents.set(sheet, await readFile(join(dir, sheet)))
  // The code can be in there too, and so can its source.
  const isAsset = (path: string) => path.startsWith('assets/') && path !== source && !contents.has(path)
  for (const path of files) if (isAsset(path)) contents.set(path, await readFile(join(dir, path)))

  const shared = await readShared(dir, manifest)
  if (!sharedApart) for (const [path, bytes] of shared) contents.set(path, bytes)

  const bytes = zip(contents)
  // Reads it back as a player will, so a package that one would refuse is never written.
  openPackage(bytes)
  return { manifest, bytes, shared: sharedApart ? shared : new Map() }
}

export function zip(contents: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const zippable: Zippable = {}
  for (const path of [...contents.keys()].sort()) {
    zippable[path] = [contents.get(path)!, { level: ALREADY_COMPRESSED.test(path) ? 0 : 9 }]
  }
  return zipSync(zippable, { mtime: ZIP_TIME })
}

function parseManifest(text: string): Manifest {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (cause) {
    throw new Error('manifest.json is not valid JSON', { cause })
  }
  const result = validateManifest(value)
  if (!result.ok) throw new Error(`invalid manifest.json: ${result.errors.join('; ')}`)
  return result.manifest
}

async function readShared(dir: string, { shared = [] }: Manifest): Promise<Map<string, Uint8Array>> {
  const result = new Map<string, Uint8Array>()
  if (shared.length === 0) return result
  const beside = await openShared(dir)
  for (const path of shared) {
    const bytes = sharedPath(path) === undefined ? undefined : await beside.read(path)
    if (!bytes) throw new Error(`the manifest lists ${path}, but there is no such file beside the folder`)
    result.set(canonicalPath(path), bytes)
  }
  return result
}

/** Puts the code and everything it imports into one module. */
async function bundle(entry: string): Promise<Uint8Array> {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    target: 'es2024',
    minify: true,
    loader: { '.wgsl': 'text' },
    outfile: 'main.js',
    write: false,
    metafile: true,
    logLevel: 'silent',
  })
  // esbuild leaves imports of web addresses in place, but a package must work on its own.
  const outside = Object.values(result.metafile.outputs).flatMap((output) => output.imports.map(({ path }) => path))
  if (outside.length > 0) throw new Error(`the code imports ${outside.join(', ')}, which can't be packed`)
  return result.outputFiles[0].contents
}
