import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { readImageHeader } from './image-size.ts'

const picture = (width = 301, height = 77, channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background: { r: 200, g: 10, b: 90, alpha: 0.5 } } })

describe('readImageHeader', () => {
  it.each([
    ['PNG', 'image/png', () => picture().png()],
    ['JPEG', 'image/jpeg', () => picture().jpeg()],
    ['progressive JPEG', 'image/jpeg', () => picture().jpeg({ progressive: true })],
    ['JPEG with other data first', 'image/jpeg', () => picture().withExif({ IFD0: { Copyright: 'x'.repeat(5000) } }).jpeg()],
    ['lossy WebP', 'image/webp', () => picture().webp()],
    ['lossless WebP', 'image/webp', () => picture().webp({ lossless: true })],
    ['WebP with transparency', 'image/webp', () => picture(301, 77, 4).webp()],
  ])('reads %s', async (_, type, make) => {
    const bytes = await make().toBuffer()
    expect(readImageHeader(bytes)).toEqual({ type, width: 301, height: 77 })
    // Cut off anywhere in the header, it must neither throw nor go on forever.
    for (let length = 0; length < 60; length++) readImageHeader(bytes.subarray(0, length))
  })

  it('reads large sizes without overflowing', async () => {
    const png = await picture().png().toBuffer()
    png.writeUInt32BE(0x7fffffff, 16)
    expect(readImageHeader(png)?.width).toBe(0x7fffffff)
    const webp = await picture(16383, 1).webp({ lossless: true }).toBuffer()
    expect(readImageHeader(webp)).toMatchObject({ width: 16383, height: 1 })
  })

  it.each([
    ['nothing', ''], ['text', 'just some text that is long enough to be a header'], ['another format', 'GIF89a' + '\x01'.repeat(50)],
    ['a JPEG with no size', '\xff\xd8\xff\xda' + '\0'.repeat(40)],
  ])('refuses %s', (_, text) => {
    expect(readImageHeader(Buffer.from(text, 'latin1'))).toBeUndefined()
  })
})
