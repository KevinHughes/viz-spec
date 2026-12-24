// Runs visualizers in the installed Chrome, without a window and with a temporary profile.
import { chromium } from 'playwright-core'
import type { Worker } from 'playwright-core'
import type {} from './harness/worker.ts'
import { startServer } from './server.ts'
import type { Subject } from './subject.ts'

/**
 * Chrome without a window can quit about 30 seconds after it starts. Work that can be split moves to a new one after the
 * first of these, and the second ends anything that takes too long, while there is still a chance to say so.
 */
const PART_TIME = 14_000
const PART_LIMIT = 27_000

export interface Opened {
  /** A worker where `harness` has the visualizer open with its first frame drawn. */
  worker: Worker
  /** Milliseconds until it is time to start a new browser. Can be below 0. */
  timeLeft(): number
  /** Throws if anything was logged as an error so far. */
  requireNoProblems(): void
}

export interface Size { width: number; height: number }

/** Opens one visualizer in a new browser each time that the result is called. */
export async function inChrome<T>(
  subject: Subject,
  { width, height }: Size,
  work: (open: <U>(inBrowser: (opened: Opened) => Promise<U>) => Promise<U>) => Promise<T>,
): Promise<T> {
  const server = await startServer({ page: 'harness', read: async () => subject })
  try {
    return await work((inBrowser) => openBrowser(server.url, { width, height }, inBrowser))
  } finally {
    await server.close()
  }
}

async function openBrowser<T>(url: string, { width, height }: Size, work: (opened: Opened) => Promise<T>): Promise<T> {
  const start = performance.now()
  // Edge works too: VIZ_BROWSER=msedge
  const channel = process.env.VIZ_BROWSER || 'chrome'
  const flags = process.env.VIZ_BROWSER_FLAGS?.split(' ').filter(Boolean) ?? []
  const args = ['--enable-unsafe-webgpu', '--mute-audio', ...flags]
  const browser = await chromium.launch({ channel, headless: true, args }).catch((cause) => {
    throw new Error(`Couldn't start ${channel}. The tests need Google Chrome. ${messageOf(cause)}`, { cause })
  })

  async function run() {
    const page = await browser.newPage()
    const problems: string[] = []
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
    page.on('pageerror', (error) => problems.push(error.message))
    const started = page.waitForEvent('worker')
    await page.goto(url)
    const worker = await started
    // The worker may still be running its script.
    while (!(await worker.evaluate(() => 'harness' in globalThis))) await page.waitForTimeout(20)
    const requireNoProblems = () => {
      if (problems.length > 0) throw new Error(`errors in the console: ${problems.join('; ')}`)
    }
    await worker.evaluate((size) => harness.open('/viz/0/', size.width, size.height), { width, height })
    const result = await work({ worker, timeLeft: () => start + PART_TIME - performance.now(), requireNoProblems })
    requireNoProblems()
    return result
  }

  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`it wasn't done after ${PART_LIMIT / 1000} seconds`)), PART_LIMIT)
  })
  try {
    return await Promise.race([run(), timeout])
  } finally {
    clearTimeout(timer)
    await browser.close()
  }
}

/** One line, without what Playwright adds around an error from the browser. */
export function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message
    .replace(/^\w+\.evaluate: (Error: )?/, '')
    .replace(/\n {4}at .*/gs, '')
    .replace(/\s*\n\s*/g, ' ')
    .trim()
}

/** Splits a list over as many browsers as it takes. Each gets at least one item. */
export async function inParts<T>(items: readonly T[], runPart: (next: (hasTime: boolean) => T | undefined) => Promise<void>): Promise<void> {
  let taken = 0
  while (taken < items.length) {
    const start = taken
    await runPart((hasTime) => (taken < items.length && (hasTime || taken === start) ? items[taken++] : undefined))
    if (taken === start) throw new Error('A browser ended without taking an item')
  }
}

