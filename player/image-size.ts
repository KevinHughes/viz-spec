// Reads an image's type and size from its first bytes, before anything makes room for the picture.

export interface ImageHeader { type: 'image/png' | 'image/jpeg' | 'image/webp'; width: number; height: number }

/** Returns undefined for anything but a PNG, JPEG or WebP image with a complete header. */
export function readImageHeader(bytes: Uint8Array): ImageHeader | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    const header = readPng(view) ?? readWebp(view) ?? readJpeg(view)
    return header && header.width > 0 && header.height > 0 ? header : undefined
  } catch (error) {
    // The file ends in the middle of its header.
    if (error instanceof RangeError) return undefined
    throw error
  }
}

function hasText(view: DataView, offset: number, text: string): boolean {
  return [...text].every((character, i) => view.getUint8(offset + i) === character.charCodeAt(0))
}

function readPng(view: DataView): ImageHeader | undefined {
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a || !hasText(view, 12, 'IHDR')) return undefined
  return { type: 'image/png', width: view.getUint32(16), height: view.getUint32(20) }
}

function readWebp(view: DataView): ImageHeader | undefined {
  if (!hasText(view, 0, 'RIFF') || !hasText(view, 8, 'WEBP')) return undefined
  const type = 'image/webp'
  if (hasText(view, 12, 'VP8X')) {
    const uint24 = (offset: number) => view.getUint16(offset, true) | (view.getUint8(offset + 2) << 16)
    return { type, width: uint24(24) + 1, height: uint24(27) + 1 }
  }
  if (hasText(view, 12, 'VP8L') && view.getUint8(20) === 0x2f) {
    const bits = view.getUint32(21, true)
    return { type, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (hasText(view, 12, 'VP8 ') && view.getUint8(23) === 0x9d && view.getUint16(24) === 0x012a) {
    // The top two bits ask for scaling, which decoders ignore.
    return { type, width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
  }
  return undefined
}

function readJpeg(view: DataView): ImageHeader | undefined {
  if (view.getUint16(0) !== 0xffd8) return undefined
  let offset = 2
  while (true) {
    if (view.getUint8(offset) !== 0xff) return undefined
    const marker = view.getUint8(offset + 1)
    // Any number of filler bytes may come before a marker. Some markers have no contents.
    if (marker === 0xff) offset++
    else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) offset += 2
    else if (marker === 0xd9 || marker === 0xda) return undefined
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { type: 'image/jpeg', height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) }
    } else offset += 2 + view.getUint16(offset + 2)
  }
}
