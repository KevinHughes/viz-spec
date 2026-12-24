// What a visualizer is given. Its device is a Proxy that records what the visualizer creates, so that all of it
// can be destroyed, and that catches the GPU errors it causes.
//
// Error scopes form one stack for the whole device. A scope held open while a visualizer loads would also catch
// errors from the one still playing, so scopes here only ever surround code that runs without a pause.
import type { Params, TextureOptions, VizContext } from '../format/types.ts'
import { readImageHeader } from './image-size.ts'
import { generateMipmaps, mipLevelCount } from './mipmaps.ts'

const ERROR_FILTERS: GPUErrorFilter[] = ['validation', 'out-of-memory', 'internal']
const TRACKED = new Set<PropertyKey>(['createBuffer', 'createTexture', 'createQuerySet'])
/** Methods that can cause a GPU error, on the objects a device creates. */
const ERROR_METHODS = ['createView', 'getBindGroupLayout', 'mapAsync', 'unmap', 'finish']
/** 8192 x 8192, which takes 256 MB as a texture. */
const MAX_IMAGE_PIXELS = 2 ** 26

export interface ContextOptions {
  device: GPUDevice
  format: GPUTextureFormat
  read(path: string): Promise<Uint8Array>
  params: Params
  seed: number
  /** Called for each GPU error this visualizer causes, until it is released. */
  onError(error: Error): void
}

export interface TrackedContext {
  context: VizContext
  /** Runs code that belongs to this visualizer, catching the GPU errors it causes. */
  scope<T>(run: () => T): T
  /** Waits for the results of every call so far. Returns the first error there has ever been. */
  check(): Promise<Error | undefined>
  /** Destroys every buffer, texture and query set that the visualizer created. */
  release(): void
}

type Destroyable = { destroy(): void }
type Method = (...args: unknown[]) => unknown

export function createContext(options: ContextOptions): TrackedContext {
  const { device, format, read, params, onError } = options
  const resources = new Set<Destroyable>()
  const pending = new Set<Promise<void>>()
  let firstError: Error | undefined
  let released = false
  let inScope = false

  function scope<T>(run: () => T): T {
    if (inScope) return run()
    inScope = true
    for (const filter of ERROR_FILTERS) device.pushErrorScope(filter)
    try {
      return run()
    } finally {
      inScope = false
      for (const _ of ERROR_FILTERS) collect(device.popErrorScope())
    }
  }

  function collect(result: Promise<GPUError | null>) {
    const done = result
      // A rejection means the device is gone, which is handled where the device is owned.
      .catch(() => null)
      .then((gpuError) => {
        pending.delete(done)
        if (!gpuError) return
        const error = new Error(gpuError.message)
        firstError ??= error
        if (!released) onError(error)
      })
    pending.add(done)
  }

  function track(resource: Destroyable) {
    const destroy = resource.destroy.bind(resource)
    resource.destroy = () => {
      resources.delete(resource)
      destroy()
    }
    if (released) destroy()
    else resources.add(resource)
  }

  /** Wraps the methods of an object that the device created, so their errors are caught too. */
  function watch(object: unknown) {
    if (typeof object !== 'object' || object === null) return
    const methods = object as Record<string, Method>
    for (const name of ERROR_METHODS) {
      const method = methods[name]
      if (typeof method === 'function') methods[name] = (...args) => scope(() => method.apply(object, args))
    }
  }

  function wrapMethod(target: object, name: PropertyKey, method: Method): Method {
    // A visualizer that uses error scopes itself must reach the real stack.
    if (name === 'pushErrorScope' || name === 'popErrorScope') return method.bind(target)
    return (...args) => {
      const result = scope(() => method.apply(target, args))
      if (TRACKED.has(name)) track(result as Destroyable)
      if (result instanceof Promise) return result.then((object) => (watch(object), object))
      watch(result)
      return result
    }
  }

  function wrap<T extends object>(target: T, replacements: Record<PropertyKey, unknown> = {}): T {
    const methods = new Map<PropertyKey, Method>()
    return new Proxy(target, {
      get(_, name) {
        if (Object.hasOwn(replacements, name)) return replacements[name]
        // Getters on GPU objects need the real object as `this`, not the Proxy.
        const value: unknown = Reflect.get(target, name, target)
        if (typeof value !== 'function') return value
        let method = methods.get(name)
        if (!method) methods.set(name, (method = wrapMethod(target, name, value as Method)))
        return method
      },
      set: (_, name, value) => Reflect.set(target, name, value, target),
    })
  }

  const trackedDevice = wrap(device, device.queue ? { queue: wrap(device.queue) } : {})

  async function texture(path: string, { mipmaps = false, srgb = false, label = path }: TextureOptions = {}) {
    const bitmap = await decodeImage(path, await read(path), device.limits.maxTextureDimension2D)
    const { width, height } = bitmap
    const levels = mipmaps ? mipLevelCount(width, height) : 1
    try {
      return scope(() => {
        const result = trackedDevice.createTexture({
          label,
          size: [width, height],
          format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm',
          mipLevelCount: levels,
          // Copying an image into a texture requires that it can be rendered to.
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        })
        device.queue.copyExternalImageToTexture({ source: bitmap }, { texture: result }, [width, height])
        if (levels > 1) generateMipmaps(device, result, levels)
        return result
      })
    } finally {
      bitmap.close()
    }
  }

  const context: VizContext = {
    device: trackedDevice,
    format,
    params,
    random: mulberry32(options.seed),
    text: async (path) => new TextDecoder().decode(await read(path)),
    bytes: async (path) => (await read(path)).slice().buffer as ArrayBuffer,
    texture,
  }

  return {
    context,
    scope,
    async check() {
      while (pending.size > 0) await Promise.all(pending)
      return firstError
    },
    release() {
      released = true
      for (const resource of [...resources]) resource.destroy()
    },
  }
}

/** Checks the size first, because a small file can hold a picture that takes gigabytes. */
async function decodeImage(path: string, bytes: Uint8Array, maxSide: number): Promise<ImageBitmap> {
  const header = readImageHeader(bytes)
  if (!header) throw new Error(`Couldn't decode ${path}: it isn't a WebP, PNG or JPEG image`)
  const { type, width, height } = header
  if (Math.max(width, height) > maxSide || width * height > MAX_IMAGE_PIXELS) {
    throw new Error(`${path} is too large: ${width}x${height}. The most is ${maxSide} on a side and ${Math.round(MAX_IMAGE_PIXELS / 1e6)} million pixels in all`)
  }
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type })
  try {
    return await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  } catch (cause) {
    throw new Error(`Couldn't decode ${path}: ${cause instanceof Error ? cause.message : cause}`, { cause })
  }
}

/** A small seeded random number generator. Returns values from 0 up to, but not including, 1. */
export function mulberry32(seed: number): () => number {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
