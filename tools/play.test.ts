// Plays visualizers in Chrome, good ones and broken ones. Skipped where Chrome or a GPU is missing, unless VIZ_BROWSER is
// set, as in CI.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { describe, expect, it } from 'vitest'
import { openPackage } from '../format/package.ts'
import { openSubject } from './subject.ts'
import type { Playable } from './subject.ts'
import { testVisualizer } from './test.ts'

const project = join(import.meta.dirname, '..')
const thumbnail = await readFile(join(project, 'examples/rings/thumbnail.webp'))
const hasBrowser = process.env.VIZ_BROWSER !== undefined || (await chromium.launch({ channel: 'chrome' }).then((browser) => browser.close().then(() => true), () => false))

/** `frame` is the body of the frame function, and `create` what comes before it. */
function make({ create = '', frame = '', extra = '', presets = [] as string[], values = {}, inputs = [] as object[] }): Playable {
  const code = `export default { async create(ctx) { const { device, params } = ctx; const list = []; ${create}
    const fill = ({ encoder, output }, light) => encoder.beginRenderPass({ colorAttachments: [{ view: output, loadOp: 'clear', storeOp: 'store', clearValue: [light, light, light, 1] }] }).end()
    return { frame(f) { ${frame} }, ${extra} } } }`
  const manifest = {
    format: 1, id: 'a.b', version: '1', title: 'T', authors: [], license: 'MIT', entry: 'main.js', thumbnail: 't.webp',
    inputs, presets: presets.map((name) => ({ name, values })),
  }
  const bytes = zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'main.js': strToU8(code), 't.webp': thumbnail })
  return { name: 'made', bytes, manifest: openPackage(bytes).manifest, shared: { read: async () => undefined } }
}
const MOVE = 'fill(f, 0.3 + 0.2 * Math.sin(f.time));'

describe.skipIf(!hasBrowser).concurrent('testVisualizer', { timeout: 180_000 }, () => {
  it.each(['minimal', 'rings', 'shared'])('passes the sample %s', async (name) => {
    const path = join(project, `samples/valid/${name}.viz`)
    expect(existsSync(path)).toBe(true)
    await expect(testVisualizer(await openSubject(path))).resolves.toContain('at most')
  })

  it.each([
    ['code that fails', { create: 'throw new Error("no luck")' }, 'no luck'],
    ['a frame that fails later', { frame: `if (f.frame > 80) throw new Error("late"); ${MOVE}` }, 'late'],
    ['a GPU error', { frame: `device.createBuffer({ size: 4, usage: 0 }); ${MOVE}` }, /usage/i],
    ['a black picture', { frame: 'fill(f, 0)' }, 'is black'],
    ['a still picture', { frame: 'fill(f, 0.5)' }, "doesn't move"],
    ['code that needs a page', { create: 'document.createElement("canvas")' }, 'document is not defined'],
    ['a missing file', { create: 'await ctx.text("assets/none.txt")' }, 'no file named assets/none.txt'],
    ['a missing shared file', { create: 'await ctx.bytes("Shared/none.txt")' }, 'no file named Shared/none.txt'],
    ['access to the network', { create: 'await fetch("https://example.com/")' }, /fetch|Content Security Policy/i],
    ['a leak', { frame: `if (list.length < f.frame) list.push(device.createBuffer({ label: 'leak', size: 16, usage: 8 })); ${MOVE}` }, 'more and more is kept'],
    ['flashes', { frame: 'fill(f, 0.2 + 0.1 * Math.sin(f.time) + 0.6 * (Math.floor(f.time * 10) % 2))' }, 'flashes too much'],
    ['flashes before any preset is chosen', { presets: ['Calm'], inputs: [{ name: 'calm', type: 'bool', default: false }], values: { calm: true }, frame: 'fill(f, 0.2 + 0.1 * Math.sin(f.time) + (params.calm ? 0 : 0.6 * (Math.floor(f.time * 10) % 2)))' }, 'the start has'],
    ['a broken change', { frame: MOVE, inputs: [{ name: 'i', type: 'image', default: 't.webp' }], extra: 'async paramChanged() { throw new Error("can\'t change") }' }, "can't change"],
  ])('finds %s', async (_, parts, message) => {
    await expect(testVisualizer(make(parts))).rejects.toThrow(message)
  })
})
