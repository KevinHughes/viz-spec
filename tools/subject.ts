// One visualizer that a command was given, ready to be checked or played.
import { readFile } from 'node:fs/promises'
import { openPackage } from '../format/package.ts'
import type { Manifest } from '../format/types.ts'
import { isFolder, nameOf, openShared } from './files.ts'
import type { Shared } from './files.ts'
import { packFolder } from './pack.ts'
import type { PackOptions } from './pack.ts'

export interface Subject {
  name: string
  bytes: Uint8Array
  shared: Shared
}

export interface Playable extends Subject { manifest: Manifest }

/** Reads a .viz file, or packs a folder. Doesn't look at what is in the file. */
export async function readSubject(path: string, options?: PackOptions): Promise<Subject> {
  const folder = await isFolder(path)
  const bytes = folder ? (await packFolder(path, options)).bytes : await readFile(path)
  return { name: nameOf(path), bytes, shared: await openShared(path) }
}

export async function openSubject(path: string, options?: PackOptions): Promise<Playable> {
  const subject = await readSubject(path, options)
  return { ...subject, manifest: openPackage(subject.bytes).manifest }
}
