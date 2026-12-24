// A web server on this computer, for the player and for the tests. It serves visualizers and the scripts that play them.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { openPackage } from '../format/package.ts'
import type { Subject } from './subject.ts'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const PAGES = { player: '../player/page.html', harness: './harness/page.html' }
const SCRIPTS = {
  player: { 'page.js': '../player/page.ts', 'worker.js': '../player/worker.ts' },
  harness: { 'page.js': './harness/page.ts', 'worker.js': './harness/worker.ts' },
}

/** Keeps visualizers off the network. */
const POLICY = {
  page: "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; media-src blob:; base-uri 'none'; form-action 'none'",
  // The code of a visualizer is imported from a blob. In the player, the page reads files for it. In the tests, it can
  // reach this server, which then has nothing but that visualizer.
  player: "default-src 'none'; script-src blob:",
  harness: "default-src 'none'; script-src blob:; connect-src 'self'",
}

export interface Server {
  /** Ends with a slash. */
  url: string
  close(): Promise<void>
}

export interface ServerOptions {
  page: keyof typeof PAGES
  /** Reads the visualizer in a folder of the server, such as 0 for /viz/0/. Called again each time that it is loaded. */
  read(folder: string): Promise<Subject> | undefined
  /** The names of the visualizers, for the player. */
  names?: string[]
  port?: number
}

export async function startServer({ page, read, names = [], port = 0 }: ServerOptions): Promise<Server> {
  const html = await readFile(here(PAGES[page]))
  const scripts = await buildScripts(SCRIPTS[page])
  const list = JSON.stringify(names.map((name, index) => ({ folder: `/viz/${index}/`, name })))
  const opened = new Map<string, Subject>()

  async function answer(path: string): Promise<{ type?: string; body?: string | Uint8Array; policy?: string }> {
    if (path === '/') return { type: 'text/html', body: html, policy: POLICY.page }
    if (path === '/list.json') return { type: 'application/json', body: list }
    const script = scripts.get(path.slice(1))
    if (script) return { type: 'text/javascript', body: script, policy: POLICY[page] }
    const [, folder, file] = /^\/viz\/(\w+)\/(.+)$/s.exec(path) ?? []
    if (folder === undefined) return {}
    // The page asks for this first, so it is when a changed source folder is packed again.
    if (file === 'manifest.json' || !opened.has(folder)) {
      const subject = await read(folder)
      if (!subject) return {}
      opened.set(folder, subject)
    }
    const { bytes, shared } = opened.get(folder)!
    if (file === 'manifest.json') return { type: 'application/json', body: openPackage(bytes).file(file) }
    return { body: file === 'package.viz' ? bytes : await shared.read(file) }
  }

  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    // A page elsewhere could give its own name the address of this computer, and then read from here.
    if (![`127.0.0.1:${portOf()}`, `localhost:${portOf()}`].includes(request.headers.host ?? '')) return void response.writeHead(403).end()
    Promise.resolve()
      .then(() => answer(decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)))
      .then(({ type = 'application/octet-stream', body, policy = "default-src 'none'" }) => {
        response.writeHead(body ? 200 : 204, { 'Content-Type': type, 'Content-Security-Policy': policy }).end(body)
      })
      .catch((error: Error) => response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end(error.message))
  })
  const portOf = () => (server.address() as { port: number }).port
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${portOf()}/`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

async function buildScripts(entries: Record<string, string>): Promise<Map<string, string>> {
  const scripts = await Promise.all(
    Object.entries(entries).map(async ([name, entry]): Promise<[string, string]> => {
      const options = { bundle: true, format: 'esm', target: 'es2024', write: false } as const
      const { outputFiles } = await build({ entryPoints: [here(entry)], ...options })
      return [name, outputFiles[0].text]
    }),
  )
  return new Map(scripts)
}
