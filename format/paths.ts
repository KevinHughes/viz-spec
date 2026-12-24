// Paths of files that visualizers use. Most are inside the package. One that starts with Shared/ means a folder named
// Shared beside the .viz files, or what is in Shared.zip, which several can use. All lowercase means the same, for authors who prefer that.

/** True for a relative path that stays inside the package. */
export function isPackagePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== '' &&
    !value.startsWith('/') &&
    !/^[a-z]:/i.test(value) &&
    !value.includes('..') &&
    !value.includes('\\')
  )
}

export const SHARED_FOLDER = 'Shared'
export const SHARED_ZIP = 'Shared.zip'
/** The most that one shared file can take, unpacked. */
export const MAX_SHARED_BYTES = 64 * 2 ** 20

/** Returns the part after Shared/, or undefined for any other path and for one that isn't safe to look up. */
export function sharedPath(path: unknown): string | undefined {
  if (!isPackagePath(path)) return undefined
  const rest = /^(?:Shared|shared)\/(.+)$/s.exec(path)?.[1]
  // A colon can start a web address, or name a drive or a hidden stream on Windows.
  if (rest === undefined || /[:\p{Cc}]/u.test(rest)) return undefined
  return rest.split('/').some((part) => part === '' || part === '.') ? undefined : rest
}

/** The same path, with Shared capitalized. */
export function canonicalPath(path: string): string {
  const shared = sharedPath(path)
  return shared === undefined ? path : `${SHARED_FOLDER}/${shared}`
}

/** Finds a name in either spelling. The capitalized one wins. */
export function findSpelling(name: string, has: (name: string) => boolean): string | undefined {
  return [name, name.toLowerCase()].find(has)
}
