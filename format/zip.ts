// Reads zip files, which may come from anyone, within a limit on what they unpack to. `name` is for error messages.
import { unzipSync } from 'fflate'
import type { UnzipFileFilter, Unzipped } from 'fflate'

const MAX_UNPACKED_BYTES = 2 ** 30

/** Unpacks everything. Returns the files by their paths. */
export function unpackZip(bytes: Uint8Array, name: string): Map<string, Uint8Array> {
  listEntries(bytes, name)
  return new Map(Object.entries(unzip(bytes, name)))
}

export interface ZipFile {
  paths: string[]
  /** Unpacks one file. Returns undefined when there is no such file. Throws if it takes more than `maxBytes`. */
  read(path: string, maxBytes?: number): Uint8Array | undefined
}

/** Reads only the list of files. Keeps the zip, and unpacks each file when asked. */
export function openZip(bytes: Uint8Array, name: string): ZipFile {
  const entries = listEntries(bytes, name)
  return {
    paths: [...entries.keys()],
    read(path, maxBytes = Infinity) {
      const wanted = entries.get(path)
      if (wanted === undefined) return undefined
      if (wanted.size > maxBytes) throw new Error(`${path} in ${name} is larger than ${maxBytes / 2 ** 20} MiB`)
      // Goes by number, as many entries can have the same path.
      let number = 0
      return unzip(bytes, name, () => number++ === wanted.number)[path]
    },
  }
}

interface Entry { number: number; size: number }

/**
 * Returns the number and size of each entry by its path, without inflating anything. Adds up the most that each can take: fflate
 * never writes past a declared size, but copies an uncompressed file whole, whatever size it declares.
 */
function listEntries(bytes: Uint8Array, name: string): Map<string, Entry> {
  const entries = new Map<string, Entry>()
  let total = 0
  let number = 0
  unzip(bytes, name, ({ name: path, size: packedSize, originalSize }) => {
    const size = Math.max(packedSize, originalSize)
    entries.set(path, { number: number++, size })
    total += size
    return false
  })
  if (total > MAX_UNPACKED_BYTES) throw new Error(`${name} unpacks to more than 1 GiB`)
  return entries
}

function unzip(bytes: Uint8Array, name: string, filter?: UnzipFileFilter): Unzipped {
  try {
    return unzipSync(bytes, { filter })
  } catch (cause) {
    throw new Error(`${name} is not a valid zip file`, { cause })
  }
}
