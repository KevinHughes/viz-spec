// The browser side of the tests. It runs the player's engine with a fixed clock, and draws to a texture instead of a
// canvas, so that frames repeat exactly and can be read back.
import type { Params } from '../../format/types.ts'
import { removeWorkers } from '../../player/confine.ts'
import { importModule, requestDevice } from '../../player/device.ts'
import { createEngine } from '../../player/engine.ts'
import type { Engine, Surface } from '../../player/engine.ts'
import { fetchFile } from '../../player/fetch-file.ts'
import { FlashMeter } from '../flash-meter.ts'
import type { FlashReport } from '../flash-meter.ts'
import { countByName } from '../leaks.ts'
import { meanLuminance } from '../measure.ts'

const FRAME_RATE = 60
const SEED = 1

export interface Picture {
  width: number
  height: number
  /** RGBA, 4 bytes to a pixel, without gaps. Alpha is always 255. */
  pixels: Uint8Array
}

removeWorkers(globalThis)

let device: GPUDevice
let engine: Engine
let surface: ReturnType<typeof createSurface>
let frame = 0
let failure: string | undefined
const fail = (message: string) => void (failure ??= message)
/** Files, images and pipelines that are on their way. */
const loads = new Set<Promise<unknown>>()
/** Every buffer, texture and query set that exists, with a description. */
const resources = new Map<object, string>()

/** Loads the package in a folder and draws its first frame. Throws if that fails. */
async function open(folder: string, width: number, height: number): Promise<void> {
  const bytes = await fetchFile(folder, 'package.viz')
  if (!bytes) throw new Error('The package is gone')
  device = await requestDevice()
  device.addEventListener('uncapturederror', ({ error }) => fail(error.message))
  void device.lost.then(({ reason, message }) => {
    if (reason !== 'destroyed') fail(`The GPU device was lost: ${message}`)
  })
  const format = navigator.gpu.getPreferredCanvasFormat()
  surface = createSurface(width, height, format)
  watchResources()
  watchLoads()
  engine = createEngine({
    device,
    format,
    surface,
    loadModule: importModule,
    readOutside: (path) => watchLoad(fetchFile(folder, path)),
    now: () => frame / FRAME_RATE,
    onStopped: fail,
    onProblem: fail,
  })
  await engine.play(bytes, { seed: SEED })
  await loaded()
  await settle()
}

function watchLoad<T>(load: Promise<T>): Promise<T> {
  const done = () => void loads.delete(load)
  loads.add(load)
  load.then(done, done)
  return load
}

function watchLoads() {
  const decode = globalThis.createImageBitmap.bind(globalThis) as (...args: unknown[]) => Promise<ImageBitmap>
  Object.assign(globalThis, { createImageBitmap: (...args: unknown[]) => watchLoad(decode(...args)) })
  const render = device.createRenderPipelineAsync.bind(device)
  const compute = device.createComputePipelineAsync.bind(device)
  device.createRenderPipelineAsync = (descriptor) => watchLoad(render(descriptor))
  device.createComputePipelineAsync = (descriptor) => watchLoad(compute(descriptor))
}

/**
 * Waits until the visualizer has everything that it started to load, as after a change of preset. One load often
 * starts another, so this looks again after each.
 */
async function loaded(): Promise<void> {
  do {
    await Promise.allSettled(loads)
    await new Promise((resolve) => setTimeout(resolve))
  } while (loads.size > 0)
}

/** Stands in for a canvas: one texture that is replaced when the size changes. */
function createSurface(width: number, height: number, format: GPUTextureFormat) {
  // Bound early, so the texture isn't counted with the visualizer's.
  const createTexture = device.createTexture.bind(device)
  let texture: GPUTexture | undefined
  return {
    width,
    height,
    getCurrentTexture() {
      if (texture?.width === this.width && texture.height === this.height) return texture
      texture?.destroy()
      const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
      return (texture = createTexture({ label: 'surface', size: [this.width, this.height], format, usage }))
    },
  } satisfies Surface
}

/** Lists what is created on the device and not yet destroyed. */
function watchResources() {
  for (const name of ['createBuffer', 'createTexture', 'createQuerySet'] as const) {
    const create = device[name].bind(device) as unknown as (descriptor: GPUObjectDescriptorBase) => { destroy(): undefined }
    const watched = (descriptor: GPUObjectDescriptorBase) => {
      const resource = create(descriptor)
      const destroy = resource.destroy.bind(resource)
      resources.set(resource, `${name.slice('create'.length)} "${descriptor.label ?? ''}"`)
      resource.destroy = () => {
        resources.delete(resource)
        return destroy()
      }
      return resource
    }
    Object.assign(device, { [name]: watched })
  }
}

/** Waits for the GPU, and for every error it has to report. Throws the first one. */
async function settle(): Promise<void> {
  device.pushErrorScope('validation')
  await device.popErrorScope()
  await device.queue.onSubmittedWorkDone()
  await new Promise((resolve) => setTimeout(resolve))
  if (failure !== undefined) throw new Error(failure)
}

function nextFrame() {
  frame++
  engine.renderFrame()
}

async function render(frames: number): Promise<void> {
  for (let i = 0; i < frames && failure === undefined; i++) {
    nextFrame()
    await device.queue.onSubmittedWorkDone()
  }
  await settle()
}

/** Reads back the latest frame. */
async function capture(): Promise<Picture> {
  const texture = surface.getCurrentTexture()
  const { width, height } = texture
  const rowBytes = width * 4
  const bytesPerRow = Math.ceil(rowBytes / 256) * 256
  const buffer = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height])
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const source = new Uint8Array(buffer.getMappedRange())
  const pixels = new Uint8Array(rowBytes * height)
  const [red, blue] = texture.format === 'bgra8unorm' ? [2, 0] : [0, 2]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < rowBytes; x += 4) {
      const from = y * bytesPerRow + x
      const to = y * rowBytes + x
      pixels[to] = source[from + red]
      pixels[to + 1] = source[from + 1]
      pixels[to + 2] = source[from + blue]
      pixels[to + 3] = 255
    }
  }
  buffer.destroy()
  return { width, height, pixels }
}

/** Draws this many frames and looks for flashes in them. */
async function flashes(frames: number): Promise<FlashReport> {
  const { width, height } = surface
  const meter = new FlashMeter(width, height, FRAME_RATE)
  // Each picture is looked at while the next one is drawn.
  let last: Promise<Picture> | undefined
  for (let i = 0; i < frames && failure === undefined; i++) {
    nextFrame()
    const next = capture()
    if (last) meter.add((await last).pixels)
    last = next
  }
  if (last) meter.add((await last).pixels)
  await settle()
  return meter.report()
}

/** Stops the visualizer, which may still be loading something, and describes every resource that outlives it. */
async function close(): Promise<string[]> {
  engine.stop()
  await loaded()
  await settle()
  return [...resources.values()]
}

const api = {
  open,
  render,
  loaded,
  capture,
  luminance: async () => meanLuminance((await capture()).pixels),
  /** How many of each buffer, texture and query set exist. */
  resources: () => countByName(resources.values()),
  close,
  flashes,
  resize: (width: number, height: number) => engine.resize(width, height),
  applyPreset: (name?: string, params?: Params) => engine.applyPreset(name, params),
}

declare global {
  var harness: typeof api
}
globalThis.harness = api
