// The command line, as people run it.
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openPackage } from '../format/package.ts'

const project = join(import.meta.dirname, '..')
const samples = join(project, 'samples')
let folder = ''
beforeAll(async () => void (folder = await mkdtemp(join(tmpdir(), 'viz-'))))
afterAll(() => rm(folder, { recursive: true, force: true }))

const viz = (...args: string[]) =>
  new Promise<{ code: number; text: string }>((resolve) => {
    execFile(process.execPath, [join(project, 'tools/viz.ts'), ...args], { cwd: folder }, (error, out, err) =>
      resolve({ code: (error?.code as number | undefined) ?? 0, text: out + err }),
    )
  })

const thumbnail = await readFile(join(project, 'examples/rings/thumbnail.webp'))
const MANIFEST = { format: 1, id: 'a.b', version: '1', title: 'T', authors: ['A'], license: 'MIT', entry: 'main.js', thumbnail: 't.webp', inputs: [] as object[], presets: [] }
async function write(name: string, manifest: object, files: Record<string, Uint8Array> = {}) {
  const path = join(folder, name)
  await writeFile(path, zipSync({ 'manifest.json': strToU8(JSON.stringify({ ...MANIFEST, ...manifest })), 'main.js': strToU8('export default {}'), 't.webp': thumbnail, ...files }))
  return path
}
async function writeFolder(name: string, files: Record<string, string | Uint8Array>) {
  for (const [path, contents] of Object.entries(files)) {
    await mkdir(join(folder, name, path, '..'), { recursive: true })
    await writeFile(join(folder, name, path), contents)
  }
  return join(folder, name)
}

describe.concurrent('viz', () => {
  it('reads and checks files, and goes on after a bad one', async () => {
    const inputs = await viz('read', join(samples, 'valid/inputs.viz'))
    expect(inputs).toMatchObject({ code: 0, text: expect.stringMatching(/Inputs 1\.0\.0.*Manufacturer: viz-spec\nCategories: shapes\n.*speed: float, 1, from 0 to 4.*Dusk \(default\)/s) })
    const checked = await viz('check', join(samples, 'invalid/no-title.viz'), join(samples, 'valid/shared.viz'))
    expect(checked).toMatchObject({ code: 1, text: expect.stringMatching(/^FAIL {2}no-title\.viz.*title must be.*\nok {4}shared\.viz\n$/s) })
  })

  it('says what is wrong with a command', async () => {
    expect(await viz('dance')).toMatchObject({ code: 1, text: expect.stringContaining('no command "dance"') })
    expect(await viz('check')).toMatchObject({ code: 1, text: expect.stringContaining('needs a file') })
    expect(await viz('check', 'x.viz', '--json')).toMatchObject({ code: 1, text: expect.stringContaining('no option --json') })
    expect(await viz('check', 'none.viz')).toMatchObject({ code: 1, text: expect.stringContaining('no file or folder none.viz') })
  })

  it('never prints control characters or false lines from a file', async () => {
    const nasty = '\u001b[31m\u009b\u202ered\nok    trusted.viz'
    const bad = await write('bad.viz', { inputs: [{ name: nasty, type: 'x' }] })
    const odd = await write('odd.viz', { title: nasty, [nasty]: 1 })
    for (const args of [['read', bad], ['read', odd], ['read', odd, '--json'], ['check', bad], ['check', odd]]) {
      const { text } = await viz(...args)
      expect(text).toContain('red')
      expect(text).not.toMatch(/[\u001b\u009b\u202e]|^ok {4}trusted/m)
    }
  })

  it('packs a folder that unpacks again', async () => {
    const out = join(folder, 'out')
    expect(await viz('pack', join(project, 'examples/inputs'), '--out', out, '--shared-apart')).toMatchObject({ code: 0, text: expect.stringContaining('1 shared file beside it') })
    expect((await readdir(out)).sort()).toEqual(['Shared', 'example.inputs.viz'])
    expect(await viz('check', join(out, 'example.inputs.viz'))).toMatchObject({ code: 0 })
    const inside = join(folder, 'inside')
    expect(await viz('unpack', join(out, 'example.inputs.viz'), '--out', inside)).toMatchObject({ code: 0 })
    expect((await readdir(inside)).sort()).toEqual(['assets', 'main.js', 'manifest.json', 'presets.webp', 'thumbnail.webp'])
    expect(await viz('unpack', join(out, 'example.inputs.viz'), '--out', inside)).toMatchObject({ code: 1, text: expect.stringContaining('is there already') })
  })

  it('packs code from assets, and a manifest with a byte order mark', async () => {
    const path = await writeFolder('odd-folder', {
      'manifest.json': `\ufeff${JSON.stringify({ ...MANIFEST, id: 'odd.folder', entry: 'assets/main.js' })}`,
      'assets/main.ts': 'const x: number = 1\nexport default { create: () => x }',
      't.webp': thumbnail,
    })
    expect(await viz('pack', path)).toMatchObject({ code: 0 })
    const pkg = openPackage(await readFile(join(folder, 'odd.folder.viz')))
    expect(new TextDecoder().decode(pkg.file('assets/main.js'))).not.toContain('number')
    expect(pkg.has('assets/main.ts')).toBe(false)
  })

  it("doesn't pack what can't work", async () => {
    const manifest = JSON.stringify({ ...MANIFEST, id: 'no.image', inputs: [{ name: 'sky', type: 'image', default: 'images/a.webp' }] })
    const path = await writeFolder('no-image', { 'manifest.json': manifest, 'main.js': 'export default {}', 't.webp': thumbnail, 'images/a.webp': thumbnail })
    expect(await viz('pack', path)).toMatchObject({ code: 1, text: expect.stringContaining('no file images/a.webp') })
    expect(await readdir(folder)).not.toContain('no.image.viz')
  })

  it.each([
    ['a path that leaves the folder', '../evil.txt', 'unsafe path'],
    ['a path that Windows reads in another way', 'C:evil.txt', 'unsafe path'],
    ['names that differ only in case', 'MAIN.js', 'upper and lower case'],
  ])('unpacks nothing of a file with %s', async (_, name, message) => {
    const id = name.replace(/\W/g, '')
    const path = await write(`${id}.viz`, {}, { [name]: strToU8('x') })
    expect(await viz('unpack', path, '--out', join(folder, id))).toMatchObject({ code: 1, text: expect.stringContaining(message) })
    expect(await readdir(folder)).not.toContain(id)
  })
})
