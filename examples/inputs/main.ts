// Uses one input of each type. The comments say what each needs from the code.
import type { VizModule } from '../../format/types.ts'
import shader from './inputs.wgsl'

const WORDS = { width: 1024, height: 256 }

const inputs: VizModule = {
  async create({ device, format, params, texture }) {
    const module = device.createShaderModule({ label: 'inputs', code: shader })
    const pipeline = await device.createRenderPipelineAsync({
      label: 'inputs',
      layout: 'auto',
      vertex: { module },
      fragment: { module, targets: [{ format }] },
    })
    const values = new Float32Array(12)
    const uniforms = device.createBuffer({ label: 'inputs', size: values.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
    const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear' })

    // The text is drawn on a canvas, and then used like an image.
    const canvas = new OffscreenCanvas(WORDS.width, WORDS.height)
    const pen = canvas.getContext('2d', { willReadFrequently: true })!
    const words = device.createTexture({
      label: 'words',
      size: [WORDS.width, WORDS.height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    function drawWords() {
      pen.clearRect(0, 0, WORDS.width, WORDS.height)
      pen.fillStyle = 'white'
      pen.font = '600 160px sans-serif'
      pen.textAlign = 'center'
      pen.textBaseline = 'middle'
      pen.fillText(params.words as string, WORDS.width / 2, WORDS.height / 2, WORDS.width)
      device.queue.copyExternalImageToTexture({ source: canvas }, { texture: words }, [WORDS.width, WORDS.height])
    }

    let sky: GPUTexture | undefined
    let bindGroup: GPUBindGroup
    async function loadSky() {
      const path = params.sky as string
      const loaded = await texture(path, { mipmaps: true })
      // Someone may have chosen another one in the meantime.
      if (path !== params.sky) return loaded.destroy()
      sky?.destroy()
      sky = loaded
      bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uniforms } },
          { binding: 1, resource: sampler },
          { binding: 2, resource: sky.createView() },
          { binding: 3, resource: words.createView() },
        ],
      })
    }

    drawWords()
    await loadSky()
    let angle = 0
    let swell = 0
    let burst = 0

    return {
      // Only for what takes work. If it returns a promise that fails, the player says so, and this goes on.
      paramChanged(name) {
        if (name === 'words') drawWords()
        if (name === 'sky') return loadSky()
      },
      frame({ encoder, output, width, height, dt, signals }) {
        angle += dt * (params.speed as number)
        swell += (signals.bass - swell) * (1 - Math.exp(-dt * 4))
        // An event is true for a single frame, so what it starts has to go on by itself.
        if (params.burst) burst = 1
        burst *= Math.exp(-dt * 2)

        values.set(params.color as number[])
        values.set(params.center as number[], 4)
        values.set([width / height, angle, swell, burst, params.shape as number, params.mirror ? 1 : 0], 6)
        device.queue.writeBuffer(uniforms, 0, values)

        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: output, loadOp: 'clear', storeOp: 'store' }] })
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, bindGroup)
        pass.draw(3)
        pass.end()
      },
    }
  },
}

export default inputs
