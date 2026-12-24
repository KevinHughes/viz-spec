import { strFromU8 } from 'fflate'
import { findSpelling, sharedPath, SHARED_FOLDER } from './paths.ts'
import type { Manifest } from './types.ts'
import { validateManifest } from './validate.ts'
import { unpackZip } from './zip.ts'

export interface VizPackage {
  manifest: Manifest
  has(path: string): boolean
  /** Returns the contents of a packaged file. Throws when there is no such file. */
  file(path: string): Uint8Array
}

/**
 * Opens a .viz file. Throws an Error that says what is wrong with a bad one. Files that it takes from the Shared folder
 * or Shared.zip beside it aren't checked.
 */
export function openPackage(bytes: Uint8Array): VizPackage {
  const files = unpackZip(bytes, 'The package')
  /** A package can hold its own copies of shared files, with either spelling of the folder. */
  const findFile = (path: string): string | undefined => {
    const shared = sharedPath(path)
    if (shared === undefined) return files.has(path) ? path : undefined
    const folder = findSpelling(SHARED_FOLDER, (name) => files.has(`${name}/${shared}`))
    return folder && `${folder}/${shared}`
  }
  const file = (path: string): Uint8Array => {
    const contents = files.get(findFile(path) ?? path)
    if (!contents) throw new Error(`The package has no file named ${path}`)
    return contents
  }

  const result = validateManifest(parseManifest(file('manifest.json')))
  if (!result.ok) throw new Error(`Invalid manifest.json: ${result.errors.join('; ')}`)
  const { manifest } = result
  file(manifest.entry)
  file(manifest.thumbnail)
  return { manifest, has: (path) => findFile(path) !== undefined, file }
}

function parseManifest(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(strFromU8(bytes))
  } catch (cause) {
    throw new Error('manifest.json is not valid JSON', { cause })
  }
}
