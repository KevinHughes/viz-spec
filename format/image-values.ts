// Values of `image` inputs that aren't paths. They start with a slash, which no path in a package or in the Shared folder
// does, so nothing can be mistaken for them.

/** No image. A visualizer gets a single pixel of transparent black for it. */
export const NO_IMAGE = '/no-image'

const OWN = /^\/own-image\/([0-9a-f]{64})$/

/** An image that a person has added to a player. The id is the SHA-256 of its file, as 64 hexadecimal digits. */
export function ownImagePath(id: string): string {
  return `/own-image/${id}`
}

/** Returns undefined for anything else. */
export function ownImageId(value: unknown): string | undefined {
  return typeof value === 'string' ? OWN.exec(value)?.[1] : undefined
}

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='

/** The file that stands for `NO_IMAGE`, a PNG. */
export function emptyImage(): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(PIXEL), (character) => character.charCodeAt(0))
}
