// Tests a visualizer by playing it in Chrome: that it works, shows something that moves, takes every preset, gives back
// what it used, and doesn't flash.
import { NO_IMAGE } from '../format/image-values.ts'
import type { Manifest, Params } from '../format/types.ts'
import { inChrome, inParts } from './chrome.ts'
import type { Opened } from './chrome.ts'
import { isTooMuch } from './flash-meter.ts'
import type { Flashes, FlashReport } from './flash-meter.ts'
import { findGrowth } from './leaks.ts'
import { messageOf } from './message.ts'
import { meanDifference, meanLuminance } from './measure.ts'
import type { Playable } from './subject.ts'

/** Two pixels are then about 0.1 degrees of a picture that is 30 degrees wide, which is what flash-meter.ts needs. */
const SIZE = { width: 640, height: 360 }
const OTHER_SIZE = { width: 960, height: 400 }
const FRAME_RATE = 60
const MIN_LUMINANCE = 2
const MIN_DIFFERENCE = 0.5
const WARM_UP_FRAMES = 60
const FLASH_FRAMES = 600
/** Limits for going through the presets again and again. */
const MAX_ROUNDS = 8

export interface TestOptions {
  /** How many presets to watch for flashes, besides the usual one. All of them without it. */
  flashPresets?: number
}

/** Returns a line that sums it up. Throws an Error that says what is wrong. */
export async function testVisualizer(subject: Playable, { flashPresets = Infinity }: TestOptions = {}): Promise<string> {
  const { manifest } = subject
  // Without a default preset, it starts with the defaults of its inputs. That goes by the name undefined.
  const presets = manifest.presets.map(({ name }) => name)
  const names: (string | undefined)[] = manifest.defaultPreset === undefined ? [undefined, ...presets] : presets
  const dark: (string | undefined)[] = []
  return inChrome(subject, SIZE, async (open) => {
    const summary = await open((opened) => testPicture(opened, manifest))

    await inParts(names.map((name) => ({ name })), (next) =>
      open(async (opened) => {
        const done: (string | undefined)[] = []
        // The other half is for going through them again.
        const half = opened.timeLeft() / 2
        for (let item; (item = next(opened.timeLeft() > half)); ) {
          done.push(item.name)
          if ((await testPreset(opened, manifest, item.name)) <= MIN_LUMINANCE) dark.push(item.name)
        }
        await testGrowth(opened, done)
        await testRapidChanges(opened, done)
        const leftovers = await opened.worker.evaluate(() => harness.close())
        if (leftovers.length > 0) throw new Error(`not released at the end: ${leftovers.join(', ')}`)
      }),
    )

    const usual = manifest.defaultPreset
    const watched = [usual, ...spread(names.filter((name) => name !== usual), flashPresets)]
    const reports: [name: string | undefined, report: FlashReport][] = []
    await inParts(watched.map((name) => ({ name })), (next) =>
      open(async (opened) => {
        for (let item; (item = next(opened.timeLeft() > 0)); ) reports.push([item.name, await watchForFlashes(opened, item.name)])
      }),
    )
    const flashing = reports.flatMap(([name, report]) =>
      (['light', 'red'] as const).filter((kind) => isTooMuch(report[kind])).map((kind) => `${describe(name)} has ${describeFlashes(report[kind], kind)}`),
    )
    if (flashing.length > 0) throw new Error(`it flashes too much: ${flashing.join('; ')}`)
    const most = Math.max(...reports.map(([, { light, red }]) => Math.max(light.count, red.count)))

    // A preset can be dark for a moment without being wrong, so this is only worth a look.
    const note = dark.length > 0 ? `. Nearly black: ${dark.map(describe).join(', ')}` : ''
    return `${summary}, ${count(manifest.presets.length, 'preset')}, at most ${count(most, 'large flash', 'large flashes')} in a second${note}`
  })
}

const describe = (name: string | undefined) => (name === undefined ? 'the start' : `preset "${name}"`)
const count = (number: number, one: string, many = `${one}s`) => `${number} ${number === 1 ? one : many}`

/** Checks that there is a picture, that it moves and that it can change size. */
async function testPicture({ worker, requireNoProblems }: Opened, manifest: Manifest): Promise<string> {
  const requireVisible = (pixels: Uint8Array, when: string) => {
    const luminance = meanLuminance(pixels)
    if (luminance <= MIN_LUMINANCE) throw new Error(`${when} is black: its mean brightness is ${luminance.toFixed(2)} of 255, and must be above ${MIN_LUMINANCE}`)
    return luminance
  }
  await render(worker, 60)
  const early = await worker.evaluate(() => harness.capture())
  const luminance = requireVisible(early.pixels, 'the picture after a second')
  await render(worker, 60)
  const difference = meanDifference(early.pixels, (await worker.evaluate(() => harness.capture())).pixels)
  if (difference <= MIN_DIFFERENCE) {
    throw new Error(`the picture doesn't move: after 1 and 2 seconds, it differs by ${difference.toFixed(2)} of 255, and must by more than ${MIN_DIFFERENCE}`)
  }

  await during('a new size', async () => {
    await worker.evaluate((size) => harness.resize(size.width, size.height), OTHER_SIZE)
    await render(worker, 30)
    const { width, height, pixels } = await worker.evaluate(() => harness.capture())
    if (width !== OTHER_SIZE.width || height !== OTHER_SIZE.height) throw new Error('it had no effect')
    requireVisible(pixels, 'the picture')
  })
  // The start is no preset, so this is the only place that has it.
  await testNoImages({ worker, requireNoProblems }, manifest)
  return `brightness ${luminance.toFixed(1)}, movement ${difference.toFixed(1)}`
}

/** Draws a preset both while it loads and after. Returns how bright it is. */
async function testPreset(opened: Opened, manifest: Manifest, name: string | undefined): Promise<number> {
  const { worker, requireNoProblems } = opened
  const luminance = await during(describe(name), async () => {
    await applyPreset(worker, name)
    await render(worker, 10)
    await worker.evaluate(() => harness.loaded())
    await render(worker, 5)
    requireNoProblems()
    return worker.evaluate(() => harness.luminance())
  })
  await testNoImages(opened, manifest, name)
  return luminance
}

/** People can choose "No image" for any image. What it looks like is up to the visualizer. */
async function testNoImages({ worker, requireNoProblems }: Pick<Opened, 'worker' | 'requireNoProblems'>, { inputs }: Manifest, name?: string): Promise<void> {
  const images: Params = Object.fromEntries(inputs.filter(({ type }) => type === 'image').map(({ name }) => [name, NO_IMAGE]))
  if (Object.keys(images).length === 0) return
  await during(`${describe(name)} without images`, async () => {
    await worker.evaluate(([preset, params]) => harness.applyPreset(preset ?? undefined, params), [name, images] as const)
    await render(worker, 1)
    await worker.evaluate(() => harness.loaded())
    await render(worker, 2)
    requireNoProblems()
  })
}

/**
 * Goes through the presets again, where nothing should be left to make that isn't there yet. This finds what piles up
 * while a visualizer plays. Buffers that are kept for reuse also add up, but only for a while, so this goes on until a
 * round adds nothing.
 */
async function testGrowth({ worker, requireNoProblems, timeLeft }: Opened, names: (string | undefined)[]): Promise<void> {
  await during('going through the presets again', async () => {
    const first = await worker.evaluate(() => harness.resources())
    let before = first
    for (let round = 1; ; round++) {
      for (const name of names) {
        await applyPreset(worker, name)
        // Some start to load only when they draw.
        await render(worker, 1)
        await worker.evaluate(() => harness.loaded())
        await render(worker, 5)
      }
      requireNoProblems()
      const after = await worker.evaluate(() => harness.resources())
      if (findGrowth(before, after).length === 0) return
      if (round >= MAX_ROUNDS || (round > 1 && timeLeft() < -5000)) {
        throw new Error(`more and more is kept in each of ${round} rounds: ${findGrowth(first, after).join(', ')}`)
      }
      before = after
    }
  })
}

/** Changes presets faster than they load, and leaves the last one loading. */
async function testRapidChanges({ worker, requireNoProblems }: Opened, names: (string | undefined)[]): Promise<void> {
  await during('changing presets quickly', async () => {
    const change = async (name?: string) => {
      await applyPreset(worker, name)
      await render(worker, 1)
    }
    for (const name of names.slice(-8)) await change(name)
    await worker.evaluate(() => harness.loaded())
    await render(worker, 5)
    requireNoProblems()
    await change(names[0])
  })
}

async function watchForFlashes({ worker }: Opened, name: string | undefined): Promise<FlashReport> {
  return during(describe(name), async () => {
    await applyPreset(worker, name)
    await render(worker, 1)
    await worker.evaluate(() => harness.loaded())
    await render(worker, WARM_UP_FRAMES)
    return worker.evaluate((frames) => harness.flashes(frames), FLASH_FRAMES)
  })
}

/** Frames and times are counted from the start of what was measured. */
function describeFlashes({ count, frame, area }: Flashes, kind: string): string {
  const end = frame / FRAME_RATE
  return `${count} ${kind} flashes in the second from ${Math.max(0, end - 1).toFixed(1)} s, over ${Math.round(area * 100)}% of a ninth of the picture`
}

const render = (worker: Opened['worker'], frames: number) => worker.evaluate((count) => harness.render(count), frames)
const applyPreset = (worker: Opened['worker'], name?: string) => worker.evaluate((preset) => harness.applyPreset(preset ?? undefined), name)

async function during<T>(what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    throw new Error(`${what}: ${messageOf(error)}`, { cause: error })
  }
}

/** Takes up to `count` items with even gaps between them. */
function spread<T>(items: readonly T[], count: number): T[] {
  if (count >= items.length) return [...items]
  return Array.from({ length: Math.floor(count) }, (_, i) => items[Math.floor(((i + 0.5) * items.length) / count)])
}
