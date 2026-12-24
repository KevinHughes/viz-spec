// Keeps the pages true: what they show has to be valid, and what they link to has to be there.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import schema from '../schema/manifest.schema.json' with { type: 'json' }
import { CATEGORIES, validateManifest } from '../format/validate.ts'

const project = join(import.meta.dirname, '..')
const read = (...path: string[]) => readFile(join(project, ...path), 'utf8')
const PAGES = ['README.md', 'SPEC.md', 'CONTRIBUTING.md', 'docs/first-visualizer.md', 'docs/tools.md', 'samples/README.md']

it('shows the example as it is', async () => {
  const page = await read('docs/first-visualizer.md')
  for (const file of ['manifest.json', 'main.ts', 'rings.wgsl']) {
    expect(page, file).toContain((await read('examples/rings', file)).trim())
  }
})

it('shows a valid manifest and valid inputs', async () => {
  const blocks = [...(await read('SPEC.md')).matchAll(/```json\n(.*?)```/gs)].map(([, text]) => JSON.parse(text))
  const [manifest, inputs, preset, font] = blocks
  expect(validateManifest(manifest)).toMatchObject({ ok: true })
  expect(validateManifest({ ...manifest, inputs: [...inputs, font], presets: [preset], defaultPreset: undefined })).toMatchObject({ ok: true })
})

it('suggests the same categories everywhere', async () => {
  const section = (await read('SPEC.md')).split('### Categories')[1].split('###')[0]
  expect([...section.matchAll(/^\| `(.+?)` \|/gm)].map(([, name]) => name)).toEqual(CATEGORIES)
  expect(schema.properties.categories.items.examples).toEqual(CATEGORIES)
})

it('has no links to files or headings that are gone', async () => {
  const broken: string[] = []
  for (const page of PAGES) {
    for (const [, link] of (await read(page)).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/.test(link)) continue
      const [path, heading] = link.split('#')
      const target = path === '' ? page : join(page, '..', path)
      const found = await read(target).catch((error: NodeJS.ErrnoException) => (error.code === 'EISDIR' ? '' : undefined))
      const anchors = [...(found ?? '').matchAll(/^#+ (.+)$/gm)].map(([, title]) => title.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-'))
      if (found === undefined || (heading && !anchors.includes(heading))) broken.push(`${page}: ${link}`)
    }
  }
  expect(broken).toEqual([])
})

it('lists every page', async () => {
  const pages = (await readdir(join(project, 'docs'))).filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)
  expect(PAGES).toEqual(expect.arrayContaining(pages))
})
