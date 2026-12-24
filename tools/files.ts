// Finds what a command is given: .viz files, and folders with the source of a visualizer.
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { findSpelling, MAX_SHARED_BYTES, SHARED_FOLDER, SHARED_ZIP, sharedPath } from '../format/paths.ts'
import { openZip } from '../format/zip.ts'
import type { ZipFile } from '../format/zip.ts'

export interface Shared {
  /** Reads a path that starts with Shared/. Gives nothing if there is no such file. */
  read(path: string): Promise<Uint8Array | undefined>
}

export async function isFolder(path: string): Promise<boolean> {
  const found = await stat(path).catch((error: NodeJS.ErrnoException) => {
    throw error.code === 'ENOENT' ? new Error(`There is no file or folder ${path}`) : error
  })
  return found.isDirectory()
}

/** What is beside a .viz file or a source folder: the folder first, then the zip. */
export async function openShared(beside: string): Promise<Shared> {
  const parent = dirname(resolve(beside))
  const entries = await readdir(parent, { withFileTypes: true })
  // Reads the names, since many disks ignore case, and the rules don't.
  const folder = findSpelling(SHARED_FOLDER, (name) => entries.some((entry) => entry.name === name && entry.isDirectory()))
  const zip = findSpelling(SHARED_ZIP, (name) => entries.some((entry) => entry.name === name && entry.isFile()))
  let files: Promise<Set<string>> | undefined
  let opened: Promise<ZipFile> | undefined

  return {
    async read(path) {
      const wanted = sharedPath(path)
      if (wanted === undefined) return undefined
      if (folder) {
        files ??= listFiles(join(parent, folder))
        if ((await files).has(wanted)) {
          const file = join(parent, folder, wanted)
          if ((await stat(file)).size > MAX_SHARED_BYTES) throw new Error(`${path} is larger than ${MAX_SHARED_BYTES / 2 ** 20} MiB`)
          return readFile(file)
        }
      }
      if (!zip) return undefined
      opened ??= readFile(join(parent, zip)).then((bytes) => openZip(bytes, zip))
      return findInZip(await opened, wanted)
    },
  }
}

/** The zip holds what the folder would, or the folder itself. */
function findInZip(zip: ZipFile, wanted: string): Uint8Array | undefined {
  return zip.read(wanted, MAX_SHARED_BYTES) ?? zip.read(`${SHARED_FOLDER}/${wanted}`, MAX_SHARED_BYTES) ?? zip.read(`${SHARED_FOLDER.toLowerCase()}/${wanted}`, MAX_SHARED_BYTES)
}

/** Every file in a folder, as paths with forward slashes, without hidden ones. Names keep their exact case. */
export async function listFiles(dir: string): Promise<Set<string>> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return new Set(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
      .filter((path) => !path.split('/').some((part) => part.startsWith('.'))),
  )
}

/** For messages. */
export const nameOf = (path: string): string => basename(resolve(path))

