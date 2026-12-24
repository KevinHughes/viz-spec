// Arithmetic for the tests. Images are RGBA, 4 bytes to a pixel.

/** The mean brightness, from 0 to 255. */
export function meanLuminance(pixels: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < pixels.length; i += 4) {
    sum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]
  }
  return sum / (pixels.length / 4)
}

/** How far apart the red, green and blue values of two images are on average, from 0 to 255. */
export function meanDifference(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) throw new Error('The images have different sizes')
  let sum = 0
  for (let i = 0; i < a.length; i += 4) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
  }
  return sum / ((a.length / 4) * 3)
}
