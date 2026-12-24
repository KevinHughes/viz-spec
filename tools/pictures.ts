// Draws the thumbnail of a visualizer into its source folder, and the pictures of its presets if its manifest names them.
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import type { OverlayOptions, Sharp } from 'sharp'
import { SHEET_PICTURE, sheetPlace, sheetSize } from '../format/preset-sheet.ts'
import { inChrome, inParts } from './chrome.ts'
import type { Opened } from './chrome.ts'
import { isFolder } from './files.ts'
import { openSubject } from './subject.ts'

const THUMBNAIL = { width: 480, height: 270 }
/** Four times as large, so that edges are smooth. */
const SIZE = { width: 1920, height: 1080 }
export const USUAL_FRAME = 240
/** Frames that each preset but the first one gets to show itself. */
const PRESET_FRAMES = 90

export async function drawPictures(dir: string, frame = USUAL_FRAME): Promise<string> {
  if (!(await isFolder(dir))) throw new Error('pictures are drawn into a source folder, not into a .viz file')
  const blank = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#000' } }).webp().toBuffer()
  const subject = await openSubject(dir, { standInThumbnail: blank })
  const { thumbnail, presetThumbnails, presets, defaultPreset } = subject.manifest

  return inChrome(subject, SIZE, async (open) => {
    const picture = await open((opened) => draw(opened, frame, THUMBNAIL))
    await write(join(dir, thumbnail), sharp(picture, raw(THUMBNAIL)).webp({ quality: 85 }))
    if (presetThumbnails === undefined || presets.length === 0) return `drew ${thumbnail}`

    const pictures: OverlayOptions[] = []
    await inParts(presets, (next) =>
      open(async (opened) => {
        for (let preset; (preset = next(opened.timeLeft() > 0)); ) {
          const { column, row } = sheetPlace(pictures.length)
          await opened.worker.evaluate((name) => harness.applyPreset(name), preset.name)
          const input = await draw(opened, preset.name === defaultPreset ? frame : PRESET_FRAMES, SHEET_PICTURE)
          pictures.push({ input, ...raw(SHEET_PICTURE), left: column * SHEET_PICTURE.width, top: row * SHEET_PICTURE.height })
        }
      }),
    )
    const { columns, rows } = sheetSize(presets.length)
    const size = { width: columns * SHEET_PICTURE.width, height: rows * SHEET_PICTURE.height }
    const sheet = sharp({ create: { ...size, channels: 3, background: '#000' } }).composite(pictures)
    await write(join(dir, presetThumbnails), sheet.webp({ quality: 72, effort: 6 }))
    return `drew ${thumbnail} and ${presetThumbnails}`
  })
}

const raw = (size: { width: number; height: number }) => ({ raw: { ...size, channels: 3 as const } })

async function draw({ worker }: Opened, frames: number, size: { width: number; height: number }): Promise<Buffer> {
  await worker.evaluate(() => harness.render(1))
  await worker.evaluate(() => harness.loaded())
  await worker.evaluate((count) => harness.render(count), frames)
  const { width, height, pixels } = await worker.evaluate(() => harness.capture())
  return sharp(pixels, { raw: { width, height, channels: 4 } }).removeAlpha().resize(size.width, size.height).raw().toBuffer()
}

async function write(file: string, image: Sharp) {
  await mkdir(dirname(file), { recursive: true })
  await image.toFile(file)
}
