// Where a visualizer runs in the player: a worker of its own, with a canvas and no network. It asks the page for files,
// so it can have no others. Its script comes with a content security policy, which tools/server.ts sets.
import type { Params, ParamValue, Signals } from '../format/types.ts'
import { removeWorkers } from './confine.ts'
import { importModule, requestDevice } from './device.ts'
import { createEngine } from './engine.ts'

export type ToWorker =
  /** The first message. */
  | { type: 'play'; canvas: OffscreenCanvas; width: number; height: number; bytes: Uint8Array; preset?: string }
  | { type: 'param'; name: string; value: ParamValue }
  | { type: 'preset'; name?: string }
  | { type: 'resize'; width: number; height: number }
  /** What is heard. Without it, the built-in beat plays. */
  | { type: 'hear'; signals?: Signals }
  /** Answers `file`. Without `bytes`, `message` says why it can't be read. Without that too, there is no such file. */
  | { type: 'file'; request: number; bytes?: Uint8Array; message?: string }
  | { type: 'ping' }

export type FromWorker =
  | { type: 'playing'; params: Params }
  | { type: 'failed' | 'stopped' | 'problem'; message: string }
  /** Asks for a file that isn't in the package. */
  | { type: 'file'; request: number; path: string }
  | { type: 'pong' }

type Play = Extract<ToWorker, { type: 'play' }>
type Answer = Extract<ToWorker, { type: 'file' }>

// Before the visualizer runs.
removeWorkers(globalThis)
const post: (message: FromWorker) => void = globalThis.postMessage.bind(globalThis)

let heard: Signals | undefined
let engine: ReturnType<typeof createEngine> | undefined
const waiting = new Map<number, (answer: Answer) => void>()
let requests = 0

function readFile(path: string): Promise<Uint8Array | undefined> {
  return new Promise((resolve, reject) => {
    const request = requests++
    waiting.set(request, ({ bytes, message }) => (message === undefined ? resolve(bytes) : reject(new Error(message))))
    post({ type: 'file', request, path })
  })
}

async function play({ canvas, width, height, bytes, preset }: Play) {
  const device = await requestDevice()
  void device.lost.then(() => {
    // Everything fails from now on, which says less than this does.
    engine = undefined
    post({ type: 'stopped', message: 'It lost the graphics card' })
  })
  const context = canvas.getContext('webgpu')
  if (!context) throw new Error("The canvas doesn't support WebGPU")
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: 'opaque' })
  let time = performance.now()
  engine = createEngine({
    device,
    format,
    surface: {
      get width() { return canvas.width },
      set width(value) { canvas.width = value },
      get height() { return canvas.height },
      set height(value) { canvas.height = value },
      getCurrentTexture: () => context.getCurrentTexture(),
    },
    loadModule: importModule,
    readOutside: readFile,
    now: () => time / 1000,
    hear: () => heard,
    onStopped: (message) => engine && post({ type: 'stopped', message }),
    onProblem: (message) => engine && post({ type: 'problem', message }),
  })
  engine.resize(width, height)
  await engine.play(bytes, { seed: Math.floor(Math.random() * 2 ** 32), preset })
  const draw = (now: number) => {
    time = now
    engine?.renderFrame()
    requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
  post({ type: 'playing', params: engine.params() })
}

addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  switch (data.type) {
    case 'play': return void play(data).catch((error: Error) => post({ type: 'failed', message: error.message }))
    case 'param': return engine?.setParam(data.name, data.value)
    case 'preset': return engine?.applyPreset(data.name)
    case 'resize': return engine?.resize(data.width, data.height)
    case 'hear': return void (heard = data.signals)
    case 'ping': return post({ type: 'pong' })
    case 'file':
      waiting.get(data.request)?.(data)
      waiting.delete(data.request)
  }
})
