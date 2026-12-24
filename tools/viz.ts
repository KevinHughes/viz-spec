#!/usr/bin/env node
// The command line. docs/tools.md describes each command.
import { spawn } from 'node:child_process'
import { access, glob, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { openPackage } from '../format/package.ts'
import { canonicalPath, isPackagePath } from '../format/paths.ts'
import type { Input, Manifest } from '../format/types.ts'
import { openZip } from '../format/zip.ts'
import { checkPackage } from './check.ts'
import { isFolder, nameOf } from './files.ts'
import { messageOf } from './message.ts'
import { packFolder } from './pack.ts'
import { startServer } from './server.ts'
import { openSubject, readSubject } from './subject.ts'

const HELP = `node tools/viz.ts <command> <file or folder> ...

  read      Shows what is in a .viz file              --json, for the whole manifest
  check     Checks files against the specification, without running them
  test      Plays files in Chrome and looks for errors, black pictures, leaks and flashes
                                                      --flash-presets 20, to watch only some for flashes
  run       Plays files in a browser, with controls   --no-open, --port 8080
  pack      Makes a .viz file from a source folder    --out <folder>, --shared-apart
  unpack    Writes what is in a .viz file to a folder --out <folder>
  pictures  Draws the thumbnail and the pictures of the presets into a source folder   --frame 240

All of them but unpack also take a folder with the source of a visualizer. pack and pictures take only that.`

const OPTIONS = {
  json: { type: 'boolean' },
  'flash-presets': { type: 'string' },
  'no-open': { type: 'boolean' },
  port: { type: 'string' },
  out: { type: 'string' },
  'shared-apart': { type: 'boolean' },
  frame: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const
type Options = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values']

/** Which options each command takes. */
const COMMANDS: Record<string, { takes: (keyof Options)[]; run(paths: string[], options: Options): Promise<void> }> = {
  read: { takes: ['json'], run: (paths, { json }) => forEach(paths, (path) => read(path, json)) },
  check: { takes: [], run: (paths) => forEach(paths, check) },
  test: {
    takes: ['flash-presets'],
    async run(paths, options) {
      const flashPresets = wholeNumber(options, 'flash-presets', 0)
      // Loaded only here, as the other commands need no browser.
      const { testVisualizer } = await import('./test.ts')
      await forEach(paths, async (path) => {
        const subject = await openSubject(path)
        const { errors } = await checkPackage(subject.bytes, subject.shared)
        if (errors.length > 0) throw new Error(errors.join('; '))
        return printable(`ok    ${subject.name}: ${await testVisualizer(subject, { flashPresets })}`)
      })
    },
  },
  run: { takes: ['no-open', 'port'], run },
  pack: { takes: ['out', 'shared-apart'], run: (paths, options) => forEach(paths, (path) => pack(path, options)) },
  unpack: { takes: ['out'], run: (paths, options) => forEach(paths, (path) => unpack(path, options)) },
  pictures: {
    takes: ['frame'],
    async run(paths, options) {
      const frame = wholeNumber(options, 'frame', 1)
      const { drawPictures } = await import('./pictures.ts')
      await forEach(paths, async (path) => `ok    ${nameOf(path)}: ${await drawPictures(path, frame)}`)
    },
  },
}

/** Goes on after a failure, and prints a line for each. */
async function forEach(paths: string[], work: (path: string) => Promise<string>) {
  for (const path of paths) {
    try {
      console.log(await work(path))
    } catch (error) {
      process.exitCode = 1
      const name = nameOf(path)
      const text = error instanceof Error && !error.message.includes('evaluate:') ? error.message : messageOf(error)
      console.log(printable(`FAIL  ${name}: ${text.startsWith(`${name}: `) ? text.slice(name.length + 2) : text}`))
    }
  }
}

function wholeNumber(options: Options, name: 'flash-presets' | 'port' | 'frame', least: number): number | undefined {
  const text = options[name]
  if (text === undefined) return undefined
  const value = Number(text)
  if (text.trim() === '' || !Number.isInteger(value) || value < least) throw new Error(`--${name} must be a whole number from ${least} up`)
  return value
}

async function read(path: string, json = false): Promise<string> {
  const { bytes } = await readSubject(path)
  const { manifest, file } = openPackage(bytes)
  // JSON.stringify leaves some control characters as they are.
  if (json) return JSON.stringify(manifest, null, 2).split('\n').map((line) => line.replace(UNPRINTABLE, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`)).join('\n')
  const files = openZip(bytes, 'The package').paths.filter((path) => !path.endsWith('/'))
  return [
    `${manifest.title} ${manifest.version} (${manifest.id})`,
    ...(manifest.description ? [manifest.description] : []),
    `By ${manifest.authors.join(', ') || 'nobody named'}. License: ${manifest.license}${basedOn(manifest)}`,
    ...(manifest.manufacturer ? [`Manufacturer: ${manifest.manufacturer}`] : []),
    ...(manifest.categories?.length ? [`Categories: ${manifest.categories.join(', ')}`] : []),
    ...section('Inputs', manifest.inputs.map(describeInput)),
    ...section('Presets', manifest.presets.map(({ name }) => (name === manifest.defaultPreset ? `${name} (default)` : name))),
    ...section('Shared files', manifest.shared ?? []),
    ...section('Needs', manifest.requires?.features ?? []),
    ...section('Files', files.map((path) => `${path}, ${size(file(path).length)}`)),
  ].map(printable).join('\n')
}

/** Control characters, line ends, and what changes the direction of text. */
const UNPRINTABLE = /[\p{Cc}\p{Zl}\p{Zp}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu
/** One line. Text from a file could otherwise send commands to the terminal, or look like a line of these tools. */
const printable = (text: string) => text.replace(UNPRINTABLE, '\ufffd')
const basedOn = ({ source }: Manifest) => (source ? `. Based on ${[source.project, source.file, source.url].filter(Boolean).join(', ')}` : '')
const section = (title: string, lines: string[]) => (lines.length > 0 ? ['', `${title} (${lines.length})`, ...lines.map((line) => `  ${line}`)] : [])
const size = (bytes: number) => (bytes < 1024 ? `${bytes} bytes` : bytes < 2 ** 20 ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / 2 ** 20).toFixed(1)} MiB`)

function describeInput(input: Input): string {
  const start = `${input.name}: ${input.type}`
  switch (input.type) {
    case 'float': return `${start}, ${input.default}, from ${input.min} to ${input.max}`
    case 'long': return `${start}, ${input.default}, one of ${input.values.map((value, i) => `${value} (${input.labels[i]})`).join(', ')}`
    case 'event': return `${start}, ${input.mode ?? 'trigger'}`
    case 'image':
    case 'text': return `${start}, ${JSON.stringify(input.default)}${input.choices ? `, or one of ${input.choices.map((choice) => JSON.stringify(choice)).join(', ')}` : ''}`
    default: return `${start}, ${JSON.stringify(input.default)}`
  }
}

async function check(path: string): Promise<string> {
  const { name, bytes, shared } = await readSubject(path)
  const { errors, warnings } = await checkPackage(bytes, shared)
  if (errors.length > 0) process.exitCode = 1
  const lines = [...errors.map((text) => `error: ${text}`), ...warnings.map((text) => `warning: ${text}`)]
  return [`${errors.length > 0 ? 'FAIL ' : 'ok   '} ${name}`, ...lines.map((line) => `      ${line}`)].map(printable).join('\n')
}

async function run(paths: string[], options: Options) {
  const port = wholeNumber(options, 'port', 0)
  for (const path of paths) await isFolder(path)
  const server = await startServer({
    page: 'player',
    names: paths.map(nameOf),
    read: (folder) => (paths[Number(folder)] === undefined ? undefined : readSubject(paths[Number(folder)])),
    port,
  })
  console.log(`Playing at ${server.url}\nPress Control-C to stop.`)
  if (!options['no-open']) openInBrowser(server.url)
}

function openInBrowser(url: string) {
  const [command, ...args] = { darwin: ['open'], win32: ['cmd', '/c', 'start', ''] }[process.platform as string] ?? ['xdg-open']
  // The address is on the screen, so it doesn't matter much if this fails.
  spawn(command, [...args, url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

async function pack(path: string, { out = '.', 'shared-apart': sharedApart }: Options): Promise<string> {
  if (!(await isFolder(path))) throw new Error('this is a file, and pack needs a source folder')
  const { manifest, bytes, shared } = await packFolder(path, { sharedApart })
  // The files that were left out will be beside it.
  const report = await checkPackage(bytes, { read: async (path) => shared.get(canonicalPath(path)) })
  if (report.errors.length > 0) throw new Error(report.errors.join('; '))
  const file = join(out, `${manifest.id}.viz`)
  await mkdir(out, { recursive: true })
  await writeFile(file, bytes)
  for (const [path, contents] of shared) {
    await mkdir(dirname(join(out, path)), { recursive: true })
    await writeFile(join(out, path), contents)
  }
  const apart = shared.size > 0 ? `, and ${shared.size} shared file${shared.size === 1 ? '' : 's'} beside it` : ''
  return [`ok    ${nameOf(path)}: wrote ${file}, ${size(bytes.length)}${apart}`, ...report.warnings.map((text) => `      warning: ${text}`)].map(printable).join('\n')
}

async function unpack(path: string, { out }: Options): Promise<string> {
  if (await isFolder(path)) throw new Error('this is a folder, and unpack needs a .viz file')
  const { bytes } = await readSubject(path)
  openPackage(bytes)
  const zip = openZip(bytes, 'The package')
  const target = resolve(out ?? nameOf(path).replace(/\.viz$/i, ''))
  const isThere = await access(target).then(() => true, () => false)
  if (isThere) throw new Error(`${target} is there already. Choose another folder with --out`)
  const files = zip.paths.filter((path) => !path.endsWith('/'))
  // Before anything is written, as the file may come from anyone.
  for (const file of files) if (!isSafeFile(file)) throw new Error(`it has a file with an unsafe path: ${JSON.stringify(file)}`)
  if (new Set(files.map((file) => file.toLowerCase())).size < files.length) {
    throw new Error("it has files whose names differ only in upper and lower case, which many disks can't keep apart")
  }
  for (const file of files) {
    await mkdir(dirname(join(target, file)), { recursive: true })
    await writeFile(join(target, file), zip.read(file)!, { flag: 'wx' })
  }
  return `ok    ${nameOf(path)}: wrote ${files.length} files to ${target}`
}

/** Stricter than the format: colons and control characters mean something else on some systems. */
const isSafeFile = (path: string) => isPackagePath(path) && !/[:\p{Cc}]/u.test(path)

/** The shells of Windows leave names like *.viz as they are. */
async function expand(paths: string[]): Promise<string[]> {
  if (process.platform !== 'win32') return paths
  const found: string[] = []
  for (const path of paths) {
    if (path.includes('*')) for await (const match of glob(path)) found.push(match)
    else found.push(path)
  }
  return found
}

async function main() {
  const { values, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true })
  const [name, ...paths] = positionals
  if (values.help || name === undefined) return console.log(HELP)
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined
  if (!command) throw new Error(`There is no command "${name}".\n\n${HELP}`)
  const wrong = Object.keys(values).find((option) => !command.takes.includes(option as keyof Options))
  if (wrong) throw new Error(`"${name}" has no option --${wrong}`)
  if (paths.length === 0) throw new Error(`"${name}" needs a file or folder`)
  await command.run(await expand(paths), values)
}

try {
  await main()
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
