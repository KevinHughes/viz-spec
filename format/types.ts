export const FORMAT_VERSION = 1

export type ParamValue = number | boolean | string | [number, number] | [number, number, number, number]
export type Params = Record<string, ParamValue>

interface InputBase { name: string; label?: string; hint?: string; group?: string }
export type Input = InputBase & (
  | { type: 'float'; default: number; min: number; max: number }
  | { type: 'long'; default: number; values: number[]; labels: string[] }
  | { type: 'bool'; default: boolean }
  | { type: 'color'; default: [number, number, number, number] }
  | { type: 'point2D'; default: [number, number]; min?: [number, number]; max?: [number, number] }
  /** Without a `mode`, it is a trigger. */
  | { type: 'event'; mode?: 'trigger' | 'hold' | 'toggle' }
  | { type: 'image'; default: string; choices?: string[] }
  /** With `choices`, people pick one of them. Without, they type what they like. */
  | { type: 'text'; default: string; choices?: string[] })

export interface Preset { name: string; values: Params; tags?: string[] }

export interface Manifest {
  format: number; id: string; version: string; title: string
  description?: string; authors: string[]; license: string
  /** The company, product or group that it comes from. */
  manufacturer?: string
  /** The main one is first. CATEGORIES in validate.ts has the usual names, but any is allowed. */
  categories?: string[]
  source?: { project: string; file?: string; url?: string }
  tags?: string[]; entry: string; thumbnail: string
  /** The pictures of the presets. See preset-sheet.ts. */
  presetThumbnails?: string
  requires?: { features?: GPUFeatureName[] }
  inputs: Input[]; presets: Preset[]; defaultPreset?: string
  /** Every file it uses from the Shared folder beside it, such as Shared/skies/blue.webp. */
  shared?: string[]
}

export interface Signals {
  bass: number; mid: number; treble: number; energy: number
  beat: number; beatAverage: number; syncPhase: number; syncSpeed: number
  waveform: Float32Array; spectrum: Float32Array; waveHistory: Float32Array
}

export interface TextureOptions { mipmaps?: boolean; srgb?: boolean; label?: string }

export interface VizContext {
  device: GPUDevice; format: GPUTextureFormat
  params: Readonly<Params>
  random(): number
  text(path: string): Promise<string>
  bytes(path: string): Promise<ArrayBuffer>
  texture(path: string, options?: TextureOptions): Promise<GPUTexture>
}
export interface VizFrame {
  encoder: GPUCommandEncoder; output: GPUTextureView
  width: number; height: number; time: number; dt: number; frame: number; signals: Signals
}
export interface VizInstance {
  resize?(width: number, height: number): void
  frame(f: VizFrame): void
  /** If what it returns fails, people are told, and the visualizer goes on. */
  paramChanged?(name: string): void | Promise<void>
  dispose?(): void
}
export interface VizModule { create(ctx: VizContext): Promise<VizInstance> }
