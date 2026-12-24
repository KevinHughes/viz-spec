// Checks a .viz file without running it: everything in SPEC.md that can be seen from the outside.
import { build } from 'esbuild'
import { openPackage } from '../format/package.ts'
import { CATEGORIES } from '../format/validate.ts'
import type { VizPackage } from '../format/package.ts'
import { NO_IMAGE } from '../format/image-values.ts'
import { canonicalPath, isPackagePath, sharedPath } from '../format/paths.ts'
import { SHEET_PICTURE, sheetSize } from '../format/preset-sheet.ts'
import type { Manifest } from '../format/types.ts'
import { openZip } from '../format/zip.ts'
import { readImageHeader } from '../player/image-size.ts'
import type { Shared } from './files.ts'

export interface Report {
  /** What breaks the rules. A player may refuse the file, or it may not work. */
  errors: string[]
  /** What is allowed, but probably not meant. */
  warnings: string[]
  manifest?: Manifest
}

const THUMBNAIL = { width: 480, height: 270 }
const KNOWN_FIELDS = new Set([
  'format', 'id', 'version', 'title', 'description', 'authors', 'manufacturer', 'license', 'source', 'categories', 'tags', 'entry', 'thumbnail',
  'presetThumbnails', 'requires', 'inputs', 'presets', 'defaultPreset', 'shared', '$schema',
])

export async function checkPackage(bytes: Uint8Array, shared: Shared): Promise<Report> {
  const errors: string[] = []
  const warnings: string[] = []
  let pkg: VizPackage
  try {
    pkg = openPackage(bytes)
  } catch (error) {
    return { errors: [(error as Error).message], warnings }
  }
  const { manifest } = pkg

  for (const path of openZip(bytes, 'The package').paths) {
    if (!isPackagePath(path)) errors.push(`The package has a file with an unsafe path: ${JSON.stringify(path)}`)
  }
  for (const field of Object.keys(manifest)) {
    if (!KNOWN_FIELDS.has(field)) warnings.push(`The manifest has a field that the format doesn't know: ${field}`)
  }
  if (manifest.authors.length === 0) warnings.push('The manifest names no authors')
  for (const category of manifest.categories ?? []) {
    const usual = CATEGORIES.find((name) => stem(name) === stem(category))
    if (usual !== undefined && usual !== category) warnings.push(`The category "${category}" is usually written "${usual}"`)
  }
  if (manifest.license.toLowerCase() === 'unknown') warnings.push('The license is unknown, so nobody may be allowed to share the file')

  errors.push(...(await codeProblems(pkg.file(manifest.entry))))
  checkThumbnail(pkg, errors, warnings)
  checkPresetPictures(pkg, warnings)
  await checkImages(pkg, shared, errors)
  return { errors, warnings, manifest }
}

/** The same for "Fractal" and "fractals". */
const stem = (name: string) => name.trim().toLowerCase().replace(/s$/, '')

/** Reads the code without running it. */
async function codeProblems(code: Uint8Array): Promise<string[]> {
  try {
    const { metafile } = await build({
      stdin: { contents: code, loader: 'js' },
      bundle: true,
      packages: 'external',
      external: ['*'],
      format: 'esm',
      outfile: 'main.js',
      write: false,
      metafile: true,
      logLevel: 'silent',
    })
    const [output] = Object.values(metafile.outputs)
    const problems = output.imports.map(({ path }) => `The code imports ${path}, but it must work on its own`)
    if (!output.exports.includes('default')) problems.push('The code has no default export')
    return problems
  } catch (error) {
    return [`The code is not a valid JavaScript module: ${(error as Error).message.split('\n').at(1) ?? error}`]
  }
}

function checkThumbnail({ manifest, file }: VizPackage, errors: string[], warnings: string[]) {
  const header = readImageHeader(file(manifest.thumbnail))
  if (header?.type !== 'image/webp') errors.push(`The thumbnail ${manifest.thumbnail} is not a WebP image`)
  else if (header.width !== THUMBNAIL.width || header.height !== THUMBNAIL.height) {
    warnings.push(`The thumbnail is ${header.width}x${header.height}, and should be ${THUMBNAIL.width}x${THUMBNAIL.height}`)
  }
}

/** A file without them still works, so nothing here is an error. */
function checkPresetPictures({ manifest, has, file }: VizPackage, warnings: string[]) {
  const { presetThumbnails: path, presets } = manifest
  if (path === undefined) return
  if (!has(path)) return void warnings.push(`The pictures of the presets, ${path}, are missing`)
  const header = readImageHeader(file(path))
  const { columns, rows } = sheetSize(presets.length)
  const [width, height] = [columns * SHEET_PICTURE.width, rows * SHEET_PICTURE.height]
  if (header?.type !== 'image/webp') warnings.push(`The pictures of the presets, ${path}, are not a WebP image`)
  else if (header.width !== width || header.height !== height) {
    warnings.push(`The pictures of the presets are ${header.width}x${header.height}, but ${presets.length} presets need ${width}x${height}`)
  }
}

async function checkImages({ manifest, has, file }: VizPackage, shared: Shared, errors: string[]) {
  const listed = new Set((manifest.shared ?? []).map(canonicalPath))
  const uses = new Map([...listed].map((path) => [path, 'the "shared" list']))
  for (const [path, use] of imagePaths(manifest)) {
    uses.set(canonicalPath(path), use)
    if (sharedPath(path) !== undefined && !listed.has(canonicalPath(path))) {
      errors.push(`${path}, for ${use}, is missing from the manifest's "shared" list`)
    }
  }
  for (const [path, use] of uses) {
    try {
      const bytes = has(path) ? file(path) : await shared.read(path)
      if (!bytes) errors.push(`There is no file ${path}, for ${use}`)
      // What is only in the list can be any data.
      else if (use !== 'the "shared" list' && !readImageHeader(bytes)) errors.push(`${path}, for ${use}, is not a WebP, PNG or JPEG image`)
    } catch (error) {
      errors.push(`${path}, for ${use}: ${(error as Error).message}`)
    }
  }
}

/** Every image that an input can start with, offer or get from a preset, with what names it. */
function imagePaths({ inputs, presets }: Manifest): [path: string, use: string][] {
  return inputs.flatMap((input): [string, string][] => {
    if (input.type !== 'image') return []
    const own = [input.default, ...(input.choices ?? [])].map((path): [string, string] => [path, `input "${input.name}"`])
    const fromPresets = presets
      .filter(({ values }) => Object.hasOwn(values, input.name))
      .map(({ name, values }): [string, string] => [values[input.name] as string, `preset "${name}"`])
    return [...own, ...fromPresets].filter(([path]) => path !== NO_IMAGE)
  })
}
