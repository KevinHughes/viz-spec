// The page of the player: the picture, and controls for the presets and the inputs.
import { NO_IMAGE, ownImagePath } from '../format/image-values.ts'
import { chosenParams } from '../format/params.ts'
import { sharedPath } from '../format/paths.ts'
import type { Input, Manifest, Params, ParamValue } from '../format/types.ts'
import { BIN_COUNT, createEar, HISTORY_LENGTH, SAMPLE_RATE } from './hear.ts'
import { fetchFile } from './fetch-file.ts'
import type { FromWorker, ToWorker } from './worker.ts'

/** Milliseconds that a visualizer may keep its worker from answering. */
const PATIENCE = 10_000
/** The most pixels on a side of an image that a person adds. */
const LARGEST_IMAGE = 4096

export interface Listed { folder: string; name: string }

/** One visualizer with a worker and a canvas of its own. Ending the worker takes everything of it away. */
interface Session {
  folder: string
  name: string
  manifest: Manifest
  worker: Worker
  canvas: HTMLCanvasElement
  lastAnswer: number
  send(message: ToWorker, transfer?: Transferable[]): void
}

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const stage = find('stage')
const message = find('message')
const visualizers = find<HTMLSelectElement>('visualizer')
const presets = find<HTMLSelectElement>('preset')
const sound = find<HTMLSelectElement>('sound')

let current: Session | undefined
/** Takes the place of the current one once it plays. */
let next: Session | undefined
let loads = 0
/** Images that the person added, by their paths. */
const ownImages = new Map<string, Uint8Array>()

const send = (message: ToWorker) => current?.send(message)

function show(text = '') {
  message.textContent = text
  message.hidden = text === ''
}

function size() {
  const { width, height } = stage.getBoundingClientRect()
  return { width: Math.round(width * devicePixelRatio), height: Math.round(height * devicePixelRatio) }
}

/** Reads the chosen file again, so that a change to a source folder shows. */
async function load() {
  const thisLoad = ++loads
  const isStale = () => thisLoad !== loads
  const { value: folder, selectedOptions } = visualizers
  const name = selectedOptions[0].text
  end(next)
  next = undefined
  show()
  try {
    const manifestBytes = await fetchFile(folder, 'manifest.json')
    const bytes = await fetchFile(folder, 'package.viz')
    if (isStale()) return
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Manifest
    const isSame = current?.folder === folder && manifest.presets.some(({ name }) => name === presets.value)
    next = start(folder, name, manifest)
    const offscreen = next.canvas.transferControlToOffscreen()
    next.send({ type: 'play', canvas: offscreen, ...size(), bytes: bytes!, preset: isSame ? presets.value : undefined }, [offscreen])
  } catch (error) {
    if (!isStale()) show(`${name}: ${(error as Error).message}`)
  }
}

function start(folder: string, name: string, manifest: Manifest): Session {
  const canvas = document.createElement('canvas')
  canvas.hidden = true
  stage.prepend(canvas)
  const worker = new Worker('/worker.js', { type: 'module' })
  const session: Session = {
    folder, name, manifest, worker, canvas,
    lastAnswer: performance.now(),
    send: (message, transfer = []) => worker.postMessage(message, transfer),
  }
  worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if (session !== current && session !== next) return
    session.lastAnswer = performance.now()
    if (data.type === 'playing') switchTo(session, data.params)
    else if (data.type === 'file') void answer(session, data.request, data.path)
    else if (data.type === 'failed') fail(session, data.message)
    else if (data.type !== 'pong') show(`${name}: ${data.message}`)
  })
  worker.addEventListener('error', (event) => {
    if (session === next) fail(session, event.message || "its worker didn't start")
  })
  return session
}

function end(session: Session | undefined) {
  session?.worker.terminate()
  session?.canvas.remove()
}

/** What was playing goes on. */
function fail(session: Session, text: string) {
  end(session)
  if (session === next) next = undefined
  if (session === current) current = undefined
  show(`${session.name}: ${text}`)
}

/** The visualizer can send messages too, so it gets only what it may have anyway. */
async function answer({ folder, send }: Session, request: number, path: string) {
  try {
    const shared = sharedPath(path) === undefined ? undefined : await fetchFile(folder, path)
    send({ type: 'file', request, bytes: ownImages.get(path) ?? shared })
  } catch (error) {
    send({ type: 'file', request, message: (error as Error).message })
  }
}

function switchTo(session: Session, params: Params) {
  const { manifest, canvas } = session
  // A message of the worker can say this only once, but nothing keeps a visualizer from sending one.
  if (session !== next) return
  const isSame = current?.folder === session.folder
  const preset = isSame ? presets.value : undefined
  end(current)
  current = session
  next = undefined
  canvas.hidden = false
  session.send({ type: 'resize', ...size() })
  document.title = manifest.title
  find('title').textContent = manifest.title
  find('credits').textContent = [manifest.authors.join(', '), manifest.manufacturer, manifest.license, manifest.version].filter(Boolean).join(' · ')
  presets.replaceChildren(...(manifest.defaultPreset === undefined ? [new Option('Defaults', '')] : []), ...manifest.presets.map(({ name }) => new Option(name)))
  presets.value = manifest.presets.some(({ name }) => name === preset) ? preset! : (manifest.defaultPreset ?? '')
  showControls(manifest, params)
}

function showControls(manifest: Manifest, params: Params) {
  find('inputs').replaceChildren(...manifest.inputs.map((input) => control(manifest, input, params[input.name])))
}

function control(manifest: Manifest, input: Input, value: ParamValue): HTMLElement {
  const row = document.createElement('label')
  row.className = 'row'
  row.title = input.hint ?? ''
  const heading = document.createElement('span')
  const shown = document.createElement('output')
  heading.append(input.label ?? input.name, shown)
  row.append(heading)
  const set = (value: ParamValue) => send({ type: 'param', name: input.name, value })
  const add = <T extends HTMLElement>(element: T) => (row.append(element), element)
  const slider = (value: number, min: number, max: number, change: (value: number) => void) => {
    const range = add(Object.assign(document.createElement('input'), { type: 'range', min: `${min}`, max: `${max}`, step: 'any' }))
    range.value = String(value)
    range.addEventListener('input', () => change(range.valueAsNumber))
  }
  const select = (options: [text: string, value: string][], value: string, change: (value: string) => void) => {
    const list = add(document.createElement('select'))
    list.append(...options.map(([text, value]) => new Option(text, value)))
    list.value = value
    list.addEventListener('change', () => change(list.value))
    return list
  }

  switch (input.type) {
    case 'float': {
      const show = (value: number) => void (shown.value = String(Number(value.toFixed(3))))
      show(value as number)
      slider(value as number, input.min, input.max, (value) => (show(value), set(value)))
      break
    }
    case 'long':
      select(input.values.map((value, i) => [input.labels[i], String(value)]), String(value), (value) => set(Number(value)))
      break
    case 'bool': {
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: value as boolean })
      heading.append(box)
      box.addEventListener('change', () => set(box.checked))
      break
    }
    case 'color': {
      const color = [...(value as number[])] as [number, number, number, number]
      const field = Object.assign(document.createElement('input'), { type: 'color', value: toHex(color) })
      heading.append(field)
      field.addEventListener('input', () => {
        const parts = [1, 3, 5].map((at) => parseInt(field.value.slice(at, at + 2), 16) / 255)
        color.splice(0, 3, ...parts)
        set([...color])
      })
      if (color[3] !== 1) slider(color[3], 0, 1, (alpha) => ((color[3] = alpha), set([...color])))
      break
    }
    case 'point2D': {
      const point = [...(value as number[])] as [number, number]
      const { min = [-1, -1], max = [1, 1] } = input
      for (const axis of [0, 1] as const) slider(point[axis], min[axis], max[axis], (part) => ((point[axis] = part), set([...point])))
      break
    }
    case 'event': {
      const button = Object.assign(document.createElement('button'), { textContent: input.label ?? input.name, title: input.hint ?? '' })
      const { mode = 'trigger' } = input
      if (mode === 'hold') holdWith(button, set)
      else if (mode === 'trigger') button.addEventListener('click', () => set(true))
      else {
        let isOn = value === true
        const show = () => button.setAttribute('aria-pressed', String(isOn))
        show()
        button.addEventListener('click', () => {
          isOn = !isOn
          show()
          set(isOn)
        })
      }
      const buttons = document.createElement('div')
      buttons.className = 'buttons'
      buttons.append(button)
      return buttons
    }
    case 'image': {
      let chosen = value as string
      const options = offeredImages(manifest, input).map((path): [string, string] => [path, path])
      const list = select([...options, ['No image', NO_IMAGE], ['Your own…', 'own']], chosen, async (value) => {
        if (value === 'own') {
          const file = await pickFile('image/webp,image/png,image/jpeg')
          const path = file && (await addImage(file).catch((error: Error) => show(`${file.name}: ${error.message}`)))
          if (!path) return void (list.value = chosen)
          list.add(new Option(file.name, path), 0)
          list.value = value = path
        }
        chosen = value
        set(value)
      })
      break
    }
    case 'text':
      if (input.choices) select([...new Set([input.default, ...input.choices])].map((text) => [text, text]), value as string, set)
      else {
        const field = add(Object.assign(document.createElement('input'), { type: 'text', maxLength: 500, value: value as string }))
        field.addEventListener('input', () => set(field.value))
      }
  }
  return row
}

/** Calls `set` with true once the button is pressed, with the mouse or the keyboard, and with false once it is let go. */
function holdWith(button: HTMLButtonElement, set: (isOn: boolean) => void) {
  let isOn = false
  const change = (value: boolean) => {
    if (isOn === value) return
    isOn = value
    button.classList.toggle('held', isOn)
    set(isOn)
  }
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    // So that this hears of the end wherever the pointer is by then.
    button.setPointerCapture(event.pointerId)
    change(true)
  })
  button.addEventListener('lostpointercapture', () => change(false))
  const isPress = ({ key }: KeyboardEvent) => key === ' ' || key === 'Enter'
  button.addEventListener('keydown', (event) => {
    if (!isPress(event)) return
    event.preventDefault()
    change(true)
  })
  button.addEventListener('keyup', (event) => {
    if (!isPress(event)) return
    event.preventDefault()
    change(false)
  })
  // Not every browser focuses a button that is clicked, so the button itself may not hear of this.
  for (const target of [button, window]) target.addEventListener('blur', () => change(false))
  // Only assistive software clicks without any of these.
  button.addEventListener('click', ({ detail }) => {
    if (detail > 0) return
    change(true)
    change(false)
  })
}

/** The `choices`, or without those every image that some input uses. */
function offeredImages(manifest: Manifest, input: Extract<Input, { type: 'image' }>): string[] {
  const images = input.choices
    ? [input.default, ...input.choices]
    : manifest.inputs.flatMap((other) =>
        other.type !== 'image' ? [] : [other.default, ...(other.choices ?? []), ...manifest.presets.map(({ values }) => values[other.name] as string)],
      )
  return [...new Set(images)].filter((path) => path !== undefined && path !== NO_IMAGE)
}

/** Keeps the image, and returns its path. */
async function addImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This isn't an image that can be read")
  })
  const scale = LARGEST_IMAGE / Math.max(bitmap.width, bitmap.height)
  let blob: Blob = file
  if (scale < 1) {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    blob = await canvas.convertToBlob({ type: 'image/png' })
  }
  bitmap.close()
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const path = ownImagePath([...digest].map((byte) => byte.toString(16).padStart(2, '0')).join(''))
  ownImages.set(path, bytes)
  return path
}

const toHex = (color: number[]) =>
  `#${color.slice(0, 3).map((part) => Math.round(Math.min(Math.max(part, 0), 1) * 255).toString(16).padStart(2, '0')).join('')}`

function pickFile(accept: string): Promise<File | undefined> {
  const field = Object.assign(document.createElement('input'), { type: 'file', accept })
  return new Promise((resolve) => {
    field.addEventListener('change', () => resolve(field.files?.[0]))
    field.addEventListener('cancel', () => resolve(undefined))
    field.click()
  })
}

let stopListening: (() => void) | undefined
let soundChanges = 0

function stopSound() {
  stopListening?.()
  stopListening = undefined
  send({ type: 'hear' })
}

async function changeSound() {
  const change = ++soundChanges
  const isStale = () => change !== soundChanges
  stopSound()
  try {
    if (sound.value === 'file') {
      const file = await pickFile('audio/*')
      if (isStale()) return
      if (!file) return void (sound.value = 'beat')
      const url = URL.createObjectURL(file)
      const player = Object.assign(new Audio(url), { loop: true })
      listen((context) => context.createMediaElementSource(player), true, () => {
        player.pause()
        URL.revokeObjectURL(url)
      })
      await player.play()
    } else if (sound.value === 'microphone') {
      const quality = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: quality })
      const stop = () => stream.getTracks().forEach((track) => track.stop())
      // Something else was chosen while the browser asked for permission.
      if (isStale()) return stop()
      listen((context) => context.createMediaStreamSource(stream), false, stop)
    }
  } catch (error) {
    if (isStale()) return
    stopSound()
    sound.value = 'beat'
    show(`No sound: ${(error as Error).message}`)
  }
}

function listen(connect: (context: AudioContext) => AudioNode, isAudible: boolean, stop: () => void) {
  // Firefox takes a microphone only at the rate that it has.
  const context = new AudioContext(isAudible ? { sampleRate: SAMPLE_RATE } : {})
  let request = 0
  // Set first, so that a failure below is cleaned up too.
  stopListening = () => {
    cancelAnimationFrame(request)
    stop()
    void context.close()
  }
  const source = connect(context)
  const waves = new AnalyserNode(context, { fftSize: HISTORY_LENGTH })
  const bins = new AnalyserNode(context, { fftSize: BIN_COUNT * 2, smoothingTimeConstant: 0, minDecibels: -80, maxDecibels: -20 })
  source.connect(waves)
  source.connect(bins)
  if (isAudible) source.connect(context.destination)
  const samples = new Float32Array(HISTORY_LENGTH)
  const levels = new Uint8Array(BIN_COUNT)
  const spectrum = new Float32Array(BIN_COUNT)
  const ear = createEar()
  const update = () => {
    waves.getFloatTimeDomainData(samples)
    bins.getByteFrequencyData(levels)
    // The bins are wider at a higher rate.
    for (let bin = 0; bin < BIN_COUNT; bin++) spectrum[bin] = (levels[Math.floor((bin * SAMPLE_RATE) / context.sampleRate)] ?? 0) / 255
    send({ type: 'hear', signals: ear.update(context.currentTime, samples, spectrum) })
    request = requestAnimationFrame(update)
  }
  update()
}

presets.addEventListener('change', () => {
  if (!current) return
  const name = presets.value || undefined
  send({ type: 'preset', name })
  showControls(current.manifest, chosenParams(current.manifest, name))
})
visualizers.addEventListener('change', () => void load())
sound.addEventListener('change', () => void changeSound())
find('reload').addEventListener('click', () => void load())
find('full').addEventListener('click', () => void stage.requestFullscreen())
new ResizeObserver(() => send({ type: 'resize', ...size() })).observe(stage)

setInterval(() => {
  if (document.hidden) return
  for (const session of [current, next]) {
    if (!session) continue
    if (performance.now() - session.lastAnswer > PATIENCE) fail(session, "It didn't answer for 10 seconds, so it was stopped.")
    else session.send({ type: 'ping' })
  }
}, 1000)
// Timers barely run in a hidden page.
document.addEventListener('visibilitychange', () => {
  for (const session of [current, next]) if (session) session.lastAnswer = performance.now()
})

const list = (await (await fetch('/list.json')).json()) as Listed[]
visualizers.append(...list.map(({ folder, name }) => new Option(name, folder)))
find('choice').hidden = list.length < 2
await load()
