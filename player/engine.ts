// Plays one visualizer: opens the package, runs its code, and draws its frames. For another one, make another engine, in a
// new worker, so that nothing is left of the last. Everything from outside is passed in, so the player and the tests run
// the same. SPEC.md says what a player must do. This is one way to do it.
import { emptyImage, NO_IMAGE, ownImageId } from '../format/image-values.ts'
import { openPackage } from '../format/package.ts'
import type { VizPackage } from '../format/package.ts'
import { chosenParams, coerce } from '../format/params.ts'
import { canonicalPath, sharedPath } from '../format/paths.ts'
import type { Input, Manifest, Params, ParamValue, Signals, VizInstance, VizModule } from '../format/types.ts'
import { createContext } from './context.ts'
import type { TrackedContext } from './context.ts'
import { cleanSignals, createSignals } from './signals.ts'

const MAX_PIXELS = 3840 * 2160
const MAX_DT = 0.1

/** What the engine draws to: a canvas, or a stand-in for one. */
export interface Surface {
  width: number
  height: number
  getCurrentTexture(): GPUTexture
}

export interface EngineOptions {
  device: GPUDevice
  format: GPUTextureFormat
  surface: Surface
  loadModule(source: Uint8Array): Promise<VizModule>
  /**
   * Reads what isn't in the package: a path that starts with Shared/, or an image that a person has added. Gives
   * nothing if there is no such file.
   */
  readOutside(path: string): Promise<Uint8Array | undefined>
  /** The time in seconds. Only differences matter. */
  now(): number
  /** What is heard. Without it, or while it gives nothing, the built-in beat plays. */
  hear?(): Signals | undefined
  /** The visualizer broke, and the picture is black. */
  onStopped(message: string): void
  /** The visualizer couldn't take a change, such as an image that can't be read. It goes on as it was. */
  onProblem(message: string): void
}

export interface PlayOptions {
  /** Visualizers with the same seed make the same random choices. */
  seed: number
  /** Without it, the visualizer starts with its own. */
  preset?: string
}

export interface Engine {
  /** Loads the package and draws its first frame. Throws if that fails. Call it once. */
  play(bytes: Uint8Array, options: PlayOptions): Promise<Manifest>
  /** The current values of the inputs. */
  params(): Params
  setParam(name: string, value: unknown): void
  /** All of it is one change. `params` go over the preset. */
  applyPreset(name?: string, params?: Params): void
  /** Takes effect at the next frame. */
  resize(width: number, height: number): void
  /** Draws one frame, if the visualizer has started and not stopped. */
  renderFrame(): void
  stop(): void
}

interface Visualizer {
  manifest: Manifest
  tracked: TrackedContext
  preset?: string
  params: Params
  /** The events that were turned on since the last frame. */
  fresh: Set<string>
  /** Those with the mode `hold` that were let go before a frame had them. */
  released: Set<string>
  instance?: VizInstance
  signals: ReturnType<typeof createSignals>
  width: number
  height: number
  time: number
  lastDrawn?: number
  frame: number
  /** From here on, no file arrives anymore, so nothing that waits for one goes on. */
  closed: boolean
}

/** Scales a size down evenly to the most pixels that a picture has. Returns whole numbers of at least 1. */
export function fitResolution(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)))
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
}

export function createEngine(options: EngineOptions): Engine {
  const { device, format, surface, loadModule, readOutside, now, hear, onStopped, onProblem } = options
  let size = fitResolution(surface.width, surface.height)
  let active: Visualizer | undefined

  async function play(bytes: Uint8Array, { seed, preset }: PlayOptions): Promise<Manifest> {
    let next: Visualizer | undefined
    try {
      const pkg = openPackage(bytes)
      requireFeatures(pkg.manifest)
      const module = await loadModule(pkg.file(pkg.manifest.entry))
      next = prepare(pkg, seed, preset)
      next.instance = await module.create(next.tracked.context)
      await requireNoErrors(next)
      await drawFirstFrame(next)
    } catch (thrown) {
      // A GPU error is the likelier cause of what was thrown, and says more.
      const error = (await next?.tracked.check()) ?? thrown
      if (next) retire(next)
      throw new Error(messageOf(error), { cause: thrown })
    }
    active = next
    return next.manifest
  }

  function requireFeatures(manifest: Manifest) {
    const missing = (manifest.requires?.features ?? []).filter((feature) => !device.features.has(feature))
    if (missing.length > 0) throw new Error(`This GPU doesn't support ${missing.join(', ')}`)
  }

  function prepare(pkg: VizPackage, seed: number, preset?: string): Visualizer {
    const { manifest } = pkg
    const params = chosenParams(manifest, preset)
    const read = async (path: string) => {
      const bytes = await readFile(pkg, path).catch((error: unknown) => {
        if (ownImageId(path) === undefined) throw error
        return readFile(pkg, standIn(visualizer, path))
      })
      return visualizer.closed ? new Promise<never>(() => {}) : bytes
    }
    const visualizer: Visualizer = {
      manifest,
      tracked: createContext({ device, format, read, params, seed, onError: (error) => fail(visualizer, error) }),
      preset,
      params,
      fresh: new Set(),
      released: new Set(),
      signals: createSignals(),
      width: 0,
      height: 0,
      time: 0,
      frame: 0,
      closed: false,
    }
    return visualizer
  }

  /** What the preset has, for an image that a person added and that is gone. */
  function standIn({ manifest, params, preset }: Visualizer, path: string): string {
    const input = manifest.inputs.find(({ name }) => params[name] === path)
    return input ? (chosenParams(manifest, preset)[input.name] as string) : NO_IMAGE
  }

  async function readFile(pkg: VizPackage, path: string): Promise<Uint8Array> {
    if (path === NO_IMAGE) return emptyImage()
    const isOutside = ownImageId(path) !== undefined || (!pkg.has(path) && sharedPath(path) !== undefined)
    if (!isOutside) return pkg.file(path)
    const bytes = await readOutside(canonicalPath(path))
    if (!bytes) throw new Error(`There is no file named ${path}, in the package or shared beside it`)
    return bytes
  }

  async function requireNoErrors({ tracked }: Visualizer): Promise<void> {
    const error = await tracked.check()
    if (error) throw error
  }

  /** GPU errors are reported late, so the first frame is drawn out of sight and shown only if it has none. */
  async function drawFirstFrame(visualizer: Visualizer): Promise<void> {
    const usage = GPUTextureUsage.RENDER_ATTACHMENT
    const texture = device.createTexture({ label: 'first frame', size: [size.width, size.height], format, usage })
    try {
      draw(visualizer, texture)
      await requireNoErrors(visualizer)
    } finally {
      texture.destroy()
    }
  }

  function draw(visualizer: Visualizer, target: GPUTexture) {
    const { instance, tracked, params, manifest, signals } = visualizer
    const { width, height } = size
    tracked.scope(() => {
      if (visualizer.width !== width || visualizer.height !== height) {
        visualizer.width = width
        visualizer.height = height
        instance!.resize?.(width, height)
      }
      const current = now()
      const dt = Math.min(Math.max(current - (visualizer.lastDrawn ?? current), 0), MAX_DT)
      visualizer.lastDrawn = current
      visualizer.time += dt
      const { time, frame } = visualizer
      const encoder = device.createCommandEncoder()
      const heard = cleanSignals(hear?.() ?? signals.update(time))
      instance!.frame({ encoder, output: target.createView(), width, height, time, dt, frame, signals: heard })
      device.queue.submit([encoder.finish()])
    })
    visualizer.frame++
    for (const input of manifest.inputs) if (input.type === 'event' && (input.mode ?? 'trigger') === 'trigger') params[input.name] = false
    visualizer.fresh.clear()
    if (visualizer.released.size === 0) return
    const released = Object.fromEntries([...visualizer.released].map((name) => [name, false]))
    visualizer.released.clear()
    changeParams(released)
  }

  function renderFrame() {
    // Setting a canvas size clears it, so this happens only right before drawing.
    if (surface.width !== size.width) surface.width = size.width
    if (surface.height !== size.height) surface.height = size.height
    if (!active) return
    const visualizer = active
    try {
      draw(visualizer, surface.getCurrentTexture())
    } catch (error) {
      fail(visualizer, error)
    }
  }

  /** Stops a visualizer that broke while playing. Before it does, `play` handles that. */
  function fail(visualizer: Visualizer, error: unknown) {
    if (visualizer !== active) return
    stop()
    onStopped(messageOf(error))
  }

  function retire(visualizer: Visualizer) {
    const { manifest, instance, tracked } = visualizer
    visualizer.closed = true
    try {
      tracked.scope(() => instance?.dispose?.())
    } catch (error) {
      console.error(`${manifest.id} failed to clean up`, error)
    }
    tracked.release()
  }

  function clearToBlack() {
    const encoder = device.createCommandEncoder()
    const view = surface.getCurrentTexture().createView()
    const clearValue = { r: 0, g: 0, b: 0, a: 1 }
    encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue }] }).end()
    device.queue.submit([encoder.finish()])
  }

  function stop() {
    if (!active) return
    const visualizer = active
    active = undefined
    retire(visualizer)
    clearToBlack()
  }

  function setParam(name: string, value: unknown) {
    const input = active?.manifest.inputs.find((candidate) => candidate.name === name)
    const fitted = input && coerce(input, value)
    if (fitted === undefined) return
    if (input!.type === 'event' && holdBack(active!, input!, fitted === true)) return
    changeParams({ [name]: fitted })
  }

  /** Returns whether an event has to stay on for now: however short a press is, one frame has it. */
  function holdBack({ fresh, released }: Visualizer, { name, mode }: Extract<Input, { type: 'event' }>, isOn: boolean): boolean {
    released.delete(name)
    if (isOn) fresh.add(name)
    else if (mode === 'hold' && fresh.has(name)) released.add(name)
    return released.has(name)
  }

  function applyPreset(preset?: string, params?: Params) {
    if (!active) return
    active.preset = preset
    const values = chosenParams(active.manifest, preset, params)
    // A preset says nothing about events, so one waiting for the next frame stays.
    for (const { name, type } of active.manifest.inputs) if (type === 'event') delete values[name]
    changeParams(values)
  }

  /** Sets every value before reporting any change, so a visualizer never sees half a preset. */
  function changeParams(values: Params) {
    const visualizer = active
    if (!visualizer) return
    const { params, tracked, instance } = visualizer
    const changed = Object.keys(values).filter((name) => !sameValue(params[name], values[name]))
    Object.assign(params, values)
    try {
      for (const name of changed) {
        const change = tracked.scope(() => instance!.paramChanged?.(name))
        Promise.resolve(change).catch((error: unknown) => {
          if (visualizer === active) onProblem(messageOf(error))
        })
      }
    } catch (error) {
      fail(visualizer, error)
    }
  }

  // What a visualizer causes outside of its scopes, such as in a callback.
  device.addEventListener('uncapturederror', ({ error }) => active && fail(active, error))

  return {
    play,
    params: () => ({ ...active?.params }),
    setParam,
    applyPreset,
    resize(width, height) {
      size = fitResolution(width, height)
    },
    renderFrame,
    stop,
  }
}

function sameValue(a: ParamValue, b: ParamValue): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.every((part, i) => part === b[i])
  return a === b
}

/** GPU errors have a message but aren't instances of Error. */
function messageOf(error: unknown): string {
  const message = (error as { message?: unknown } | undefined)?.message
  return typeof message === 'string' ? message : String(error)
}
