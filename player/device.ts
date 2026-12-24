// The GPU device that visualizers get, and how their code is loaded.
import type { VizModule } from '../format/types.ts'
import { findAdapter } from './adapter.ts'

const LARGE_LIMITS = ['maxTextureDimension2D', 'maxBufferSize', 'maxStorageBufferBindingSize'] as const

export async function requestDevice(): Promise<GPUDevice> {
  if (!navigator.gpu) throw new Error('This browser has no WebGPU')
  const adapter = await findAdapter(navigator.gpu)
  if (!adapter) throw new Error('No GPU supports WebGPU')
  return adapter.requestDevice({
    requiredLimits: Object.fromEntries(LARGE_LIMITS.map((name) => [name, adapter.limits[name]])),
    // All of them, since visualizers may require any.
    requiredFeatures: [...adapter.features] as GPUFeatureName[],
  })
}

/** Runs the entry of a package, and returns what it exports. */
export async function importModule(source: Uint8Array): Promise<VizModule> {
  const url = URL.createObjectURL(new Blob([source as Uint8Array<ArrayBuffer>], { type: 'text/javascript' }))
  try {
    const module = await import(url)
    if (typeof module.default?.create !== 'function') throw new Error("The visualizer's code doesn't export create()")
    return module.default
  } finally {
    URL.revokeObjectURL(url)
  }
}
