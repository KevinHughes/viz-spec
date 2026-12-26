// Uses the player as a person would, in Chrome. Skipped like tools/play.test.ts.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { chromium } from 'playwright-core'
import type { Browser, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from '../tools/server.ts'
import type { Server } from '../tools/server.ts'
import { readSubject } from '../tools/subject.ts'
import type { Subject } from '../tools/subject.ts'

const project = join(import.meta.dirname, '..')
const args = ['--enable-unsafe-webgpu', '--mute-audio', ...(process.env.VIZ_BROWSER_FLAGS?.split(' ') ?? [])]
const launch = () => chromium.launch({ channel: process.env.VIZ_BROWSER || 'chrome', args })
const hasBrowser = process.env.VIZ_BROWSER !== undefined || (await launch().then((browser) => browser.close().then(() => true), () => false))

const thumbnail = await readFile(join(project, 'examples/rings/thumbnail.webp'))
/** `create` runs first, and `frame` in each frame, after a changing color is drawn. */
function make(title: string, { create = '', frame = '', inputs = [] as object[] }): () => Promise<Subject> {
  const code = `export default { async create(ctx) { ${create}
    return { frame(f) {
      const clearValue = [0, 0.5 + 0.3 * Math.sin(f.time), 0, 1]
      f.encoder.beginRenderPass({ colorAttachments: [{ view: f.output, loadOp: 'clear', storeOp: 'store', clearValue }] }).end(); ${frame} } } } }`
  const manifest = { format: 1, id: 'a.b', version: '1', title, authors: [], license: 'MIT', entry: 'main.js', thumbnail: 't.webp', inputs, presets: [] }
  const bytes = zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'main.js': strToU8(code), 't.webp': thumbnail })
  return async () => ({ name: title, bytes, shared: { read: async () => undefined } })
}
const SUBJECTS = {
  inputs: () => readSubject(join(project, 'samples/valid/shared.viz')),
  broken: () => readSubject(join(project, 'samples/invalid/no-title.viz')),
  hangs: make('hangs', { frame: 'while (f.frame > 5);' }),
  slow: make('slow', { create: 'await new Promise((resolve) => setTimeout(resolve, 1500))' }),
  fails: make('fails', { create: 'throw new Error("no luck")' }),
  loses: make('loses', { create: 'setTimeout(() => ctx.device.destroy(), 1000)' }),
  // Red while an event is on, and green otherwise.
  events: make('events', {
    inputs: ['hold', 'toggle'].map((mode) => ({ name: mode, type: 'event', mode })),
    frame: `if (ctx.params.hold || ctx.params.toggle) f.encoder.beginRenderPass({ colorAttachments: [{ view: f.output, loadOp: 'clear', storeOp: 'store', clearValue: [1, 0, 0, 1] }] }).end()`,
  }),
  // Tries to get what it shouldn't have, and says what it got.
  curious: make('curious', {
    create: `const found = []
      for (const url of ['/list.json', '/viz/0/package.viz', 'https://example.com/']) await fetch(url).then(() => found.push(url), () => {})
      addEventListener('message', ({ data }) => { if (data.request >= 900 && data.bytes) found.push(data.request) })
      for (const [i, path] of ['../0/package.viz', '../../list.json', 'package.viz'].entries()) postMessage({ type: 'file', request: 900 + i, path })
      await new Promise((resolve) => setTimeout(resolve, 500))
      if (found.length > 0) throw new Error('found ' + found)`,
  }),
}

/** A second of a low tone, as a WAV file. */
function tone(): Buffer {
  const count = 44100
  const file = Buffer.alloc(44 + count * 2)
  file.write('RIFF', 0)
  file.writeUInt32LE(36 + count * 2, 4)
  file.write('WAVEfmt ', 8)
  file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20)
  file.writeUInt16LE(1, 22)
  file.writeUInt32LE(44100, 24)
  file.writeUInt32LE(88200, 28)
  file.writeUInt16LE(2, 32)
  file.writeUInt16LE(16, 34)
  file.write('data', 36)
  file.writeUInt32LE(count * 2, 40)
  for (let i = 0; i < count; i++) file.writeInt16LE(Math.round(20000 * Math.sin(i / 100)), 44 + i * 2)
  return file
}

describe.skipIf(!hasBrowser)('the player', () => {
  let browser: Browser
  let server: Server
  let page: Page
  beforeAll(async () => {
    const subjects = Object.values(SUBJECTS)
    server = await startServer({ page: 'player', names: Object.keys(SUBJECTS), read: (folder) => subjects[Number(folder)]?.() })
    browser = await launch()
    page = await browser.newPage()
    await page.goto(server.url)
    await page.getByText('Speed').waitFor()
  })
  afterAll(async () => {
    await browser?.close()
    await server?.close()
  })
  const message = () => page.locator('#message')
  const choose = (name: keyof typeof SUBJECTS) => page.locator('#visualizer').selectOption(name)
  const title = () => page.locator('#title').textContent()
  const color = async () => (await page.locator('#stage').screenshot({ type: 'png' })).length

  it('has a control for each input, and changes them with the preset', async () => {
    expect(await page.locator('#inputs > *').count()).toBe(8)
    await page.locator('#preset').selectOption('Sea')
    await expect.poll(() => page.locator('#inputs input[type=text]').inputValue()).toBe('Ahoy')
    await page.getByRole('button', { name: 'Burst' }).click()
    await page.locator('#inputs input[type=text]').fill('Something else')
    expect(await message().isHidden()).toBe(true)
  })

  it("shows a person's own image, and says when it can't be read", async () => {
    const add = async (buffer: Buffer, type = 'png') => {
      const chooser = page.waitForEvent('filechooser')
      await page.locator('#inputs select').last().selectOption('own')
      await (await chooser).setFiles({ name: `mine.${type}`, mimeType: `image/${type}`, buffer })
    }
    const before = await color()
    const { default: sharp } = await import('sharp')
    await add(await sharp({ create: { width: 40, height: 40, channels: 3, background: '#0f0' } }).png().toBuffer())
    await expect.poll(color).not.toBe(before)
    expect(await message().isHidden()).toBe(true)
    const green = await color()
    await add(await sharp({ create: { width: 40, height: 40, channels: 3, background: '#f0f' } }).webp().toBuffer(), 'webp')
    await expect.poll(color).not.toBe(green)
    expect(await message().isHidden()).toBe(true)
    expect(await page.locator('#inputs select').last().locator('option:checked').textContent()).toBe('mine.webp')
    await add(Buffer.from('not an image'))
    await expect.poll(() => message().textContent()).toContain("isn't an image that can be read")
    // The one from before stays.
    expect(await page.locator('#inputs select').last().inputValue()).toMatch(/^\/own-image\//)
  })

  it('holds an event down, and turns one on and off', async () => {
    await choose('events')
    await expect.poll(title).toBe('events')
    const { default: sharp } = await import('sharp')
    const isRed = async () => {
      const { channels } = await sharp(await page.locator('#stage').screenshot({ type: 'png' })).stats()
      return channels[0].mean > channels[1].mean
    }
    const hold = page.getByRole('button', { name: 'hold' })
    const toggle = page.getByRole('button', { name: 'toggle' })
    await hold.hover()
    await page.mouse.down()
    await expect.poll(isRed).toBe(true)
    // It stays so when the pointer leaves the button.
    await page.mouse.move(5, 5)
    expect(await isRed()).toBe(true)
    await page.mouse.up()
    await expect.poll(isRed).toBe(false)
    await hold.focus()
    await page.keyboard.down('Space')
    await expect.poll(isRed).toBe(true)
    await page.keyboard.up('Space')
    await expect.poll(isRed).toBe(false)
    await toggle.click()
    await expect.poll(isRed).toBe(true)
    expect(await toggle.getAttribute('aria-pressed')).toBe('true')
    await toggle.click()
    await expect.poll(isRed).toBe(false)
    await choose('inputs')
    await expect.poll(title).toBe('Inputs')
  })

  it('plays a sound file', async () => {
    await page.getByRole('button', { name: 'Load again' }).click()
    await expect.poll(() => message().isHidden()).toBe(true)
    const chooser = page.waitForEvent('filechooser')
    await page.locator('#sound').selectOption('file')
    await (await chooser).setFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone() })
    await page.waitForTimeout(1000)
    expect(await page.locator('#sound').inputValue()).toBe('file')
    expect(await message().isHidden()).toBe(true)
    await page.locator('#sound').selectOption('beat')
  })

  it('goes on with what was playing when a file is broken', async () => {
    await choose('broken')
    await expect.poll(() => message().textContent()).toContain('title must be non-empty text')
    await choose('fails')
    await expect.poll(() => message().textContent()).toBe('fails: no luck')
    expect(await title()).toBe('Inputs')
    // It still finds its shared files.
    await page.locator('#preset').selectOption('Sea')
    await page.locator('#preset').selectOption('Dusk')
    await page.waitForTimeout(500)
    expect(await message().textContent()).toBe('fails: no luck')
    expect(await page.locator('canvas').count()).toBe(1)
  })

  it('plays the last one chosen, also when others are slower', async () => {
    await choose('slow')
    await page.waitForTimeout(300)
    await choose('inputs')
    await page.waitForTimeout(2000)
    expect(await title()).toBe('Inputs')
    expect(await message().isHidden()).toBe(true)
    await choose('slow')
    await expect.poll(title).toBe('slow')
    expect(await page.locator('#inputs > *').count()).toBe(0)
  })

  it('keeps a visualizer off the network and away from the others', async () => {
    await choose('curious')
    await expect.poll(title).toBe('curious')
    expect(await message().isHidden()).toBe(true)
  })

  it('says when the graphics card is gone', async () => {
    await choose('loses')
    await page.waitForTimeout(2500)
    expect(await message().textContent()).toBe('loses: It lost the graphics card')
    await choose('inputs')
    await expect.poll(title).toBe('Inputs')
    expect(await message().isHidden()).toBe(true)
  })

  it('stops one that hangs', async () => {
    await choose('hangs')
    await expect.poll(() => message().textContent(), { timeout: 20_000 }).toContain("didn't answer for 10 seconds")
    await choose('inputs')
    await expect.poll(title).toBe('Inputs')
  })
})
